// Shapes returned by the API's /api/content/page/* endpoints.

export type Link = { id: string; name: string };

export type PageTrack = {
	videoId: string;
	name: string;
	artists: Link[];
	album: Link | null;
	plays?: string;
	/** Seconds; 0 when the page doesn't say. */
	duration: number;
	thumbnail: string | null;
	explicit: boolean;
	/** The track's own place in an editable playlist: what removing or moving it names (not the song's id). */
	setVideoId?: string;
};

export type ShelfItemKind = 'SONG' | 'VIDEO' | 'ALBUM' | 'PLAYLIST' | 'ARTIST';

export type PageShelfItem = {
	type: ShelfItemKind;
	id: string;
	videoId?: string;
	playlistId?: string;
	name: string;
	subtitle: string;
	thumbnail: string;
	links?: Link[];
};

export type PageShelf = { title: string; subtitle?: string; items: PageShelfItem[] };

type PageBase = { id: string; name: string; thumbnail: string; description: string; shelves: PageShelf[] };

export type ArtistPageData = PageBase & {
	type: 'ARTIST';
	banner: string;
	subscribers?: string;
	monthly?: string;
	topSongs: PageTrack[];
};

export type CollectionPageData = PageBase & {
	type: 'ALBUM' | 'PLAYLIST';
	kind: string;
	year?: string;
	artists: Link[];
	byline?: string;
	songsText?: string;
	durationText?: string;
	viewsText?: string;
	tracks: PageTrack[];
	/** One of the account's own playlists, which it can rename, reorder and delete. */
	editable?: boolean;
	privacy?: 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
	/** Whether the album or playlist is in the account's library, and the id that saving it goes by. */
	saved?: boolean;
	saveId?: string;
};

/** A past play in the account's history, in the group YouTube puts it in ("Today", "Yesterday", "This week"). */
export type HistorySection = { title: string; tracks: PageTrack[] };

/** One of the account's playlists, as offered when adding a song to one. */
export type PlaylistOption = { id: string; title: string; contains: boolean };

export type Rating = 'LIKE' | 'DISLIKE' | 'INDIFFERENT';

/** What the API's /page/song says about one song, video or episode. */
export type SongPageData = {
	type: 'SONG';
	videoId: string;
	/** "SONG" for the audio track, "VIDEO" for a music video or upload, "PODCAST" for an episode. */
	kind: 'SONG' | 'VIDEO' | 'PODCAST';
	name: string;
	artists: Link[];
	album: Link | null;
	year?: string;
	views?: string;
	likes?: string;
	/** Seconds; 0 when it isn't said. */
	duration: number;
	thumbnail: string | null;
	explicit: boolean;
	hasLyrics: boolean;
};

export type PageKind = 'artist' | 'album' | 'playlist' | 'song' | 'library';
export type PageRef = { kind: PageKind; id: string };
