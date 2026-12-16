import { atom, useAtomValue, useStore } from 'jotai';
import { useMemo, useState } from 'react';
import { currentMediaAtom } from '../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../atoms/CurrentPlaylistAtom';
import { defaultMediaControls, mediaControlsAtom } from '../atoms/MediaControlAtom';
import { isHostAtom, socket } from '../components/general/AppFlow';
import { ContentType } from '../types/content/ContentType';
import type { Song } from '../types/content/Song';
import { type ShelfItem, api } from '../util/api';
import { fillDuration } from '../util/fillDuration';
import { useNav } from './useNav';

/**
 * What clicking a Home item does: songs play (or toggle if already playing), albums, playlists and
 * artists open their page. Shared by cards and song rows so both behave identically.
 *
 * Player state is read when the click happens, not subscribed to: there are dozens of these on screen,
 * and subscribing each to the player would re-render them all whenever playback changes. The only
 * subscription is one derived boolean ("is this the playing song"), which flips for two items at a time.
 */
export function useShelfAction(item: ShelfItem) {
	const store = useStore();
	const { openAlbum, openArtist, openPlaylist } = useNav();
	const [busy, setBusy] = useState(false);

	const isSong = item.type === 'SONG' || item.type === 'VIDEO';
	const songId = item.videoId ?? item.id;
	const isNowPlayingAtom = useMemo(() => atom((get) => isSong && get(currentMediaAtom)?.id === songId), [isSong, songId]);
	const isNowPlaying = useAtomValue(isNowPlayingAtom);

	const run = async () => {
		if (busy) return;
		setBusy(true);

		try {
			switch (item.type) {
				case 'SONG':
				case 'VIDEO': {
					const isHost = store.get(isHostAtom);

					if (store.get(currentMediaAtom)?.id === songId) {
						if (isHost) {
							const controls = store.get(mediaControlsAtom);
							store.set(mediaControlsAtom, { ...(controls ?? defaultMediaControls), isPlaying: !controls?.isPlaying });
						}
						return;
					}

					const artistLink = item.links?.find((l) => l.id.startsWith('UC'));
					const albumLink = item.links?.find((l) => l.id.startsWith('MPRE'));
					// The host starts playing at once and the duration follows. A guest only queues the song for everyone,
					// so it waits to send it complete.
					const details = isHost
						? null
						: await (item.type === 'VIDEO' ? api.content.video(songId) : api.content.song(songId)).catch(() => null);
					const song: Song = {
						type: ContentType.Song,
						id: songId,
						videoId: songId,
						name: item.name,
						// The API names these `artistId` / `albumId`; the app's songs use `id`. The links found in the
						// shelf's subtitle ("Artist • 2.5B plays • Album") fill in anything the API lacks.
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

					if (isHost) {
						store.set(mediaControlsAtom, {
							...(store.get(mediaControlsAtom) ?? defaultMediaControls),
							isLoading: true,
							isPlaying: false
						});
						store.set(currentMediaAtom, song);
					}
					store.set(currentPlaylistAtom, { ...store.get(currentPlaylistAtom), [song.id]: song });
					socket?.emit('addMediaToPlaylist', song);
					if (isHost) void fillDuration(store, songId, item.type === 'VIDEO');
					break;
				}
				case 'ALBUM':
					openAlbum(item.id);
					break;
				case 'PLAYLIST':
					openPlaylist(item.id);
					break;
				case 'ARTIST':
					openArtist(item.id);
					break;
			}
		} finally {
			setBusy(false);
		}
	};

	return { run, busy, isNowPlaying };
}
