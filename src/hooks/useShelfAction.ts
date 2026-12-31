import { atom, useAtomValue, useStore } from 'jotai';
import { useMemo, useState } from 'react';
import { currentMediaAtom } from '../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../atoms/CurrentPlaylistAtom';
import { defaultMediaControls, mediaControlsAtom } from '../atoms/MediaControlAtom';
import { canControlAtom, isHostAtom, sendControl, socket } from '../components/general/AppFlow';
import { type ShelfItem, api } from '../util/api';
import { fillDuration } from '../util/fillDuration';
import { shelfSong } from '../util/shelfSong';
import { useNav } from './useNav';
import { useQueueActions } from './useQueueActions';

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
	const actions = useQueueActions();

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
						const controls = store.get(mediaControlsAtom);
						if (isHost) {
							store.set(mediaControlsAtom, { ...(controls ?? defaultMediaControls), isPlaying: !controls?.isPlaying });
						} else if (store.get(canControlAtom)) {
							sendControl({ type: controls?.isPlaying ? 'pause' : 'play' });
						}
						return;
					}

					// The host starts playing at once and the duration follows. A guest only queues the song for everyone,
					// so it waits to send it complete.
					const details = isHost
						? null
						: await (item.type === 'VIDEO' ? api.content.video(songId) : api.content.song(songId)).catch(() => null);
					const song = shelfSong(item, details);

					// A guest given control plays it on the host's player; one who can add songs queues it.
					if (!isHost) {
						if (store.get(canControlAtom)) actions.playNow(song);
						else actions.addMedia([song]);
						break;
					}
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
