import { atom } from 'jotai';

/** The listening session this player is in, or null when listening on its own. */
export const sessionAtom = atom<string | null>(null);
