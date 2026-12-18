import { atom } from 'jotai';
import { atomWithStorage } from 'jotai/utils';

/**
 * The host's choice of whether songs are mixed into one another (see util/automix.ts): on unless the host turns it off.
 * It is the host's alone: a listener of a session follows it (see automixSessionAtom), and plays on their own as the host.
 */
export const automixAtom = atomWithStorage<boolean>('harmony-automix', true, undefined, { getOnInit: false });

/** What the host of the session this one is in has chosen, as it last said (null until it has). */
export const automixSessionAtom = atom<boolean | null>(null);
