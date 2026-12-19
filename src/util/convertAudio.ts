import type { Media } from '../types/content/Media';
import { api, getImageUrl } from './api';

/**
 * Turning a song into the file the user picked, in the browser. The converter (mediabunny: WebCodecs plus small WASM
 * encoders for MP3 and FLAC) is loaded with a dynamic import, only once a conversion starts or the picker asks what the
 * browser can do, so none of it is in the app's own bundle.
 */

export type FormatId = 'm4a' | 'mp3' | 'opus' | 'webm' | 'flac' | 'wav';

export type FormatInfo = {
	id: FormatId;
	label: string;
	extension: string;
	/** What the choice is, in a few words. */
	blurb: string;
	/** Whether the audio is encoded again (and so loses a little, or gets bigger without gaining anything). */
	reencodes: boolean;
	/** One short line on the cost of the choice, shown next to it. */
	note: string;
	/** Whether it has a quality (bitrate) setting. */
	lossy: boolean;
};

export const FORMATS: FormatInfo[] = [
	{
		id: 'm4a',
		label: 'M4A',
		extension: 'm4a',
		blurb: 'AAC, the original audio',
		reencodes: false,
		note: 'No quality loss. Copied as is, with its tags and cover added.',
		lossy: false
	},
	{
		id: 'mp3',
		label: 'MP3',
		extension: 'mp3',
		blurb: 'Plays on anything',
		reencodes: true,
		note: 'Re-encodes: a little quality is lost.',
		lossy: true
	},
	{
		id: 'opus',
		label: 'OGG Opus',
		extension: 'ogg',
		blurb: 'Small and clean',
		reencodes: true,
		note: 'Re-encodes: a little quality is lost.',
		lossy: true
	},
	{
		id: 'webm',
		label: 'WebM Opus',
		extension: 'webm',
		blurb: 'Opus in a WebM file',
		reencodes: true,
		note: 'Re-encodes: a little quality is lost.',
		lossy: true
	},
	{
		id: 'flac',
		label: 'FLAC',
		extension: 'flac',
		blurb: 'Lossless copy of what it decodes to',
		reencodes: true,
		note: 'Re-encodes, but loses nothing more. Large file.',
		lossy: false
	},
	{
		id: 'wav',
		label: 'WAV',
		extension: 'wav',
		blurb: 'Raw, uncompressed audio',
		reencodes: true,
		note: 'Decodes only; loses nothing more. Very large file.',
		lossy: false
	}
];

export const BITRATES = [128, 192, 256, 320] as const;
export type Bitrate = (typeof BITRATES)[number];

/** The size a song comes to, roughly, for the picker (the original is about 130 kbit/s on YouTube Music). */
export function estimateBytes(format: FormatId, seconds: number, kbps: Bitrate): number {
	switch (format) {
		case 'm4a':
			return (seconds * 130_000) / 8;
		case 'wav':
			return seconds * 44100 * 2 * 2;
		case 'flac':
			return seconds * 44100 * 2 * 2 * 0.6;
		case 'opus':
		case 'webm':
			return (seconds * Math.min(kbps, 256) * 1000) / 8;
		default:
			return (seconds * kbps * 1000) / 8;
	}
}

export type Step = 'fetch' | 'encoder' | 'cover' | 'convert' | 'save';

export type Progress = {
	step: Step;
	/** 0 to 1, or null when it can't be told. */
	fraction: number | null;
	/** For the fetch step: bytes in so far, and in all if the server said. */
	bytes?: number;
	total?: number | null;
	/** For the cover step: whether there was a picture to put in. */
	cover?: boolean;
};

export class CancelledError extends Error {
	constructor() {
		super('Cancelled');
		this.name = 'CancelledError';
	}
}

/** What this browser can encode to, found once. Without WebCodecs only the original file is on offer. */
let capabilities: Promise<Record<FormatId, boolean>> | null = null;
export function formatSupport(): Promise<Record<FormatId, boolean>> {
	capabilities ??= (async () => {
		const none = { m4a: true, mp3: false, opus: false, webm: false, flac: false, wav: false };
		if (typeof window === 'undefined' || typeof AudioDecoder === 'undefined') return none;
		try {
			const lib = await loadLibrary();
			const [mp3, opus, flac] = await Promise.all([
				lib.canEncodeAudio('mp3'),
				lib.canEncodeAudio('opus'),
				lib.canEncodeAudio('flac')
			]);
			return { m4a: true, mp3, opus, webm: opus, flac, wav: true };
		} catch (error) {
			console.warn('Format support could not be read', error);
			return none;
		}
	})();
	return capabilities;
}

let library: Promise<typeof import('mediabunny')> | null = null;
function loadLibrary() {
	library ??= (async () => {
		const lib = await import('mediabunny');
		// Where the browser can't make these itself, the WASM encoders do (a few hundred kB each, fetched only here).
		if (!(await lib.canEncodeAudio('mp3'))) (await import('@mediabunny/mp3-encoder')).registerMp3Encoder();
		if (!(await lib.canEncodeAudio('flac'))) (await import('@mediabunny/flac-encoder')).registerFlacEncoder();
		return lib;
	})().catch((error) => {
		library = null;
		throw error;
	});
	return library;
}

const checkAborted = (signal: AbortSignal) => {
	if (signal.aborted) throw new CancelledError();
};

/** The song's bytes, with how far they have come. Kept as blob parts so a long song isn't one huge buffer. */
async function fetchSong(id: string, signal: AbortSignal, onProgress: (progress: Progress) => void): Promise<Blob> {
	onProgress({ step: 'fetch', fraction: 0, bytes: 0, total: null });
	const response = await fetch(api.getStreamURL(id), { signal });
	if (!response.ok || !response.body) throw new Error(`The audio could not be fetched (${response.status}).`);
	const length = Number(response.headers.get('content-length'));
	const total = Number.isFinite(length) && length > 0 ? length : null;
	const reader = response.body.getReader();
	const parts: Uint8Array[] = [];
	let bytes = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		parts.push(value);
		bytes += value.byteLength;
		onProgress({ step: 'fetch', fraction: total ? Math.min(1, bytes / total) : null, bytes, total });
	}
	if (bytes === 0) throw new Error('The audio came back empty.');
	return new Blob(parts as BlobPart[], { type: response.headers.get('content-type') || 'audio/mp4' });
}

/** The cover as a JPEG (every container takes that), or null if it can't be had: the song is still saved without it. */
async function fetchCover(media: Media, signal: AbortSignal): Promise<Uint8Array | null> {
	if (!media.thumbnail) return null;
	const source = media.thumbnail.replace(/=w\d+-h\d+[^&]*$/, '=w600-h600-l90-rj');
	// Straight from the image server if it lets a page read it; otherwise through the app's own image route, which
	// fetches it server-side (Google's servers answer a page's own request with "too many" or without CORS headers).
	const candidates = [getImageUrl(source), `/_next/image?url=${encodeURIComponent(source)}&w=640&q=90`];
	for (const url of candidates) {
		try {
			const response = await fetch(url, { signal });
			if (!response.ok) continue;
			const bitmap = await createImageBitmap(await response.blob());
			const side = Math.min(bitmap.width, bitmap.height);
			const size = Math.min(side, 600);
			const canvas = new OffscreenCanvas(size, size);
			// The square middle, which is what the art is (YouTube's thumbnails of songs can be wide, with bars).
			canvas
				.getContext('2d')
				?.drawImage(
					bitmap,
					(bitmap.width - side) / 2,
					(bitmap.height - side) / 2,
					side,
					side,
					0,
					0,
					size,
					size
				);
			bitmap.close();
			const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
			return new Uint8Array(await jpeg.arrayBuffer());
		} catch {
			if (signal.aborted) throw new CancelledError();
		}
	}
	return null;
}

export const fileNameFor = (media: Media, extension: string) =>
	`${`${media.artist.name} - ${media.name}`
		.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
		.trim()
		.slice(0, 150)}.${extension}`;

export type Job = {
	media: Media;
	format: FormatId;
	kbps: Bitrate;
	signal: AbortSignal;
	onProgress: (progress: Progress) => void;
	/** The song as already fetched, so a retry or a second format doesn't download it again. */
	source?: Blob | null;
};

export async function convertSong(job: Job): Promise<{ blob: Blob; fileName: string; source: Blob }> {
	const { media, format, kbps, signal, onProgress } = job;
	const info = FORMATS.find((entry) => entry.id === format)!;

	const source = job.source ?? (await fetchSong(media.id, signal, onProgress));
	checkAborted(signal);
	onProgress({ step: 'fetch', fraction: 1, bytes: source.size, total: source.size });

	onProgress({ step: 'encoder', fraction: null });
	const lib = await loadLibrary();
	checkAborted(signal);

	onProgress({ step: 'cover', fraction: null });
	const cover = await fetchCover(media, signal);
	checkAborted(signal);
	onProgress({ step: 'cover', fraction: 1, cover: !!cover });

	const outputFormat = {
		m4a: () => new lib.Mp4OutputFormat({ fastStart: 'in-memory' }),
		mp3: () => new lib.Mp3OutputFormat(),
		opus: () => new lib.OggOutputFormat(),
		webm: () => new lib.WebMOutputFormat(),
		flac: () => new lib.FlacOutputFormat(),
		wav: () => new lib.WavOutputFormat()
	}[format]();
	const codec = { m4a: 'aac', mp3: 'mp3', opus: 'opus', webm: 'opus', flac: 'flac', wav: 'pcm-s16' }[format] as 'aac';

	const input = new lib.Input({ formats: lib.ALL_FORMATS, source: new lib.BlobSource(source) });
	const target = new lib.BufferTarget();
	const output = new lib.Output({ format: outputFormat, target });
	let conversion: Awaited<ReturnType<typeof lib.Conversion.init>> | null = null;
	const onAbort = () => void conversion?.cancel();
	signal.addEventListener('abort', onAbort);
	try {
		conversion = await lib.Conversion.init({
			input,
			output,
			// The original is copied; the rest are decoded and encoded again, to what was asked.
			audio: info.reencodes
				? { codec, ...(info.lossy ? { bitrate: kbps * 1000 } : {}), numberOfChannels: 2, sampleRate: 44100 }
				: { codec },
			video: { discard: true },
			tags: (found) => ({
				...found,
				title: media.name,
				artist: media.artist.name,
				album: media.album?.name ?? found.album,
				images: cover ? [{ data: cover, mimeType: 'image/jpeg', kind: 'coverFront' }] : found.images
			}),
			showWarnings: false
		});
		checkAborted(signal);
		if (!conversion.isValid) throw new Error("This browser can't make that format from this song.");
		conversion.onProgress = (fraction) => onProgress({ step: 'convert', fraction });
		onProgress({ step: 'convert', fraction: 0 });
		await conversion.execute();
		checkAborted(signal);
		const buffer = target.buffer;
		if (!buffer) throw new Error('Nothing came out of the conversion.');
		return {
			blob: new Blob([buffer], { type: format === 'm4a' ? 'audio/mp4' : outputFormat.mimeType }),
			fileName: fileNameFor(media, info.extension),
			source
		};
	} catch (error) {
		if (signal.aborted) throw new CancelledError();
		throw error;
	} finally {
		signal.removeEventListener('abort', onAbort);
		input.dispose?.();
	}
}

/** Hands the file to the browser as a download. */
export function saveFile(blob: Blob, fileName: string) {
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = fileName;
	document.body.appendChild(link);
	link.click();
	link.remove();
	// Left for a while: some browsers read the file only after the click has returned.
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
