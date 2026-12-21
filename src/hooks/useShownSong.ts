import { type Atom, atom, useAtom, useAtomValue, useSetAtom } from 'jotai';
import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import type { MixTransition } from '../atoms/MixTransitionAtom';
import { currentMediaAtom } from '../atoms/CurrentMediaAtom';
import { currentSecondsAtom } from '../atoms/CurrentSecondsAtom';
import { mixFromSecondsAtom, mixSettledAtom, mixTransitionAtom } from '../atoms/MixTransitionAtom';
import { currentMixAtom, handoverAtom, shownSongAtom } from '../atoms/ShownSongAtom';
import { mixLive } from '../util/mixLive';

/** How long after a song changes it can still turn out to be the start of a mix (ms). */
const MIX_UNKNOWN_FOR = 100;
/** How much of the going song has gone when the two are equally loud (they cross at equal power). */
export const HANDED_OVER = 0.3;

/** Keeps `shownSongAtom`. Used once, for the whole app. */
export function useShownSongSync() {
	const current = useAtomValue(currentMediaAtom);
	const mix = useAtomValue(currentMixAtom);
	const settled = useAtomValue(mixSettledAtom);
	const [shown, setShown] = useAtom(shownSongAtom);
	const setHandover = useSetAtom(handoverAtom);
	// Kept after it is over: a mix that ends early still made the change.
	const lastMix = useRef<MixTransition | null>(null);
	if (mix) lastMix.current = mix;

	useEffect(() => {
		if (!current || !shown || shown.id === current.id) {
			if (shown !== current) setShown(current);
			return;
		}
		const change = () => {
			const by = lastMix.current;
			setHandover(
				by && by.from.id === shown.id && by.to.id === current.id ? { from: shown.id, to: current.id } : null
			);
			setShown(current);
		};
		if (mix && shown.id === mix.from.id && !settled) {
			// What is left over from the mix before this one says it has gone already: only a value seen rising counts.
			let begun = false;
			const timer = setInterval(() => {
				if (mixLive.gone < HANDED_OVER) begun = true;
				else if (begun) change();
			}, 80);
			return () => clearInterval(timer);
		}
		const timer = setTimeout(change, mix ? 0 : MIX_UNKNOWN_FOR);
		return () => clearTimeout(timer);
	}, [current, mix, settled, shown, setShown, setHandover]);
}

/** Where a song is, be it the current one or the one a mix is taking away. Once it is neither, it stays where it was. */
export function useSongSeconds(id: string | undefined): Atom<number> {
	return useMemo(() => {
		let last = 0;
		return atom((get) => {
			if (get(currentMediaAtom)?.id === id) last = get(currentSecondsAtom);
			else if (get(mixTransitionAtom)?.from.id === id) last = get(mixFromSecondsAtom);
			return last;
		});
	}, [id]);
}

/** The time the lyrics below it go by: their own song's, so those on their way out don't jump to where the next song is. */
export const LyricsClock = createContext<Atom<number>>(currentSecondsAtom);
export const useLyricsClock = () => useContext(LyricsClock);
