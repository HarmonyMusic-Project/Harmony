import { atom } from 'jotai';

/** The thumbnail of the video on screen, which the background takes its colours from. Null when none is showing. */
export const videoThumbnailAtom = atom<string | null>(null);
