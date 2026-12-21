import { ContentType } from '../types/content/ContentType';
import type { Song } from '../types/content/Song';
import type { Link, PageTrack } from '../types/pages';
import { subtitleArtist } from './subtitleArtist';

/** A page's track row as a playable song. Album tracks carry no art of their own, so the album's is used. */
export function trackToMedia(track: PageTrack, fallback?: { thumbnail?: string; album?: Link | null; artists?: Link[] }): Song {
	const artists = track.artists.length > 0 ? track.artists : (fallback?.artists ?? []);

	return {
		type: ContentType.Song,
		id: track.videoId,
		videoId: track.videoId,
		name: track.name,
		artist: { id: artists[0]?.id || null, name: artists.map((a) => a.name).join(', ') },
		artists: artists.filter((a) => a.id),
		album: track.album ?? fallback?.album ?? null,
		duration: track.duration,
		thumbnail: track.thumbnail ?? fallback?.thumbnail ?? null
	};
}

/** A Home / page shelf item that is a song or video, as something the player can queue. */
export function shelfItemToMedia(item: {
	id: string;
	videoId?: string;
	name: string;
	subtitle: string;
	thumbnail: string;
	links?: Link[];
}): Song {
	const artists = (item.links ?? []).filter((l) => l.id.startsWith('UC'));
	const album = (item.links ?? []).find((l) => l.id.startsWith('MPRE')) ?? null;
	const id = item.videoId ?? item.id;

	return {
		type: ContentType.Song,
		id,
		videoId: id,
		name: item.name,
		// Subtitles read "Artist • 2.5B plays • Album"; prefer the linked artists, else the first part.
		artist: {
			id: artists[0]?.id ?? null,
			name: artists.length > 0 ? artists.map((a) => a.name).join(', ') : subtitleArtist(item.subtitle)
		},
		artists,
		album,
		duration: 0,
		thumbnail: item.thumbnail
	};
}
