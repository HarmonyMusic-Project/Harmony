// The listener's own audio files, in the browser: reading their tags, putting them in the queue, and remembering them.
// Nothing here leaves the device: a file is played from an object URL, and what is remembered is kept in this browser's own
// storage (IndexedDB). The tag reader (mediabunny) is only loaded when a file is first added.

import type { createStore } from 'jotai';
import { currentMediaAtom } from '../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../atoms/CurrentPlaylistAtom';
import { defaultMediaControls, mediaControlsAtom } from '../atoms/MediaControlAtom';
import { isHostAtom } from '../components/general/AppFlow';
import { sessionAtom } from '../atoms/SessionAtom';
import { upNextAtom } from '../atoms/UpNextAtom';
import { ContentType } from '../types/content/ContentType';
import type { Media } from '../types/content/Media';
import type { Song } from '../types/content/Song';
import { getStreamBase } from './api';
import {
	AUDIO_ACCEPT,
	UNKNOWN_ARTIST,
	extensionOf,
	isKnownUnplayable,
	isLocalId,
	isVideoFile,
	localIdFor,
	looksLikeAudio,
	namesFromFileName,
	usableDuration
} from './localFiles';

type Store = ReturnType<typeof createStore>;

/** A file the listener gave, and, where the browser allows, the handle that lets it be opened again after a reload. */
export type Picked = { file: File; handle?: FileSystemFileHandle; /** Where the desktop app found it, to open it again later. */ path?: string };

export type Notice = { status: 'info' | 'success' | 'warning' | 'error'; title: string; description?: string; id?: string };
export type Notify = (notice: Notice) => void;

/** How many files one go takes in: past it the rest are left, with a message. */
const MAX_FILES = 1000;
/** How many are read at once. */
const READ_AT_ONCE = 4;
/** How long a file may take to say what it is before it is taken as it is. */
const PROBE_TIMEOUT = 10_000;
const TAGS_TIMEOUT = 8_000;

type Entry = { file: File; song: Song; cover: string | null; coverData: string | null; handle?: FileSystemFileHandle; path?: string };
const entries = new Map<string, Entry>();
/** Songs read but not yet in the queue, which the sweep below must not let go of. */
const holding = new Set<string>();
/** Where files shared by the host of the session are played from, by song (the host's own songs among them). */
const shared = new Map<string, string>();

export const sharedURL = (id: string): string | undefined => shared.get(id);

/** Remembers where a song shared by the host is played from (the player asks for it by the song's id). */
export function learnShared(media: Media | null | undefined): void {
	const url = (media as Song | null | undefined)?.sharedUrl;
	if (media && url && isLocalId(media.id)) shared.set(media.id, url);
}

/** The most a file may be to be shared (the streaming server's limit). */
const MAX_SHARE_BYTES = 100 * 1024 * 1024;

const shareBase = (room: string) => `${getStreamBase()}/shared/${encodeURIComponent(room)}`;

/**
 * Uploads a file to the streaming server, where everyone in the session can play it from. Held there only while the session
 * lasts: it is let go of when the song leaves the queue, and the server drops what nobody asks for. Null if it couldn't be sent.
 */
async function shareFile(room: string, file: File): Promise<string | null> {
	if (file.size > MAX_SHARE_BYTES) return null;
	try {
		const response = await fetch(shareBase(room), { method: 'PUT', headers: { 'content-type': file.type || 'audio/mpeg' }, body: file });
		if (!response.ok) return null;
		const { id } = (await response.json()) as { id?: string };
		return id ? `${shareBase(room)}/${id}` : null;
	} catch {
		return null;
	}
}

const unshare = (url: string) => void fetch(url, { method: 'DELETE' }).catch(() => undefined);

export const localSong = (id: string): Song | undefined => entries.get(id)?.song;

/**
 * A fresh object URL for the song's file, for the player to load. A new one each time, since the player lets go of (revokes)
 * the address it is done with. Null if the song's file isn't known (it was taken out of the queue).
 */
export function localObjectURL(id: string): string | null {
	const entry = entries.get(id);
	return entry ? URL.createObjectURL(entry.file) : null;
}

/**
 * The cover as a data address, which a window of its own (the desktop app's miniplayer) can show: it can't open the address
 * of a picture held by this window.
 */
export const localCoverData = (id: string): string | null => entries.get(id)?.coverData ?? null;

/** The file itself, for reading it whole (Automix). */
export const localFileOf = (id: string): File | undefined => entries.get(id)?.file;

// ----------------------------------------------------------------------------------------------------------- reading

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
	new Promise((resolve) => {
		const timer = setTimeout(() => resolve(null), ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			() => {
				clearTimeout(timer);
				resolve(null);
			}
		);
	});

type Tags = { title?: string; artist?: string; album?: string; cover?: Blob };

async function readTags(file: File): Promise<Tags> {
	try {
		const { Input, ALL_FORMATS, BlobSource } = await import('mediabunny');
		const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
		try {
			const tags = await withTimeout(input.getMetadataTags(), TAGS_TIMEOUT);
			if (!tags) return {};
			const image = tags.images?.find((entry) => entry.kind === 'coverFront') ?? tags.images?.[0];
			return {
				title: tags.title?.trim() || undefined,
				artist: (tags.artist ?? tags.albumArtist)?.trim() || undefined,
				album: tags.album?.trim() || undefined,
				cover: image ? new Blob([image.data as BlobPart], { type: image.mimeType || 'image/jpeg' }) : undefined
			};
		} finally {
			input.dispose();
		}
	} catch {
		// A file whose tags can't be read is named after its file.
		return {};
	}
}

/**
 * Loads the file's start in an audio element: that says whether the browser can play it at all, and how long it is.
 * `duration` is 0 for audio that doesn't say (the player fills it in once it plays).
 */
function probe(file: File): Promise<{ playable: boolean; duration: number }> {
	return new Promise((resolve) => {
		const url = URL.createObjectURL(file);
		const audio = new Audio();
		let done = false;
		const finish = (playable: boolean) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			const duration = playable ? usableDuration(audio.duration) : 0;
			audio.removeAttribute('src');
			audio.load();
			URL.revokeObjectURL(url);
			resolve({ playable, duration });
		};
		// A file that stays silent about itself is tried anyway when it is played.
		const timer = setTimeout(() => finish(true), PROBE_TIMEOUT);
		audio.preload = 'metadata';
		audio.addEventListener('loadedmetadata', () => finish(true), { once: true });
		audio.addEventListener('error', () => finish(false), { once: true });
		audio.src = url;
	});
}

/** A square cover for a file with none: its own colours, from its name, so the player bar and the background have something. */
async function placeholderCover(seed: string, letter: string): Promise<Blob | null> {
	if (typeof document === 'undefined') return null;
	let hash = 0;
	for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
	const hue = hash % 360;
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 256;
	const context = canvas.getContext('2d');
	if (!context) return null;
	const gradient = context.createLinearGradient(0, 0, 256, 256);
	gradient.addColorStop(0, `hsl(${hue} 65% 42%)`);
	gradient.addColorStop(1, `hsl(${(hue + 50) % 360} 70% 22%)`);
	context.fillStyle = gradient;
	context.fillRect(0, 0, 256, 256);
	context.fillStyle = 'rgba(255,255,255,0.9)';
	context.font = '600 120px system-ui, sans-serif';
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	context.fillText((letter || '♪').slice(0, 1).toUpperCase(), 128, 136);
	return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

/** What a picture is kept as in the remembered files: small, since only the shelf shows it. */
async function shrink(blob: Blob, size = 192): Promise<Blob | null> {
	try {
		const bitmap = await createImageBitmap(blob);
		const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(bitmap.width * scale));
		canvas.height = Math.max(1, Math.round(bitmap.height * scale));
		canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		bitmap.close();
		return await new Promise((resolve) => canvas.toBlob((out) => resolve(out), 'image/jpeg', 0.82));
	} catch {
		return null;
	}
}

const dataAddress = (blob: Blob): Promise<string | null> =>
	new Promise((resolve) => {
		const reader = new FileReader();
		reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
		reader.onerror = () => resolve(null);
		reader.readAsDataURL(blob);
	});

/** Whether a picture can be drawn (some embedded art is in a format the browser can't show). */
async function drawable(blob: Blob): Promise<boolean> {
	try {
		(await createImageBitmap(blob)).close();
		return true;
	} catch {
		return false;
	}
}

type Read = { song: Song; cover: Blob | null } | { error: 'unsupported' };

/** Reads a file into a song: its tags (or its name), its length, and its cover. */
async function readSong(picked: Picked): Promise<Read> {
	const { file, handle, path } = picked;
	const id = localIdFor(file);
	const known = entries.get(id);
	if (known) return { song: known.song, cover: null };

	const [tags, probed] = await Promise.all([readTags(file), probe(file)]);
	if (!probed.playable) return { error: 'unsupported' };

	const named = namesFromFileName(file.name);
	let cover = tags.cover && (await drawable(tags.cover)) ? tags.cover : null;
	const title = tags.title || named.title;
	const artist = tags.artist || named.artist || UNKNOWN_ARTIST;
	cover ??= await placeholderCover(`${title}${artist}`, title);
	const coverURL = cover ? URL.createObjectURL(cover) : null;
	const small = cover ? await shrink(cover, 320) : null;
	const coverData = small ? await dataAddress(small) : null;

	const song: Song = {
		type: ContentType.Song,
		id,
		videoId: id,
		name: title,
		artist: { id: null, name: artist },
		album: tags.album ? { id: '', name: tags.album } : null,
		duration: probed.duration,
		thumbnail: coverURL,
		video: isVideoFile(file) || undefined
	};
	entries.set(id, { file, song, cover: coverURL, coverData, handle, path });
	return { song, cover };
}

// ----------------------------------------------------------------------------------------------------------- queue

const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Reads the files and puts them in the queue. The first one is played at once (and the rest follow it into the queue as they
 * are read), as opening a file from the desktop would. Not while in a session: the others can't hear a file only this device has.
 */
export async function addLocalFiles(store: Store, picked: Picked[], notify: Notify): Promise<void> {
	const room = store.get(sessionAtom);
	if (room && !store.get(isHostAtom)) {
		notify({
			status: 'info',
			title: 'Only the host can play local files',
			description: 'A file from this device is shared with the session by whoever hosts it. Ask the host to play it, or leave the session.'
		});
		return;
	}

	const audio: Picked[] = [];
	const unplayable: string[] = [];
	let ignored = 0;
	for (const item of picked) {
		if (looksLikeAudio(item.file)) audio.push(item);
		else if (isKnownUnplayable(item.file)) unplayable.push(extensionOf(item.file.name));
		else ignored++;
	}
	if (audio.length === 0) {
		notify(
			unplayable.length > 0
				? {
						status: 'error',
						title: `.${[...new Set(unplayable)].join(', .')} files can't be played here`,
						description: 'Browsers can play MP3, M4A/AAC, FLAC, Ogg/Opus, WAV and WebM.'
					}
				: { status: 'warning', title: ignored > 0 ? 'No audio files found' : 'Nothing to open' }
		);
		return;
	}
	audio.sort((a, b) => naturalOrder.compare(a.file.name, b.file.name));
	let tooMany = 0;
	if (audio.length > MAX_FILES) {
		tooMany = audio.length - MAX_FILES;
		audio.length = MAX_FILES;
	}

	const progress = `local-files-${Date.now()}`;
	const failed: string[] = unplayable.map((extension) => `.${extension}`);
	const tooBig: string[] = [];
	const total = audio.length;
	let done = 0;
	let started = false;
	const pending: Song[] = [];

	const flush = () => {
		if (pending.length === 0) return;
		const queue = { ...store.get(currentPlaylistAtom) };
		const songs = pending.splice(0);
		for (const song of songs) queue[song.id] ??= song;
		store.set(currentPlaylistAtom, queue);
		for (const song of songs) holding.delete(song.id);
	};

	const start = (song: Song) => {
		const queue = store.get(currentPlaylistAtom);
		if (!queue[song.id]) store.set(currentPlaylistAtom, { ...queue, [song.id]: song });
		holding.delete(song.id);
		const controls = store.get(mediaControlsAtom) ?? defaultMediaControls;
		if (store.get(currentMediaAtom)?.id === song.id) {
			store.set(mediaControlsAtom, { ...controls, isPlaying: true });
			return;
		}
		store.set(mediaControlsAtom, { ...controls, isLoading: true, isPlaying: false });
		store.set(currentMediaAtom, song);
		holding.delete(song.id);
	};

	// Files are read a few at a time and finish in any order; they join the queue in the order they were given.
	const finished: (Song | null | undefined)[] = [];
	let cursor = 0;
	const handle = async (item: Picked, index: number) => {
		let result: Read = await readSong(item).catch(() => ({ error: 'unsupported' as const }));
		// In a session the others hear the file too: it goes to the server first, and the song carries where it is.
		if (room && !('error' in result) && !result.song.sharedUrl?.startsWith(`${shareBase(room)}/`)) {
			holding.add(result.song.id);
			notify({ id: progress, status: 'info', title: `Sharing ${result.song.name}…` });
			const url = await shareFile(room, item.file);
			const entry = entries.get(result.song.id);
			if (url && entry) {
				entry.song = { ...entry.song, sharedUrl: url, thumbnail: entry.coverData ?? entry.song.thumbnail };
				shared.set(entry.song.id, url);
				result = { song: entry.song, cover: result.cover };
			} else {
				result = { error: 'unsupported' };
				holding.delete(item.file ? localIdFor(item.file) : '');
				tooBig.push(item.file.name);
			}
		}
		done++;
		if ('error' in result) {
			failed.push(item.file.name);
			finished[index] = null;
		} else {
			holding.add(result.song.id);
			finished[index] = result.song;
			void remember(result.song, item.handle ?? item.path, result.cover);
		}
		while (finished[cursor] !== undefined) {
			const song = finished[cursor++];
			if (!song) continue;
			if (!started) {
				started = true;
				start(song);
			} else {
				pending.push(song);
				if (pending.length >= 12) flush();
			}
		}
		if (total > 3 && done < total && done % 5 === 0) {
			notify({ id: progress, status: 'info', title: `Reading your files… ${done} of ${total}` });
		}
	};

	// The first one alone, so playback starts as soon as it can; the rest then, a few at a time.
	await handle(audio[0] as Picked, 0);
	let next = 1;
	await Promise.all(
		Array.from({ length: Math.min(READ_AT_ONCE, audio.length - 1) }, async () => {
			while (next < audio.length) {
				const index = next++;
				await handle(audio[index] as Picked, index);
			}
		})
	);
	flush();

	const added = done - failed.length;
	if (failed.length > 0 || tooMany > 0) {
		const names = failed.slice(0, 3).join(', ');
		const notShared = tooBig.length > 0 ? `${tooBig.length} couldn't be shared with the session (over 100 MB, or the server has no room).` : '';
		notify({
			id: progress,
			status: added > 0 ? 'warning' : 'error',
			title: added > 0 ? `Added ${added} song${added === 1 ? '' : 's'}` : "These files can't be played",
			description:
				[
					failed.length > tooBig.length ? `${failed.length - tooBig.length} couldn't be played (unsupported or damaged): ${names}${failed.length > 3 ? '…' : ''}` : '',
					notShared,
					tooMany > 0 ? `${tooMany} more were left out: the limit is ${MAX_FILES} at a time.` : ''
				]
					.filter(Boolean)
					.join(' ')
		});
	} else if (total > 1) {
		notify({ id: progress, status: 'success', title: `Added ${added} songs to the queue` });
	}
}

// -------------------------------------------------------------------------------------------------- cleaning up

/**
 * Lets go of what a local song holds (its cover's address, its file) once it has left the queue, and takes local songs out of
 * a session's queue (the others can't play them). Returns the function that stops watching.
 */
export function watchLocalSongs(store: Store, notify: Notify): () => void {
	const sweep = () => {
		const inUse = new Set<string>([...Object.keys(store.get(currentPlaylistAtom))]);
		const playing = store.get(currentMediaAtom)?.id;
		if (playing) inUse.add(playing);
		for (const song of store.get(upNextAtom)) inUse.add(song.id);
		for (const id of holding) inUse.add(id);
		for (const [id, entry] of entries) {
			if (inUse.has(id)) continue;
			if (entry.cover) URL.revokeObjectURL(entry.cover);
			// What was shared with a session is let go of on the server too.
			if (entry.song.sharedUrl) unshare(entry.song.sharedUrl);
			entries.delete(id);
		}
		for (const id of [...shared.keys()]) if (!inUse.has(id)) shared.delete(id);
	};

	// A shared song that arrives (from the host) is remembered, so the player knows where to play it from.
	const learn = () => {
		const songs: Media[] = [...Object.values(store.get(currentPlaylistAtom)), ...store.get(upNextAtom)];
		const current = store.get(currentMediaAtom);
		if (current) songs.push(current);
		for (const song of songs) {
			const url = (song as Song).sharedUrl;
			if (url && isLocalId(song.id)) shared.set(song.id, url);
		}
	};

	// Setting the queue wakes this up again before it is done: it must not start over.
	let leaving = false;
	const leaveSession = () => {
		if (leaving) return;
		leaving = true;
		try {
			leave();
		} finally {
			leaving = false;
		}
	};
	// Songs being sent to the server, so one is not sent twice while it is on its way.
	const sharing = new Set<string>();

	/** Local songs in the queue that the session can't hear yet. */
	const unshared = (room: string, media: Media | null | undefined) =>
		!!media && isLocalId(media.id) && !(media as Song).sharedUrl?.startsWith(`${shareBase(room)}/`);

	/** Takes songs that can't be played in the session out of the queue (and stops one that is playing). */
	const drop = (ids: string[], stopCurrent: boolean) => {
		if (ids.length === 0 && !stopCurrent) return;
		const rest: Record<string, Media> = {};
		for (const [id, media] of Object.entries(store.get(currentPlaylistAtom))) if (!ids.includes(id)) rest[id] = media;
		store.set(currentPlaylistAtom, rest);
		if (stopCurrent) {
			const controls = store.get(mediaControlsAtom) ?? defaultMediaControls;
			store.set(mediaControlsAtom, { ...controls, isPlaying: false, isLoading: false });
			store.set(currentMediaAtom, null);
		}
	};

	/** The host's own files that were already in the queue go to the server, so the session hears them. */
	const shareQueued = async (room: string, ids: string[]) => {
		const failed: string[] = [];
		let sent = 0;
		for (const id of ids) {
			const entry = entries.get(id);
			sharing.add(id);
			holding.add(id);
			try {
				const url = entry ? await shareFile(room, entry.file) : null;
				// The queue may have changed, or the session ended, while it was on its way.
				if (store.get(sessionAtom) !== room) {
					if (url) unshare(url);
					return;
				}
				const stillThere = !!store.get(currentPlaylistAtom)[id] || store.get(currentMediaAtom)?.id === id;
				if (!entry || !url) {
					failed.push(entry?.file.name ?? 'a file');
					drop([id], store.get(currentMediaAtom)?.id === id);
					continue;
				}
				entry.song = { ...entry.song, sharedUrl: url, thumbnail: entry.coverData ?? entry.song.thumbnail };
				shared.set(id, url);
				if (!stillThere) {
					unshare(url);
					continue;
				}
				sent++;
				// Both are updated before the id stops counting as "being sent", or the second update would send it again.
				const queue = store.get(currentPlaylistAtom);
				if (queue[id]) store.set(currentPlaylistAtom, { ...queue, [id]: entry.song });
				if (store.get(currentMediaAtom)?.id === id) store.set(currentMediaAtom, entry.song);
			} finally {
				sharing.delete(id);
				holding.delete(id);
			}
		}
		if (failed.length > 0) {
			notify({
				status: 'warning',
				title: `${failed.length} local file${failed.length === 1 ? '' : 's'} couldn't be shared`,
				description: 'Over 100 MB, or the server has no room: they left the queue.'
			});
		} else if (sent > 0) {
			notify({ status: 'success', title: sent === 1 ? 'Your local file is shared with the session' : `${sent} local files are shared with the session` });
		}
	};

	const leave = () => {
		const room = store.get(sessionAtom);
		if (!room) return;
		const queue = store.get(currentPlaylistAtom);
		const current = store.get(currentMediaAtom);
		const local = Object.keys(queue).filter((id) => unshared(room, queue[id]) && !sharing.has(id));
		const dropCurrent = unshared(room, current) && !!current && !sharing.has(current.id);
		if (local.length === 0 && !dropCurrent) return;

		// The host's files are sent to the server, so the session can hear them; anyone else's can't be.
		if (store.get(isHostAtom)) {
			const ids = [...new Set([...local, ...(dropCurrent && current ? [current.id] : [])])];
			const known = ids.filter((id) => entries.has(id));
			if (known.length > 0) {
				for (const id of known) sharing.add(id);
				notify({ id: 'local-share-queued', status: 'info', title: 'Sharing your local files with the session…' });
				void shareQueued(room, known);
			}
			const unknown = ids.filter((id) => !entries.has(id));
			drop(unknown.filter((id) => id in queue), dropCurrent && !!current && unknown.includes(current.id));
			return;
		}
		drop(local, dropCurrent);
		notify({
			status: 'info',
			title: 'Local files left the queue',
			description: 'Only the host can play files from their device in a session.'
		});
	};

	learn();
	const unsubscribe = [
		store.sub(currentPlaylistAtom, () => {
			learn();
			sweep();
			leaveSession();
		}),
		store.sub(currentMediaAtom, () => {
			learn();
			sweep();
		}),
		store.sub(upNextAtom, () => {
			learn();
			sweep();
		}),
		// Entering a session: whether this device is its host is known a moment later.
		store.sub(sessionAtom, () => void setTimeout(leaveSession, 0))
	];
	return () => {
		for (const stop of unsubscribe) stop();
	};
}

// -------------------------------------------------------------------------------------------------- finding files

const hasPicker = () => typeof window !== 'undefined' && 'showOpenFilePicker' in window;

/** Reads a folder's files (and its folders' files) in order. */
async function walkDirectory(directory: any, out: Picked[], depth = 0): Promise<void> {
	if (depth > 8) return;
	const children: any[] = [];
	for await (const [, child] of directory.entries()) children.push(child);
	children.sort((a, b) => naturalOrder.compare(a.name, b.name));
	for (const child of children) {
		if (out.length >= MAX_FILES * 2) return;
		if (child.kind === 'file') {
			const file: File | null = await child.getFile().catch(() => null);
			if (file) out.push({ file, handle: child });
		} else {
			await walkDirectory(child, out, depth + 1);
		}
	}
}

async function walkEntry(entry: any, out: Picked[], depth = 0): Promise<void> {
	if (depth > 8 || out.length >= MAX_FILES * 2) return;
	if (entry.isFile) {
		const file: File | null = await new Promise((resolve) => entry.file(resolve, () => resolve(null)));
		if (file) out.push({ file });
		return;
	}
	const reader = entry.createReader();
	const children: any[] = [];
	// A reader hands over its entries in batches.
	for (;;) {
		const batch: any[] = await new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
		if (batch.length === 0) break;
		children.push(...batch);
	}
	children.sort((a, b) => naturalOrder.compare(a.name, b.name));
	for (const child of children) await walkEntry(child, out, depth + 1);
}

/** Everything in a drop: files, and the files inside any folder. Must be called while the drop event is being handled. */
export async function collectDropped(data: DataTransfer): Promise<Picked[]> {
	// All of it is asked for before anything is awaited: the browser empties the drop once the event is over.
	const asked = [...data.items]
		.filter((item) => item.kind === 'file')
		.map((item) => ({
			handle: (item as any).getAsFileSystemHandle?.() as Promise<any> | undefined,
			entry: (item as any).webkitGetAsEntry?.() as any,
			file: item.getAsFile()
		}));
	const out: Picked[] = [];
	for (const { handle, entry, file } of asked) {
		const found = await handle?.catch(() => null);
		if (found?.kind === 'directory') await walkDirectory(found, out);
		else if (found?.kind === 'file') {
			const real: File | null = await found.getFile().catch(() => null);
			if (real) out.push({ file: real, handle: found });
		} else if (entry) await walkEntry(entry, out);
		else if (file) out.push({ file });
	}
	return out;
}

/** The old way to ask for files, for browsers without the file system picker (and no way to remember them). */
function pickWithInput(directory: boolean): Promise<Picked[]> {
	return new Promise((resolve) => {
		const input = document.createElement('input');
		input.type = 'file';
		input.multiple = true;
		if (directory) input.setAttribute('webkitdirectory', '');
		else input.accept = AUDIO_ACCEPT;
		input.style.display = 'none';
		const finish = () => {
			resolve([...(input.files ?? [])].map((file) => ({ file })));
			input.remove();
		};
		input.addEventListener('change', finish, { once: true });
		input.addEventListener('cancel', finish, { once: true });
		document.body.append(input);
		input.click();
	});
}

const isAbort = (error: unknown) => (error as { name?: string })?.name === 'AbortError';

/** Asks for audio files. Empty if the picker is closed without a choice. */
/**
 * In the desktop app the system's own dialog is used: the web view's pickers ask "let this site view files?" (or "upload these
 * files to this site?") and keep asking. Null where there is no such dialog.
 */
async function pickNatively(folder: boolean): Promise<Picked[] | null> {
	const opened = (window as { api?: { openedFiles?: { pick?: (folder: boolean) => Promise<OpenedFile[]>; read: (token: string) => Promise<ArrayBuffer> } } })
		.api?.openedFiles;
	if (!opened?.pick) return null;
	try {
		return await readOpened(await opened.pick(folder), opened.read);
	} catch {
		return null;
	}
}

export type OpenedFile = { token: string; name: string; size: number; modified: number; path: string };

/** Reads what the desktop app answered with into files. */
export async function readOpened(list: OpenedFile[], read: (token: string) => Promise<ArrayBuffer>): Promise<Picked[]> {
	const out: Picked[] = [];
	for (const item of list) {
		const bytes = await read(item.token).catch(() => null);
		if (bytes) out.push({ file: new File([bytes], item.name, { lastModified: item.modified }), path: item.path });
	}
	return out;
}

export async function pickFiles(): Promise<Picked[]> {
	if (typeof window !== 'undefined') {
		const native = await pickNatively(false);
		if (native) return native;
	}
	if (!hasPicker()) return pickWithInput(false);
	try {
		const handles: any[] = await (window as any).showOpenFilePicker({
			multiple: true,
			id: 'harmony-local-audio',
			types: [{ description: 'Audio', accept: { 'audio/*': AUDIO_ACCEPT.split(',').filter((entry) => entry.startsWith('.')) } }]
		});
		const out: Picked[] = [];
		for (const handle of handles) {
			const file: File | null = await handle.getFile().catch(() => null);
			if (file) out.push({ file, handle });
		}
		return out;
	} catch (error) {
		if (isAbort(error)) return [];
		return pickWithInput(false);
	}
}

/** Asks for a folder, and takes the audio files in it (and in the folders in it). */
export async function pickFolder(): Promise<Picked[]> {
	if (typeof window !== 'undefined') {
		const native = await pickNatively(true);
		if (native) return native;
	}
	if (typeof window === 'undefined' || !('showDirectoryPicker' in window)) return pickWithInput(true);
	try {
		const directory = await (window as any).showDirectoryPicker({ id: 'harmony-local-audio', mode: 'read' });
		const out: Picked[] = [];
		await walkDirectory(directory, out);
		return out;
	} catch (error) {
		if (isAbort(error)) return [];
		return pickWithInput(true);
	}
}

// ------------------------------------------------------------------------------------------------- remembering

/** A song that was added before: what the "Local files" shelf shows, and the handle that opens its file again. */
export type Recent = {
	id: string;
	title: string;
	artist: string;
	album: string | null;
	duration: number;
	cover: Blob | null;
	/** What opens the file again: the browser's handle, or, in the desktop app, where the file is. */
	handle?: FileSystemFileHandle;
	path?: string;
	at: number;
};

const DATABASE = 'harmony-local';
const STORE = 'recent';
const KEEP = 30;
const CHANGED = 'harmony-local-recents';

function database(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DATABASE, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
	try {
		const db = await database();
		return await new Promise<T | undefined>((resolve) => {
			const transaction = db.transaction(STORE, mode);
			const request = run(transaction.objectStore(STORE));
			transaction.oncomplete = () => {
				resolve(request.result);
				db.close();
			};
			transaction.onerror = transaction.onabort = () => {
				resolve(undefined);
				db.close();
			};
		});
	} catch {
		// No storage (a private window, a browser that refuses): nothing is remembered, and nothing else is affected.
		return undefined;
	}
}

async function remember(song: Song, opens: FileSystemFileHandle | string | undefined, cover: Blob | null): Promise<void> {
	// Without a handle or a path (a browser with no file system access) there is nothing that could open the file again.
	if (!opens || typeof indexedDB === 'undefined') return;
	const handle = typeof opens === 'string' ? undefined : opens;
	const path = typeof opens === 'string' ? opens : undefined;
	// A song added again (no new cover read) keeps the picture it had.
	const before = cover ? undefined : ((await inStore('readonly', (store) => store.get(song.id))) as Recent | undefined);
	const small = cover ? ((await shrink(cover)) ?? cover) : (before?.cover ?? null);
	const record: Recent = {
		id: song.id,
		title: song.name,
		artist: song.artist.name,
		album: song.album?.name ?? null,
		duration: song.duration,
		cover: small,
		handle,
		path,
		at: Date.now()
	};
	await inStore('readwrite', (store) => store.put(record));
	const all = await listRecents();
	for (const old of all.slice(KEEP)) await inStore('readwrite', (store) => store.delete(old.id));
	window.dispatchEvent(new Event(CHANGED));
}

/** Newest first. */
export async function listRecents(): Promise<Recent[]> {
	const all = ((await inStore('readonly', (store) => store.getAll())) ?? []) as Recent[];
	return all.sort((a, b) => b.at - a.at);
}

export async function forgetRecent(id: string): Promise<void> {
	await inStore('readwrite', (store) => store.delete(id));
	window.dispatchEvent(new Event(CHANGED));
}

export const onRecentsChanged = (listener: () => void) => {
	window.addEventListener(CHANGED, listener);
	return () => window.removeEventListener(CHANGED, listener);
};

/** Opens a remembered file again. The browser asks the listener before it lets a page read a file it had earlier. */
export async function openRecent(store: Store, recent: Recent, notify: Notify): Promise<void> {
	if (recent.path) {
		const opened = (window as { api?: { openedFiles?: { reopen?: (path: string) => Promise<OpenedFile | null>; read: (token: string) => Promise<ArrayBuffer> } } }).api
			?.openedFiles;
		const found = await opened?.reopen?.(recent.path).catch(() => null);
		const picked = found && opened ? await readOpened([found], opened.read) : [];
		if (picked.length > 0) {
			await addLocalFiles(store, picked, notify);
			return;
		}
		await forgetRecent(recent.id);
		notify({ status: 'error', title: 'That file has been moved or deleted', description: `${recent.title} was taken off the list.` });
		return;
	}
	const handle = recent.handle as FileSystemFileHandle & {
		queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
		requestPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
	};
	try {
		let state = (await handle.queryPermission?.({ mode: 'read' })) ?? 'granted';
		if (state !== 'granted') state = (await handle.requestPermission?.({ mode: 'read' })) ?? 'denied';
		if (state !== 'granted') {
			notify({ status: 'warning', title: 'Harmony needs your permission to open that file again' });
			return;
		}
		const file = await handle.getFile();
		await addLocalFiles(store, [{ file, handle }], notify);
	} catch {
		await forgetRecent(recent.id);
		notify({ status: 'error', title: 'That file has been moved or deleted', description: `${recent.title} was taken off the list.` });
	}
}
