import { accountCollection, accountHome, isAccountSignedIn } from './account';
import { cachedJson } from './cachedJson';
import { takeEarlyHome } from './earlyHome';
import type { SongPageData } from '../types/pages';
import type { LyricSource, LyricsResult } from './lyricsLoader';

let isDiscordActivity = false;

export function setIsDiscordActivity(isActive: boolean) {
	isDiscordActivity = isActive;
}

const getPrefix = () =>
	isDiscordActivity
		? '/.proxy'
		: process.env.NODE_ENV === 'development'
			? 'http://localhost:4004'
			: 'https://harmony-api.tnfangel.com';

// How long an answer is reused before the server is asked again.
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const FRESH_FOR = {
	search: 10 * MINUTE,
	suggestions: 10 * MINUTE,
	related: HOUR,
	// Artist, album and playlist pages change now and then (new releases, edited playlists).
	page: 30 * MINUTE,
	upNext: HOUR,
	// Lyrics can get better, for instance word timings turning up later.
	lyrics: 24 * HOUR,
	// A song's title and length don't change.
	details: 7 * 24 * HOUR
};

const lyricsPath = (mediaId: string, name?: string, artist?: string, album?: string, duration?: number) =>
	`media/lyrics?id=${encodeURIComponent(mediaId)}&name=${encodeURIComponent(name ?? '')}&artist=${encodeURIComponent(artist ?? '')}&album=${encodeURIComponent(album ?? '')}&duration=${duration ?? 0}`;

const getJson = <T = any>(path: string, maxAge: number) => cachedJson<T>(`${getPrefix()}/api/content/${path}`, maxAge);

/** A CORS-enabled copy of a YouTube thumbnail, so its pixels can be read (some Google image hosts send no CORS headers). */
export const getImageProxyURL = (url: string) => `${getPrefix()}/api/content/image?url=${encodeURIComponent(url)}`;

export const getStreamBase = () =>
	isDiscordActivity
		? `${getPrefix()}/streaming`
		: process.env.NODE_ENV === 'development'
			? 'http://localhost:4005'
			: 'https://harmony-streaming.tnfangel.com';

/**
 * Where the desktop app answers requests for songs (straight from YouTube on the user's own connection, with the
 * streaming server as backup). Versions of the app that redirect those requests themselves don't set it.
 */
const getDesktopAudioBase = () =>
	typeof window === 'undefined' ? undefined : (window as { api?: { audioBase?: string } }).api?.audioBase;

/** Google's image hosts resize on request: ask for about twice the size something is shown at, not 400px. */
export const sizedImage = (url: string, size: number) =>
	url.replace(/=(w\d+-h\d+|s\d+)/, (_, asked: string) => (asked.startsWith('s') ? `=s${size}` : `=w${size}-h${size}`));

export const getImageUrl = (url: string) => (isDiscordActivity ? `/.proxy/image?url=${url}` : url);

export type ShelfItem = {
	type: 'SONG' | 'VIDEO' | 'ALBUM' | 'PLAYLIST' | 'ARTIST';
	id: string;
	videoId?: string;
	playlistId?: string;
	name: string;
	subtitle: string;
	thumbnail: string;
	/** Artists and albums named in the subtitle, so they can be opened from it. */
	links?: { id: string; name: string }[];
};

export type Shelf = { title: string; subtitle?: string; items: ShelfItem[] };

/** A song's "Related" tab: shelves of songs, playlists, artists and albums, and some words about the artist. */
export type Related = { shelves: Shelf[]; about?: { title: string; text: string } };

/** A word (or part of one) with when it is sung, in seconds. */
export type Word = [start: number, end: number, text: string];

export type SearchFilter = 'songs' | 'videos' | 'albums' | 'artists' | 'playlists';
export type SearchSection = { title: string; filter: SearchFilter | null; items: ShelfItem[] };
/** A search result with the word YouTube Music labels it with: Song, Video, Album, Artist, Playlist… */
export type SearchItem = ShelfItem & { kind: string };
export type SearchPage = { top: SearchItem | null; topItems: SearchItem[]; results: SearchItem[]; sections: SearchSection[] };

/** The listener's country, from the browser's languages ("es-ES" says ES), for a feed of what is played there. */
const getRegion = () =>
	typeof navigator === 'undefined'
		? undefined
		: navigator.languages.map((language) => /-([A-Z]{2})$/.exec(language)?.[1]).find(Boolean);

export type Home = { chips: { title: string; params: string }[]; shelves: Shelf[]; continuation?: string };

const getPage = async (kind: 'artist' | 'album' | 'playlist', id: string) => {
	if (!id) return null;
	// Signed in (in the desktop app), playlists and albums come from the account, which is how its private ones open.
	if (isAccountSignedIn() && kind !== 'artist') {
		const mine = await accountCollection(kind === 'album' ? 'ALBUM' : 'PLAYLIST', id);
		if (mine) return mine;
	}
	return getJson(`page/${kind}?id=${encodeURIComponent(id)}`, FRESH_FOR.page);
};

export const api = {
	getStreamURL: (songId: string) => {
		// An audio-file URL (not one containing "youtube.com/watch"): react-player picks its player by
		// sniffing the URL, and would otherwise load YouTube's embedded player instead of our stream.
		return `${getDesktopAudioBase() ?? getStreamBase()}/stream/${encodeURIComponent(songId)}.m4a`;
	},
	/**
	 * The picture without sound, for video mode. No ".mp4" on the end: the CDN treats such an address as a file to
	 * cache and, the first time, asks the server for all of it instead of the part wanted. A video that arrives like
	 * that has no length, and can't be seeked in.
	 */
	getVideoURL: (songId: string) => `${getStreamBase()}/video/${encodeURIComponent(songId)}`,
	getMediaStream: async (songId: string) => {
		const response = await fetch(api.getStreamURL(songId));
		return response;
	},
	content: {
		search: async (query: string) =>
			query ? getJson(`search?q=${encodeURIComponent(query)}`, FRESH_FOR.search) : null,
		searchPage: async (query: string, filter?: SearchFilter): Promise<SearchPage | null> => {
			if (!query.trim()) return null;
			const qs = new URLSearchParams({ q: query });
			if (filter) qs.set('filter', filter);
			return getJson<SearchPage>(`search-page?${qs}`, FRESH_FOR.search);
		},
		/** What YouTube Music's own "Related" tab holds for a song. */
		related: async (songId: string): Promise<Related | null> =>
			songId ? getJson<Related>(`media/related?id=${encodeURIComponent(songId)}`, FRESH_FOR.related).catch(() => null) : null,
		/** What YouTube Music suggests as you type a search. */
		searchSuggestions: async (query: string): Promise<string[]> => {
			if (!query.trim()) return [];
			const list = await getJson<unknown>(`media/search/suggestions?q=${encodeURIComponent(query.trim())}`, FRESH_FOR.suggestions).catch(() => null);
			return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === 'string') : [];
		},
		mediaSearch: async (query: string) =>
			query ? getJson(`media/search?q=${encodeURIComponent(query)}`, FRESH_FOR.search) : null,
		getHome: async (opts: { params?: string; continuation?: string } = {}): Promise<Home | null> => {
			if (isAccountSignedIn()) {
				const mine = await accountHome(opts);
				if (mine) return mine;
			}
			const qs = new URLSearchParams();
			const region = getRegion();
			if (region) qs.set('gl', region);
			if (opts.params) qs.set('params', opts.params);
			if (opts.continuation) qs.set('continuation', opts.continuation);
			const url = `${getPrefix()}/api/content/home?${qs}`;
			const early = await takeEarlyHome(url);
			if (early) return early;
			try {
				const res = await fetch(url);
				return res.ok ? res.json() : null;
			} catch {
				return null;
			}
		},
		/** The best of all of the lyrics providers, which the API asks at once (what older clients use). */
		lyrics: async (
			mediaId: string,
			name?: string,
			artist?: string,
			album?: string,
			duration?: number
		): Promise<LyricsResult | null> => {
			if (!mediaId) return null;
			return getJson(lyricsPath(mediaId, name, artist, album, duration), FRESH_FOR.lyrics);
		},
		/** What one provider has, so the first to answer can be shown while the others are still looking. */
		lyricsFrom: async (
			source: LyricSource,
			mediaId: string,
			name?: string,
			artist?: string,
			album?: string,
			duration?: number
		): Promise<LyricsResult | null> => {
			if (!mediaId) return null;
			return getJson(`${lyricsPath(mediaId, name, artist, album, duration)}&source=${source}`, FRESH_FOR.lyrics);
		},
		page: {
			artist: (id: string) => getPage('artist', id),
			album: (id: string) => getPage('album', id),
			playlist: (id: string) => getPage('playlist', id)
		},
		/** A song's own page. `missing` is a song YouTube Music has no page for (removed, private, or never existed). */
		songPage: async (videoId: string): Promise<{ song: SongPageData | null; missing: boolean }> => {
			if (!videoId) return { song: null, missing: true };
			const url = `${getPrefix()}/api/content/page/song?id=${encodeURIComponent(videoId)}`;
			const song = await cachedJson<SongPageData>(url, FRESH_FOR.details);
			if (song?.videoId) return { song, missing: false };
			// Nothing cached or served: ask once more to tell a song that is gone from a server that is down.
			try {
				return { song: null, missing: (await fetch(url)).status === 404 };
			} catch {
				return { song: null, missing: false };
			}
		},
		album: async (albumId: string) =>
			albumId ? getJson(`album?id=${encodeURIComponent(albumId)}`, FRESH_FOR.page) : null,
		playlist: async (playlistId: string) =>
			playlistId ? getJson(`playlist?id=${encodeURIComponent(playlistId)}`, FRESH_FOR.page) : null,
		artist: async (artistId: string) =>
			artistId ? getJson(`artist?id=${encodeURIComponent(artistId)}`, FRESH_FOR.page) : null,
		song: async (songId: string) =>
			songId ? getJson(`song?id=${encodeURIComponent(songId)}`, FRESH_FOR.details) : null,
		video: async (videoId: string) =>
			videoId ? getJson(`video?id=${encodeURIComponent(videoId)}`, FRESH_FOR.details) : null,
		getUpNext: async (mediaId: string) =>
			mediaId ? getJson(`media/up-next?id=${encodeURIComponent(mediaId)}`, FRESH_FOR.upNext) : null
	}
};
