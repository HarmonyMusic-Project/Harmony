import type { ContentType } from './ContentType';

export type Song = {
	type: ContentType.Song;
	id: string;
	videoId: string;
	name: string;
	artist: {
		id: string | null;
		name: string;
	};
	/** Every artist of the song that has a page, for the names to link one by one (`artist` has the first, and all of the names). */
	artists?: { id: string; name: string }[];
	album: {
		id: string;
		name: string;
	} | null;
	duration: number;
	thumbnail: string | null;
	/** A file from the host's device, shared in a session: where everyone in it plays the file from. */
	sharedUrl?: string;
	/** A local file that has a picture (a video file): video mode can show it. */
	video?: boolean;
};
