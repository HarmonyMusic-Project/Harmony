'use client';

import { useStore } from 'jotai';
import { useEffect } from 'react';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { listeningAtom } from '../../atoms/ListeningAtom';
import type { Media } from '../../types/content/Media';
import { SKIPPED_UNDER, heardAfter, recordListen } from '../../util/listening';
import { isLocalId } from '../../util/localFiles';
import { isHostAtom } from './AppFlow';

/** Notes what is played and skipped (see util/listening.ts). Draws nothing. */
export default function ListeningTracker() {
	const store = useStore();

	useEffect(() => {
		let media: Media | null = null;
		let listened = 0;
		let last = 0;
		let counted = false;

		const count = (delta: number) => {
			// A guest in a session hears what the host picks, which says nothing about their own taste.
			if (!media || isLocalId(media.id) || !store.get(isHostAtom)) return;
			const song = { id: media.id, name: media.name, artistId: media.artist.id, artistName: media.artist.name };
			store.set(listeningAtom, (list) => recordListen(list, song, delta, Date.now()));
		};

		const onSong = () => {
			const next = store.get(currentMediaAtom);
			if (next?.id === media?.id) return;
			// Under a second was never really heard: a song passed over while looking for another.
			if (!counted && listened >= 1 && listened < SKIPPED_UNDER) count(-1);
			media = next;
			listened = 0;
			last = 0;
			counted = false;
		};

		const onSeconds = () => {
			const seconds = store.get(currentSecondsAtom);
			// Only time that plays through: a jump is a seek.
			if (seconds > last && seconds - last < 2) listened += seconds - last;
			last = seconds;
			if (!counted && media && listened >= heardAfter(media.duration)) {
				counted = true;
				count(1);
			}
		};

		onSong();
		const stopSong = store.sub(currentMediaAtom, onSong);
		const stopSeconds = store.sub(currentSecondsAtom, onSeconds);
		return () => {
			stopSong();
			stopSeconds();
		};
	}, [store]);

	return null;
}
