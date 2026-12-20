import { useSetAtom } from 'jotai';
import { useCallback, useMemo } from 'react';
import { pageStackAtom } from '../atoms/PageAtom';
import { videoModeAtom } from '../atoms/VideoModeAtom';
import { visualizerModeAtom } from '../atoms/VisualizerModeAtom';
import type { PageKind } from '../types/pages';

/**
 * Opening and leaving artist / album / playlist pages, with Back returning to the previous one.
 * It only writes, never subscribes, so the hundreds of links and cards that use it don't re-render
 * when the open page changes.
 */
export function useNav() {
	const setStack = useSetAtom(pageStackAtom);
	const setVideoModeOnly = useSetAtom(videoModeAtom);
	const setVisualizerMode = useSetAtom(visualizerModeAtom);
	// Video and the visualizer both sit where the pages are, so going anywhere puts them away.
	const setVideoMode = useCallback(
		(on: boolean) => {
			setVideoModeOnly(on);
			setVisualizerMode(on);
		},
		[setVideoModeOnly, setVisualizerMode]
	);

	const open = useCallback(
		(kind: PageKind, id: string) => {
			if (!id) return;
			setVideoMode(false);
			setStack((prev) => {
				const top = prev.at(-1);
				// Re-opening the page you're already on shouldn't pile up history.
				return top?.kind === kind && top.id === id ? prev : [...prev, { kind, id }];
			});
		},
		[setStack, setVideoMode]
	);

	return useMemo(
		() => ({
			openArtist: (id: string) => open('artist', id),
			openAlbum: (id: string) => open('album', id),
			openPlaylist: (id: string) => open('playlist', id),
			openSong: (id: string) => open('song', id),
			openLibrary: () => open('library', 'main'),
			back: () => {
				setVideoMode(false);
				// When the previous history entry is one of ours, go back through the browser so the URL and
				// history stay in step; otherwise (e.g. the page was opened directly) just step the stack back.
				if (typeof window !== 'undefined' && (window.history.state?.stack?.length ?? 0) > 1) window.history.back();
				else setStack((prev) => prev.slice(0, -1));
			},
			/** Back to Home. */
			clear: () => {
				setVideoMode(false);
				setStack([]);
			}
		}),
		[open, setStack, setVideoMode]
	);
}
