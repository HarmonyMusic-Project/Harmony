import type { createStore } from 'jotai';
import { currentMediaAtom } from '../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../atoms/CurrentPlaylistAtom';
import { api } from './api';
import { isLocalId } from './localFiles';

/**
 * Looks up how long a song is and writes it into the player and queue. Lists such as an artist's top songs
 * don't say, and waiting for the answer before starting playback made every click feel slow.
 */
export async function fillDuration(store: ReturnType<typeof createStore>, id: string, video = false) {
	// A local file's length is read from the file.
	if (isLocalId(id)) return;
	const details = await (video ? api.content.video(id) : api.content.song(id)).catch(() => null);
	const duration = details?.duration;
	if (typeof duration !== 'number' || duration <= 0) return;

	const current = store.get(currentMediaAtom);
	if (current?.id === id && !current.duration) store.set(currentMediaAtom, { ...current, duration });

	const queue = store.get(currentPlaylistAtom);
	const queued = queue[id];
	if (queued && !queued.duration) store.set(currentPlaylistAtom, { ...queue, [id]: { ...queued, duration } });
}
