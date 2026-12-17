import { useStore } from 'jotai';
import { useCallback, useMemo } from 'react';
import { currentMediaAtom } from '../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../atoms/CurrentPlaylistAtom';
import { defaultMediaControls, mediaControlsAtom } from '../atoms/MediaControlAtom';
import { isHostAtom, socket } from '../components/general/AppFlow';
import { ContentType } from '../types/content/ContentType';
import type { Media } from '../types/content/Media';
import { fillDuration } from '../util/fillDuration';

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
			const playable = shuffle ? ordered[0] : ordered[start];
			if (!playable) return;

			const queue: Record<string, Media> = {};
			for (const media of ordered) queue[media.id] = media;

			store.set(currentPlaylistAtom, queue);

			// The player only loads (and clears isLoading) when the song changes, so for the song that is
			// already current, just resume it.
			const controls = store.get(mediaControlsAtom) ?? defaultMediaControls;
			if (store.get(currentMediaAtom)?.id === playable.id) {
				store.set(mediaControlsAtom, { ...controls, isPlaying: true });
				if (!playable.duration) void fillDuration(store, playable.id);
				return;
			}

			store.set(mediaControlsAtom, { ...controls, isLoading: true, isPlaying: false });
			store.set(currentMediaAtom, playable);
			if (!playable.duration) void fillDuration(store, playable.id);
			// The host's queue is synced to the room by an effect whenever it changes.
		},
		[store, addMedia]
	);

	/** Plays one song now, keeping the queue and putting the song in it if it isn't. A guest can only queue it. */
	const playNow = useCallback(
		(media: Media) => {
			if (!store.get(isHostAtom)) {
				addMedia([media]);
				return;
			}
			addMedia([media]);
			const controls = store.get(mediaControlsAtom) ?? defaultMediaControls;
			if (store.get(currentMediaAtom)?.id === media.id) {
				store.set(mediaControlsAtom, { ...controls, isPlaying: true });
				return;
			}
			store.set(mediaControlsAtom, { ...controls, isLoading: true, isPlaying: false });
			store.set(currentMediaAtom, media);
			if (!media.duration) void fillDuration(store, media.id, media.type === ContentType.Video);
		},
		[store, addMedia]
	);

	/** Puts the queue in this order (ids not named keep their place at the end). The host's queue syncs to the room. */
	const setOrder = useCallback(
		(ids: string[]) => {
			const queue = store.get(currentPlaylistAtom);
			const next: Record<string, Media> = {};
			for (const id of ids) if (queue[id]) next[id] = queue[id] as Media;
			for (const [id, media] of Object.entries(queue)) if (!next[id]) next[id] = media;
			store.set(currentPlaylistAtom, next);
		},
		[store]
	);

	/** Makes a song the next one: right after the current one, adding it to the queue if it isn't there. */
	const playNext = useCallback(
		(media: Media) => {
			if (!store.get(isHostAtom)) {
				addMedia([media]);
				return;
			}
			const queue = store.get(currentPlaylistAtom);
			const currentId = store.get(currentMediaAtom)?.id;
			const ids = Object.keys(queue).filter((id) => id !== media.id);
			const at = currentId && currentId !== media.id ? ids.indexOf(currentId) + 1 : 0;
			ids.splice(at, 0, media.id);
			store.set(currentPlaylistAtom, { ...queue, [media.id]: queue[media.id] ?? media });
			setOrder(ids);
		},
		[store, addMedia, setOrder]
	);

	/** Moves a song up (-1) or down (+1) in the queue. */
	const moveMedia = useCallback(
		(id: string, by: -1 | 1) => {
			const ids = Object.keys(store.get(currentPlaylistAtom));
			const from = ids.indexOf(id);
			const to = from + by;
			if (from < 0 || to < 0 || to >= ids.length) return;
			ids.splice(to, 0, ...ids.splice(from, 1));
			setOrder(ids);
		},
		[store, setOrder]
	);

	const removeMedia = useCallback(
		(id: string) => {
			const { [id]: _removed, ...rest } = store.get(currentPlaylistAtom);
			store.set(currentPlaylistAtom, rest);
		},
		[store]
	);

	return useMemo(
		() => ({ addMedia, playMedia, playNow, playNext, moveMedia, removeMedia, setOrder }),
		[addMedia, playMedia, playNow, playNext, moveMedia, removeMedia, setOrder]
	);
}
