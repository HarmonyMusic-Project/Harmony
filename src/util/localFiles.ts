// Playing the listener's own audio files. Pure helpers: what counts as a local song, which files can be read, and what a
// song is called when its file has no tags. The browser side (reading, the queue, remembering) is in localLibrary.ts.

/** Ids of local songs start with this, so every part of the app can tell them from YouTube's. */
export const LOCAL_PREFIX = 'local:';

/** What a file with no artist in its tags is credited to. */
export const UNKNOWN_ARTIST = 'Unknown artist';

export const isLocalId = (id: string | null | undefined): boolean => !!id && id.startsWith(LOCAL_PREFIX);

export const isLocalMedia = (media: { id: string } | null | undefined): boolean => !!media && isLocalId(media.id);

/** Extensions the browser's own decoders commonly play. A file with another one is still tried if it says it is audio. */
const AUDIO_EXTENSIONS = new Set([
	'mp3',
	'm4a',
	'm4b',
	'aac',
	'flac',
	'ogg',
	'oga',
	'opus',
	'wav',
	'wave',
	'weba',
	'webm',
	'mka',
	'mp2',
	'aif',
	'aiff',
	'caf',
	// Videos play as their sound.
	'mp4',
	'm4v',
	'mov',
	'mkv',
	'ogv'
]);

const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'mov', 'mkv', 'ogv', 'webm']);

/** Whether a file has a picture to show in video mode (a .webm may be only sound, and then shows nothing). */
export const isVideoFile = (file: { name: string; type: string }): boolean =>
	file.type.startsWith('video/') || (!file.type.startsWith('audio/') && VIDEO_EXTENSIONS.has(extensionOf(file.name)));

/** Formats browsers can't play, named so the message can say what they are instead of just failing. */
const UNPLAYABLE_EXTENSIONS = new Set(['wma', 'ape', 'wv', 'mpc', 'tta', 'dsf', 'dff', 'mid', 'midi', 'amr', 'ra']);

export const extensionOf = (name: string): string => {
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

/** The value for a file picker's `accept`. */
export const AUDIO_ACCEPT = `audio/*,${[...AUDIO_EXTENSIONS].map((extension) => `.${extension}`).join(',')}`;

/** Whether a dropped or picked file looks like something to try playing (a folder's pictures and text are passed over). */
export function looksLikeAudio(file: { name: string; type: string }): boolean {
	const extension = extensionOf(file.name);
	if (UNPLAYABLE_EXTENSIONS.has(extension)) return false;
	return AUDIO_EXTENSIONS.has(extension) || file.type.startsWith('audio/');
}

/** Whether it is audio of a kind this app knows the browser cannot play: those get a message of their own. */
export const isKnownUnplayable = (file: { name: string }): boolean => UNPLAYABLE_EXTENSIONS.has(extensionOf(file.name));

/** A song's id: stable for the same file (name, size and date), so adding it twice finds the same song, even after a reload. */
export function localIdFor(file: { name: string; size: number; lastModified: number }): string {
	// FNV-1a over the three, twice with different seeds: 64 bits are plenty to keep one person's files apart.
	const text = `${file.name}|${file.size}|${file.lastModified}`;
	let a = 0x811c9dc5;
	let b = 0x01000193 ^ 0xdeadbeef;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		a = Math.imul(a ^ code, 0x01000193) >>> 0;
		b = Math.imul(b ^ code, 0x85ebca6b) >>> 0;
	}
	return `${LOCAL_PREFIX}${a.toString(36)}${b.toString(36)}`;
}

/** "01 - Artist - Title.mp3", "Artist - Title", "my_song" -> what to show when a file has no tags. */
export function namesFromFileName(fileName: string): { title: string; artist: string | null } {
	const base = fileName
		.replace(/\.[^./\\]{1,5}$/, '')
		.replace(/_/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	// A leading track number ("01", "01.", "01 -") is not part of the name.
	const withoutNumber = base.replace(/^\d{1,3}\s*[-.)]\s+/, '').trim() || base;
	const parts = withoutNumber.split(/\s+[-–—]\s+/);
	if (parts.length >= 2 && parts[0] && parts.slice(1).join(' - ')) {
		return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
	}
	return { title: withoutNumber || fileName, artist: null };
}

/** A duration the player can use: audio that can't say how long it is (live streams, damaged files) reads as 0. */
export const usableDuration = (seconds: number | null | undefined): number =>
	typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0;
