import type { Media } from '../types/content/Media';
import type { ArtistPageData, CollectionPageData } from '../types/pages';
import type { MenuEntity } from '../atoms/EntityMenuAtom';
import { api } from './api';
import { trackToMedia } from './trackToMedia';

/** The songs an album or playlist holds, or an artist's top songs, ready to queue. Empty when they can't be loaded. */
export async function entityTracks(entity: MenuEntity): Promise<Media[]> {
	try {
		if (entity.type === 'ARTIST') {
			const data = (await api.content.page.artist(entity.id)) as ArtistPageData | null;
			const fallback = { artists: [{ id: entity.id, name: data?.name ?? entity.name }] };
			return (data?.topSongs ?? []).map((track) => trackToMedia(track, fallback));
		}
		const data = (await (entity.type === 'ALBUM'
			? api.content.page.album(entity.id)
			: api.content.page.playlist(entity.id))) as CollectionPageData | null;
		const fallback =
			entity.type === 'ALBUM' && data
				? { thumbnail: data.thumbnail, album: { id: data.id, name: data.name }, artists: data.artists }
				: undefined;
		return (data?.tracks ?? []).map((track) => trackToMedia(track, fallback));
	} catch {
		return [];
	}
}

/** Where YouTube Music keeps this album, playlist or artist. */
export function entityUrl(entity: MenuEntity): string {
	if (entity.type === 'ARTIST') return `https://music.youtube.com/channel/${entity.id}`;
	if (entity.type === 'PLAYLIST') return `https://music.youtube.com/playlist?list=${entity.id.replace(/^VL/, '')}`;
	return `https://music.youtube.com/browse/${entity.id}`;
}
