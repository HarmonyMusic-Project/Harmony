import { ContentType } from '../types/content/ContentType';
import type { Song } from '../types/content/Song';
import type { ShelfItem } from './api';

type Details = { duration?: unknown; artist?: { artistId?: string | null; name?: string } | null; album?: { albumId?: string; name?: string } | null } | null;

/**
 * A song for the queue from what a shelf or search result says about it. The API names the artist and album ids
 * `artistId` / `albumId`; the app's songs use `id`. Links found in the subtitle ("Artist • 2.5B plays • Album") fill in
 * whatever `details` lacks.
 */
export function shelfSong(item: ShelfItem, details: Details = null): Song {
	const songId = item.videoId ?? item.id;
	const artistLink = item.links?.find((l) => l.id.startsWith('UC'));
	const albumLink = item.links?.find((l) => l.id.startsWith('MPRE'));
	return {
		type: ContentType.Song,
		id: songId,
		videoId: songId,
		name: item.name,
		artist: {
			id: details?.artist?.artistId ?? artistLink?.id ?? null,
			name: details?.artist?.name ?? artistLink?.name ?? item.subtitle.split(' • ')[0] ?? ''
		},
		album:
			details?.album?.name || albumLink
				? { id: details?.album?.albumId ?? albumLink?.id ?? '', name: details?.album?.name ?? albumLink?.name ?? '' }
				: null,
		duration: typeof details?.duration === 'number' ? details.duration : 0,
		thumbnail: item.thumbnail
	};
}
