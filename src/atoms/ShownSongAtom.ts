import { atom } from 'jotai';
import type { Media } from '../types/content/Media';
import { currentMediaAtom } from './CurrentMediaAtom';
import { mixSettledAtom, mixTintAtom, mixTransitionAtom } from './MixTransitionAtom';

/**
 * The song the full screen player and the lyrics show. The current song changes the moment a mix starts, with the one
 * going still the one that is heard: this stays with that one until the coming song is the louder of the two (see
 * hooks/useShownSong.ts, which keeps it).
 */
export const shownSongAtom = atom<Media | null>(null);

/** The last change of the song shown, when it was a mix that made it: for what is drawn to tell it from a plain change. */
export const handoverAtom = atom<{ from: string; to: string } | null>(null);

/** The mix being heard, while the current song is the one it goes to. */
export const currentMixAtom = atom((get) => {
	const mix = get(mixTransitionAtom);
	return mix && mix.to.id === get(currentMediaAtom)?.id ? mix : null;
});

/** The song the background takes its colours from: through a mix, the one going until the player bar sets the pace of the glide. */
export const tintSongAtom = atom((get) => {
	const mix = get(currentMixAtom);
	return mix && get(mixTintAtom) === null && !get(mixSettledAtom) ? mix.from : get(currentMediaAtom);
});
