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

/** A CORS-enabled copy of a YouTube thumbnail, so its pixels can be read (some Google image hosts send no CORS headers). */
export const getImageProxyURL = (url: string) => `${getPrefix()}/api/content/image?url=${encodeURIComponent(url)}`;

const getStreamBase = () =>
	isDiscordActivity
		? `${getPrefix()}/streaming`
		: process.env.NODE_ENV === 'development'
			? 'http://localhost:4005'
			: 'https://harmony-streaming.tnfangel.com';

/** Google's image hosts resize on request: ask for about twice the size something is shown at, not 400px. */
export const sizedImage = (url: string, size: number) => url.replace(/=w\d+-h\d+/, `=w${size}-h${size}`);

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

/** A word (or part of one) with when it is sung, in seconds. */
export type Word = [start: number, end: number, text: string];

export type SearchFilter = 'songs' | 'videos' | 'albums' | 'artists' | 'playlists';
export type SearchSection = { title: string; filter: SearchFilter | null; items: ShelfItem[] };
/** A search result with the word YouTube Music labels it with: Song, Video, Album, Artist, Playlist… */
export type SearchItem = ShelfItem & { kind: string };
export type SearchPage = { top: SearchItem | null; topItems: SearchItem[]; results: SearchItem[]; sections: SearchSection[] };

export type Home = { chips: { title: string; params: string }[]; shelves: Shelf[]; continuation?: string };

async function getPage(kind: 'artist' | 'album' | 'playlist', id: string) {
	if (!id) return null;
	try {
		const res = await fetch(`${getPrefix()}/api/content/page/${kind}?id=${encodeURIComponent(id)}`);
		return res.ok ? await res.json() : null;
	} catch {
		return null;
	}
}

export const api = {
	getStreamURL: (songId: string) => {
		// An audio-file URL (not one containing "youtube.com/watch"): react-player picks its player by
		// sniffing the URL, and would otherwise load YouTube's embedded player instead of our stream.
		return `${getStreamBase()}/stream/${encodeURIComponent(songId)}.m4a`;
	},
	getDownloadURL: (songId: string, filename: string) => {
		return `${getStreamBase()}/stream/${encodeURIComponent(songId)}.m4a?dl=1&name=${encodeURIComponent(filename)}`;
	},
	getMediaStream: async (songId: string) => {
		const response = await fetch(api.getStreamURL(songId));
		return response;
	},
	content: {
		search: async (query: string) => {
			if (!query) return null;
			const res = await fetch(`${getPrefix()}/api/content/search?q=${encodeURIComponent(query)}`);
			if (!res.ok) return null;
			return res.json();
		},
		searchPage: async (query: string, filter?: SearchFilter): Promise<SearchPage | null> => {
			if (!query.trim()) return null;
			const qs = new URLSearchParams({ q: query });
			if (filter) qs.set('filter', filter);
			try {
				const res = await fetch(`${getPrefix()}/api/content/search-page?${qs}`);
				return res.ok ? res.json() : null;
			} catch {
				return null;
			}
		},
		mediaSearch: async (query: string) => {
			if (!query) return null;
			const res = await fetch(`${getPrefix()}/api/content/media/search?q=${encodeURIComponent(query)}`);
			if (!res.ok) return null;
			return res.json();
		},
		getHome: async (opts: { params?: string; continuation?: string } = {}): Promise<Home | null> => {
			const qs = new URLSearchParams();
			if (opts.params) qs.set('params', opts.params);
			if (opts.continuation) qs.set('continuation', opts.continuation);
			try {
				const res = await fetch(`${getPrefix()}/api/content/home?${qs}`);
				return res.ok ? res.json() : null;
			} catch {
				return null;
			}
		},
		lyrics: async (
			mediaId: string,
			name?: string,
			artist?: string,
			album?: string,
			duration?: number
		): Promise<{ lyrics: string[]; type: 'synced' | 'plain'; words?: Word[][] } | null> => {
			if (!mediaId) return null;
			const res = await fetch(
				`${getPrefix()}/api/content/media/lyrics?id=${encodeURIComponent(mediaId)}&name=${encodeURIComponent(name ?? '')}&artist=${encodeURIComponent(artist ?? '')}&album=${encodeURIComponent(album ?? '')}&duration=${duration ?? 0}`
			);
			if (!res.ok) return null;
			return res.json();
		},
		page: {
			artist: (id: string) => getPage('artist', id),
			album: (id: string) => getPage('album', id),
			playlist: (id: string) => getPage('playlist', id)
		},
		album: async (albumId: string) => {
			if (!albumId) return null;
			const res = await fetch(`${getPrefix()}/api/content/album?id=${encodeURIComponent(albumId)}`);
			if (!res.ok) return null;
			return res.json();
		},
		playlist: async (playlistId: string) => {
			if (!playlistId) return null;
			const res = await fetch(`${getPrefix()}/api/content/playlist?id=${encodeURIComponent(playlistId)}`);
			if (!res.ok) return null;
			return res.json();
		},
		artist: async (artistId: string) => {
			if (!artistId) return null;
			const res = await fetch(`${getPrefix()}/api/content/artist?id=${encodeURIComponent(artistId)}`);
			if (!res.ok) return null;
			return res.json();
		},
		song: async (songId: string) => {
			if (!songId) return null;
			const res = await fetch(`${getPrefix()}/api/content/song?id=${encodeURIComponent(songId)}`);
			if (!res.ok) return null;
			return res.json();
		},
		video: async (videoId: string) => {
			if (!videoId) return null;
			const res = await fetch(`${getPrefix()}/api/content/video?id=${encodeURIComponent(videoId)}`);
			if (!res.ok) return null;
			return res.json();
		},
		getUpNext: async (mediaId: string) => {
			if (!mediaId) return null;
			const res = await fetch(`${getPrefix()}/api/content/media/up-next?id=${encodeURIComponent(mediaId)}`);
			if (!res.ok) return null;
			return res.json();
		}
	}
};
