// Turns what YouTube Music answers a signed-in account (through the desktop app) into the shapes the pages use. The
// same reading as the API server does for the signed-out ones, kept here so the account's answers go no further than
// this window, and so a change in YouTube's format is a fix to the website, not to the desktop app.

import type { Home, Shelf, ShelfItem } from './api';
import type { CollectionPageData, HistorySection, Link, PageTrack, PlaylistOption, Rating } from '../types/pages';

type Thumb = { url: string };

export const text = (o: any): string => o?.runs?.map((r: any) => r.text).join('') ?? '';

/** Upscales googleusercontent / ytimg thumbnails to a usable size. */
const bestThumb = (thumbs: Thumb[] | undefined, size = 400): string => {
	const url = thumbs?.[thumbs.length - 1]?.url ?? '';
	return url.replace(/=w\d+-h\d+/, `=w${size}-h${size}`);
};

/** The entities (artists, albums) a run of text links to. */
function runLinks(runs: any[] | undefined): Link[] {
	return (runs ?? [])
		.map((r) => ({ id: r.navigationEndpoint?.browseEndpoint?.browseId as string | undefined, name: r.text as string }))
		.filter((l): l is Link => !!l.id && (l.id.startsWith('UC') || l.id.startsWith('MPRE')));
}

// Audio tracks are "ATV"; anything else (official music video, user upload, live) is a video.
const kindOfWatch = (watch: any): 'SONG' | 'VIDEO' => {
	const type = watch?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;
	return type && type !== 'MUSIC_VIDEO_TYPE_ATV' ? 'VIDEO' : 'SONG';
};

/** A carousel or grid tile, or a list row. */
export function parseItem(entry: any): ShelfItem | null {
	const two = entry.musicTwoRowItemRenderer;
	const row = entry.musicResponsiveListItemRenderer;

	if (two) {
		const nav = two.navigationEndpoint;
		const watch = nav?.watchEndpoint;
		const browseId: string | undefined = nav?.browseEndpoint?.browseId;
		const base = {
			name: text(two.title),
			subtitle: text(two.subtitle),
			thumbnail: bestThumb(two.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails),
			links: runLinks(two.subtitle?.runs)
		};

		if (watch?.videoId) return { type: kindOfWatch(watch), id: watch.videoId, videoId: watch.videoId, ...base };
		if (watch?.playlistId) return { type: 'PLAYLIST', id: watch.playlistId, playlistId: watch.playlistId, ...base };
		if (!browseId) return null;
		if (browseId.startsWith('UC')) return { type: 'ARTIST', id: browseId, ...base };
		if (browseId.startsWith('MPRE') || browseId.startsWith('MPLA')) return { type: 'ALBUM', id: browseId, ...base };
		if (browseId.startsWith('VL')) return { type: 'PLAYLIST', id: browseId.slice(2), playlistId: browseId.slice(2), ...base };
		return null;
	}

	if (row) {
		const nav = row.navigationEndpoint;
		const play = row.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint;
		const cols = row.flexColumns?.map((c: any) => text(c.musicResponsiveListItemFlexColumnRenderer?.text)) ?? [];
		const metaRuns = (row.flexColumns ?? []).slice(1).flatMap((c: any) => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []);
		const base = {
			name: cols[0] ?? '',
			subtitle: cols.slice(1).filter(Boolean).join(' • '),
			thumbnail: bestThumb(row.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
			links: runLinks(metaRuns)
		};

		if (play?.videoId) return { type: kindOfWatch(play), id: play.videoId, videoId: play.videoId, playlistId: play.playlistId, ...base };

		// Library lists show artists, albums and playlists as rows that open their page.
		const browseId: string | undefined = nav?.browseEndpoint?.browseId;
		if (browseId?.startsWith('UC')) return { type: 'ARTIST', id: browseId, ...base };
		if (browseId?.startsWith('MPRE') || browseId?.startsWith('MPLA')) return { type: 'ALBUM', id: browseId, ...base };
		if (browseId?.startsWith('VL')) return { type: 'PLAYLIST', id: browseId.slice(2), playlistId: browseId.slice(2), ...base };
	}

	return null;
}

export function parseShelves(sections: any[] = []): Shelf[] {
	const shelves: Shelf[] = [];

	for (const section of sections) {
		const shelf = section.musicCarouselShelfRenderer ?? section.musicImmersiveCarouselShelfRenderer;
		if (!shelf) continue;

		const header = shelf.header?.musicCarouselShelfBasicHeaderRenderer;
		const items = (shelf.contents ?? []).map(parseItem).filter(Boolean) as ShelfItem[];
		const title = text(header?.title);
		if (!title || items.length === 0) continue;

		shelves.push({ title, subtitle: text(header?.strapline) || undefined, items });
	}

	return shelves;
}

/** Whether YouTube answered as the signed-in account. A lapsed session is answered as a visitor. */
export function answeredSignedIn(json: any): boolean {
	const groups: any[] = json?.responseContext?.serviceTrackingParams ?? [];
	for (const group of groups) {
		for (const param of group.params ?? []) if (param.key === 'logged_in') return param.value === '1';
	}
	// Nothing said: the answer is taken as it comes.
	return true;
}

export function parseHome(json: any): Home {
	const list = json?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer;
	if (!list) return { chips: [], shelves: [] };

	const chips = (list.header?.chipCloudRenderer?.chips ?? [])
		.map((c: any) => c.chipCloudChipRenderer)
		.filter(Boolean)
		.map((c: any) => ({ title: text(c.text), params: c.navigationEndpoint?.browseEndpoint?.params ?? '' }))
		.filter((c: { params: string }) => c.params);

	return {
		chips,
		shelves: parseShelves(list.contents),
		continuation: list.continuations?.[0]?.nextContinuationData?.continuation
	};
}

export function parseHomeContinuation(json: any): Home {
	const next = json?.continuationContents?.sectionListContinuation;
	return {
		chips: [],
		shelves: parseShelves(next?.contents),
		continuation: next?.continuations?.[0]?.nextContinuationData?.continuation
	};
}

// ─── Library lists ─────────────────────────────────────────────────────────────────────────────

/** A library tab: tiles in a grid, or rows in a list. */
export function parseLibrary(json: any): { items: ShelfItem[]; continuation?: string } {
	const sections: any[] = json?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
	const entries: any[] = [];
	let continuation: string | undefined;

	for (const section of sections) {
		const grid = section.gridRenderer;
		const shelf = section.musicShelfRenderer;
		if (grid) {
			entries.push(...(grid.items ?? []));
			continuation ??= grid.continuations?.[0]?.nextContinuationData?.continuation;
		}
		if (shelf) {
			entries.push(...(shelf.contents ?? []));
			continuation ??= shelf.continuations?.[0]?.nextContinuationData?.continuation;
		}
	}

	return { items: entries.map(parseItem).filter(Boolean) as ShelfItem[], continuation };
}

export function parseLibraryContinuation(json: any): { items: ShelfItem[]; continuation?: string } {
	const grid = json?.continuationContents?.gridContinuation;
	const shelf = json?.continuationContents?.musicShelfContinuation;
	const source = grid ?? shelf;
	const entries: any[] = grid ? (grid.items ?? []) : (shelf?.contents ?? []);
	return {
		items: entries.map(parseItem).filter(Boolean) as ShelfItem[],
		continuation: source?.continuations?.[0]?.nextContinuationData?.continuation
	};
}

// ─── Playlist and album pages ──────────────────────────────────────────────────────────────────

const thumbsOf = (renderer: any): Thumb[] | undefined => renderer?.musicThumbnailRenderer?.thumbnail?.thumbnails;
const resize = (url: string, w: number, h = w) => url.replace(/=w\d+-h\d+/, `=w${w}-h${h}`);
const lastThumb = (thumbs: Thumb[] | undefined, w: number, h = w) => resize(thumbs?.[thumbs.length - 1]?.url ?? '', w, h);

/** "4:36" or "1:02:03" to seconds. */
const toSeconds = (value: string) => {
	const parts = value.split(':').map(Number);
	return parts.length > 1 && parts.every((n) => !Number.isNaN(n)) ? parts.reduce((acc, n) => acc * 60 + n, 0) : 0;
};

export function parseTrack(entry: any): PageTrack | null {
	const it = entry.musicResponsiveListItemRenderer;
	if (!it) return null;

	const videoId: string | undefined =
		it.playlistItemData?.videoId ??
		it.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
	// Unavailable (greyed-out) tracks have no video to play.
	if (!videoId) return null;

	const columns: any[] = it.flexColumns ?? [];
	const column = (i: number) => columns[i]?.musicResponsiveListItemFlexColumnRenderer?.text;
	const meta: any[] = columns.slice(1).flatMap((c) => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []);

	const links = runLinks(meta);
	let artists = links.filter((l) => l.id.startsWith('UC'));
	const album = links.find((l) => l.id.startsWith('MPRE')) ?? null;
	const plays = meta.map((r) => r.text as string).find((t) => /\b(plays|views)\b/i.test(t));

	// Artists with no page (e.g. "Various Artists") come as plain text in the first meta column.
	if (artists.length === 0) {
		const plain = text(column(1)).split(' • ')[0]?.trim();
		if (plain && !/\b(plays|views)\b/i.test(plain) && plain !== album?.name) artists = [{ id: '', name: plain }];
	}

	return {
		videoId,
		name: text(column(0)),
		artists,
		album,
		plays,
		duration: toSeconds(text(it.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text)),
		thumbnail: lastThumb(thumbsOf(it.thumbnail), 120) || null,
		explicit: !!it.badges?.some((b: any) => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE'),
		setVideoId: it.playlistItemData?.playlistSetVideoId || undefined
	};
}

const parseTracks = (contents: any[] | undefined) => (contents ?? []).map(parseTrack).filter(Boolean) as PageTrack[];

/** The first answer for an album or a playlist, and where the rest of its tracks are. */
export function parseCollection(json: any, kind: 'ALBUM' | 'PLAYLIST', id: string): { page: CollectionPageData; continuation?: string } | null {
	const two = json?.contents?.twoColumnBrowseResultsRenderer;
	const primary: any[] = two?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
	const secondary: any[] = two?.secondaryContents?.sectionListRenderer?.contents ?? [];
	// The account's own playlists wrap their header in an editable one, which also says who can see the playlist.
	const wrapped = primary.find((c) => c.musicResponsiveHeaderRenderer ?? c.musicEditablePlaylistDetailHeaderRenderer);
	const editableHeader = wrapped?.musicEditablePlaylistDetailHeaderRenderer;
	const header = editableHeader?.header?.musicResponsiveHeaderRenderer ?? wrapped?.musicResponsiveHeaderRenderer;
	if (!header) return null;
	const privacy = editableHeader?.editHeader?.musicPlaylistEditHeaderRenderer?.privacy;
	const library = libraryState(header);

	const shelf = secondary.find((c) => c.musicShelfRenderer ?? c.musicPlaylistShelfRenderer);
	const list = shelf?.musicShelfRenderer ?? shelf?.musicPlaylistShelfRenderer;

	const subtitle = text(header.subtitle).split(' • ');
	const counts = text(header.secondSubtitle).split(' • ');
	const artists = runLinks(header.straplineTextOne?.runs).filter((l) => l.id.startsWith('UC'));
	const byline =
		artists.length === 0
			? text(header.straplineTextOne) || (header.facepile?.avatarStackViewModel?.text?.content as string | undefined)
			: undefined;

	return {
		page: {
			type: kind,
			id,
			name: text(header.title),
			kind: subtitle[0] || (kind === 'ALBUM' ? 'Album' : 'Playlist'),
			year: subtitle.find((part) => /^\d{4}$/.test(part)),
			artists,
			byline: byline || undefined,
			thumbnail: lastThumb(thumbsOf(header.thumbnail), 544),
			songsText: counts.find((c) => /\b(songs?|tracks?|episodes?)\b/i.test(c)),
			durationText: counts.find((c) => /\b(hours?|minutes?|seconds?)\b/i.test(c)),
			viewsText: counts.find((c) => /\bviews?\b/i.test(c)),
			description: text(header.description?.musicDescriptionShelfRenderer?.description),
			tracks: parseTracks(list?.contents),
			shelves: parseShelves(secondary),
			...(editableHeader && kind === 'PLAYLIST'
				? { editable: true, privacy: privacy === 'PUBLIC' || privacy === 'UNLISTED' || privacy === 'PRIVATE' ? privacy : undefined }
				: {}),
			// An own playlist has no save button; an album or someone else's playlist has.
			...(library ? { saved: library.saved, saveId: library.saveId } : {})
		},
		continuation: list?.continuations?.[0]?.nextContinuationData?.continuation
	};
}

export function parseCollectionContinuation(json: any): { tracks: PageTrack[]; continuation?: string } {
	const more = json?.continuationContents?.musicPlaylistShelfContinuation ?? json?.continuationContents?.musicShelfContinuation;
	return { tracks: parseTracks(more?.contents), continuation: more?.continuations?.[0]?.nextContinuationData?.continuation };
}

// ─── What the account does with a song, a playlist or an artist ────────────────────────────────

/** The first thing anywhere in `json` that `pick` returns something for. */
function findIn<T>(json: any, pick: (node: any) => T | undefined, depth = 0): T | undefined {
	if (!json || typeof json !== 'object' || depth > 40) return undefined;
	const found = pick(json);
	if (found !== undefined) return found;
	for (const value of Array.isArray(json) ? json : Object.values(json)) {
		const inner = findIn(value, pick, depth + 1);
		if (inner !== undefined) return inner;
	}
	return undefined;
}

/**
 * Whether an album or playlist is in the library, from the header's save button: it is if pressing the button would take the
 * like off. Also the id that saving goes by. Nothing when the header has no such button (an own playlist, or a signed-out page).
 */
export function libraryState(header: any): { saved: boolean; saveId: string } | undefined {
	return findIn(header?.buttons, (node) => {
		const toggle = node?.toggleButtonRenderer;
		if (!toggle) return undefined;
		const off = toggle.defaultServiceEndpoint?.likeEndpoint;
		const on = toggle.toggledServiceEndpoint?.likeEndpoint;
		if (!off || !on) return undefined;
		const saveId: string | undefined = off.target?.playlistId ?? on.target?.playlistId;
		if (!saveId) return undefined;
		const press = toggle.isToggled ? on : off;
		return { saved: press.status === 'INDIFFERENT', saveId };
	});
}

/** The like button's state, from the answer to `next` for a song. */
export function parseRating(json: any): Rating {
	const status = findIn(json?.playerOverlays, (node) => node?.likeButtonRenderer?.likeStatus as string | undefined);
	return status === 'LIKE' || status === 'DISLIKE' ? status : 'INDIFFERENT';
}

/** The account's own playlists, as offered for adding the songs asked about. */
export function parsePlaylistOptions(json: any): PlaylistOption[] {
	const playlists: any[] = json?.contents?.[0]?.addToPlaylistRenderer?.playlists ?? [];
	return playlists
		.map((p) => p.playlistAddToOptionRenderer)
		.filter((o) => o?.playlistId)
		.map((o) => ({
			id: o.playlistId as string,
			title: (o.title?.simpleText as string | undefined) ?? text(o.title),
			contains: o.containsSelectedVideos === 'ALL'
		}));
}

/** Whether YouTube made a change to a playlist: a refusal, such as a full playlist, still answers 200. */
export const playlistEditSucceeded = (json: any): boolean => json?.status === 'STATUS_SUCCEEDED';

/** The new playlist's id, from the answer to creating one. */
export const createdPlaylistId = (json: any): string | undefined =>
	typeof json?.playlistId === 'string' ? json.playlistId : undefined;

/** Whether the account is subscribed to an artist, and the channel that subscribing goes by, from the artist's page. */
export function parseSubscription(json: any): { subscribed: boolean; channelId: string } | undefined {
	return findIn(json?.header, (node) => {
		const button = node?.subscribeButtonRenderer;
		if (!button || typeof button.channelId !== 'string') return undefined;
		return { subscribed: !!button.subscribed, channelId: button.channelId as string };
	});
}

/** The account's history: its plays in groups by when, and where the rest is. */
export function parseHistory(json: any): { sections: HistorySection[]; continuation?: string } {
	const list =
		json?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer ??
		json?.continuationContents?.sectionListContinuation;
	const sections: HistorySection[] = [];
	for (const entry of list?.contents ?? []) {
		const shelf = entry.musicShelfRenderer;
		if (!shelf) continue;
		const tracks = parseTracks(shelf.contents);
		if (tracks.length > 0) sections.push({ title: text(shelf.title) || 'Earlier', tracks });
	}
	return { sections, continuation: list?.continuations?.[0]?.nextContinuationData?.continuation };
}

// ─── The account itself ────────────────────────────────────────────────────────────────────────

export type AccountInfo = { name: string; handle?: string; photo?: string };

/** Who is signed in, from YouTube Music's account menu. */
export function parseAccount(json: any): AccountInfo | null {
	const popup = (json?.actions ?? []).map((a: any) => a.openPopupAction?.popup?.multiPageMenuRenderer).find(Boolean);
	const header = popup?.header?.activeAccountHeaderRenderer;
	const name = text(header?.accountName);
	if (!name) return null;

	const photos: Thumb[] | undefined = header.accountPhoto?.thumbnails;
	return {
		name,
		handle: text(header.channelHandle) || undefined,
		photo: photos?.[photos.length - 1]?.url
	};
}
