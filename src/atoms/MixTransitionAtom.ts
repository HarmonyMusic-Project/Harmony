import { atom } from 'jotai';
import type { Media } from '../types/content/Media';

/** Set while one song is being mixed into the next, for the player bar to show both. `to` is the current song. */
export type MixTransition = {
	from: Media;
	to: Media;
	/** How long the overlap lasts. */
	seconds: number;
	/** The tempo the two share, when they are beatmatched. */
	bpm?: number;
};

export const mixTransitionAtom = atom<MixTransition | null>(null);

/** Where the song going is, while the player bar shows it. The current song's own time stays in the usual atom. */
export const mixFromSecondsAtom = atom(0);
