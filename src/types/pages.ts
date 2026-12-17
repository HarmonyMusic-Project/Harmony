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
};

export type PageKind = 'artist' | 'album' | 'playlist' | 'library';
export type PageRef = { kind: PageKind; id: string };
