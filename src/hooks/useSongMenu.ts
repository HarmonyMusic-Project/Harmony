import { useSetAtom } from 'jotai';
import { useCallback } from 'react';
import { type PlaylistEntry, songMenuAtom } from '../atoms/SongMenuAtom';
import type { Media } from '../types/content/Media';

/** Opens the song context menu (right click, long press, or the menu key). It only writes, so rows don't re-render. */
export function useSongMenu() {
	const set = useSetAtom(songMenuAtom);
	return useCallback(
		(event: React.MouseEvent, media: Media | null | undefined, entry?: PlaylistEntry) => {
			if (!media) return;
			event.preventDefault();
			event.stopPropagation();
			set({ x: event.clientX, y: event.clientY, media, ...(entry ? { entry } : {}) });
		},
		[set]
	);
}
