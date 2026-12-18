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

/**
 * True once the player bar has finished showing the mix (the going cover has dissolved and the coming one is built), which
 * is before the audio mix is over when the songs overlap for long: from then on the bar shows the coming song, the slider
 * included.
 */
export const mixSettledAtom = atom(false);

/**
 * How long the player bar's transition takes (ms) while one is showing, null otherwise. The app's background glides to the
 * coming song's colours over this long, starting with the transition, so the two finish together.
 */
export const mixTintAtom = atom<number | null>(null);
