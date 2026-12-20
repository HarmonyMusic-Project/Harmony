import { atom } from 'jotai';
import { currentMediaAtom } from './CurrentMediaAtom';
import { videoModeAtom } from './VideoModeAtom';
import { visualizerModeAtom } from './VisualizerModeAtom';

/**
 * Puts away the video and the visualizer, which sit where the pages are, when the listener goes somewhere. With nothing
 * playing neither is showing, so the saved choice is left as it is for the next song.
 */
export const closeViewsAtom = atom(null, (get, set) => {
	if (!get(currentMediaAtom)) return;
	set(videoModeAtom, false);
	set(visualizerModeAtom, false);
});
