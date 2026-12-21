import { useAtomValue } from 'jotai';
import { currentMediaAtom } from '../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../atoms/CurrentPlaylistAtom';
import { upNextAtom } from '../atoms/UpNextAtom';

/** Whether there is a song before this one, and one after it (past the end of the queue, Next carries on into the suggestions). */
export function useQueueEnds() {
	const media = useAtomValue(currentMediaAtom);
	const playlist = useAtomValue(currentPlaylistAtom);
	const upNext = useAtomValue(upNextAtom);
	const ids = Object.keys(playlist);
	const index = media ? ids.indexOf(media.id) : -1;
	return {
		hasPrevious: index > 0,
		hasNext: !!ids[index + 1] || upNext.some((song) => !playlist[song.id])
	};
}
