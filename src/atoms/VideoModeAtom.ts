import { atomWithStorage } from 'jotai/utils';

/** Whether the playing song's video is showing in the main area. Each listener chooses for themselves, kept between visits. */
export const videoModeAtom = atomWithStorage<boolean>('harmony.video-mode', false);
