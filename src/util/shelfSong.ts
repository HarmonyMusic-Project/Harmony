import { ContentType } from '../types/content/ContentType';
import type { Song } from '../types/content/Song';
import type { ShelfItem } from './api';
import { subtitleArtist } from './subtitleArtist';

type Details = { duration?: unknown; artist?: { artistId?: string | null; name?: string } | null; album?: { albumId?: string; name?: string } | null } | null;

/**
 * A song for the queue from what a shelf or search result says about it. The API names the artist and album ids
 * `artistId` / `albumId`; the app's songs use `id`. Links found in the subtitle ("Artist • 2.5B plays • Album") fill in
 * whatever `details` lacks.
 */
export function shelfSong(item: ShelfItem, details: Details = null): Song {
	const songId = item.videoId ?? item.id;
	const artistLinks = (item.links ?? []).filter((l) => l.id.startsWith('UC'));
	const artistLink = artistLinks[0];
	const albumLink = item.links?.find((l) => l.id.startsWith('MPRE'));
	return {
		type: ContentType.Song,
		id: songId,
		videoId: songId,
		name: item.name,
		artist: {
			id: details?.artist?.artistId ?? artistLink?.id ?? null,
			// All of the artists the item names, where there are several: the details only give the first.
			name:
				artistLinks.length > 1
					? artistLinks.map((l) => l.name).join(', ')
					: (details?.artist?.name ?? artistLink?.name ?? subtitleArtist(item.subtitle))
		},
		artists: artistLinks,
		album:
			details?.album?.name || albumLink
				? { id: details?.album?.albumId ?? albumLink?.id ?? '', name: details?.album?.name ?? albumLink?.name ?? '' }
				: null,
		duration: typeof details?.duration === 'number' ? details.duration : 0,
		thumbnail: item.thumbnail
	};
}
