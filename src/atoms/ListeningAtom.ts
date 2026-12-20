import { atomWithStorage } from 'jotai/utils';
import type { Heard } from '../util/listening';

// Read as soon as it is first used, so a song counted before the Home page has shown doesn't replace what was saved.
export const listeningAtom = atomWithStorage<Heard[]>('harmony-listening', [], undefined, { getOnInit: true });

// The moods picked on the Home page, counted the same way (a mood's title stands for its id).
export const moodsAtom = atomWithStorage<Heard[]>('harmony-moods', [], undefined, { getOnInit: true });
