import { atom } from 'jotai';

/** Whether the playing song's video is showing in the main area. Each listener chooses for themselves. */
export const videoModeAtom = atom(false);
