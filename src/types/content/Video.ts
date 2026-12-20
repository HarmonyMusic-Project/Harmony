import type { ContentType } from './ContentType';

export type Video = {
	type: ContentType.Video;
	id: string;
	name: string;
	artist: {
		id: string | null;
		name: string;
	};
	/** Every artist of the song that has a page, for the names to link one by one (`artist` has the first, and all of the names). */
	artists?: { id: string; name: string }[];
	album: null;
	duration: number;
	thumbnail: string | null;
};
