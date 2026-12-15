import { useStore } from 'jotai';
import { useCallback, useMemo } from 'react';
import { currentMediaAtom } from '../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../atoms/CurrentPlaylistAtom';
import { defaultMediaControls, mediaControlsAtom } from '../atoms/MediaControlAtom';
import { isHostAtom, socket } from '../components/general/AppFlow';
import type { Media } from '../types/content/Media';
import { api } from '../util/api';

const shuffled = <T>(list: T[]): T[] => {
	const copy = [...list];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
	}
	return copy;
};

/**
 * Queue-wide actions for lists of songs (albums, playlists, an artist's top songs). State is read when an
 * action runs, not subscribed to, so using this never re-renders a component as playback changes.
 */
export function useQueueActions() {
	const store = useStore();

	/** Appends songs to the shared queue, skipping ones already in it. */
	const addMedia = useCallback(
		(list: Media[]) => {
			const next = { ...store.get(currentPlaylistAtom) };
			let added = 0;
			for (const media of list) {
				if (next[media.id]) continue;
				next[media.id] = media;
				socket?.emit('addMediaToPlaylist', media);
				added++;
			}
			if (added > 0) store.set(currentPlaylistAtom, next);
			return added;
		},
		[store]
	);

	/**
	 * Plays a list from `start`. The host replaces the queue with it (the next songs are then the
	 * rest of the list); guests can't control playback, so for them it only adds to the shared queue.
	 */
	const playMedia = useCallback(
		async (list: Media[], { start = 0, shuffle = false }: { start?: number; shuffle?: boolean } = {}) => {
			if (list.length === 0) return;

			if (!store.get(isHostAtom)) {
				addMedia(list);
				return;
			}

			const ordered = shuffle ? shuffled(list) : list;
			const first = shuffle ? ordered[0] : ordered[start];
			if (!first) return;

			// Tracks on album pages don't always say how long they are; the player needs it.
			let playable = first;
			if (!playable.duration) {
				const details = await api.content.song(playable.id).catch(() => null);
				if (details && typeof details.duration === 'number') playable = { ...playable, duration: details.duration };
			}

			const queue: Record<string, Media> = {};
			for (const media of ordered) queue[media.id] = media.id === playable.id ? playable : media;

			store.set(currentPlaylistAtom, queue);

			// The player only loads (and clears isLoading) when the song changes, so for the song that is
			// already current, just resume it.
			const controls = store.get(mediaControlsAtom) ?? defaultMediaControls;
			if (store.get(currentMediaAtom)?.id === playable.id) {
				store.set(mediaControlsAtom, { ...controls, isPlaying: true });
				return;
			}

			store.set(mediaControlsAtom, { ...controls, isLoading: true, isPlaying: false });
			store.set(currentMediaAtom, playable);
			// The host's queue is synced to the room by an effect whenever it changes.
		},
		[store, addMedia]
	);

	return useMemo(() => ({ addMedia, playMedia }), [addMedia, playMedia]);
}
