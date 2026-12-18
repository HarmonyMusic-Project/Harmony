import { atomWithStorage } from 'jotai/utils';

/** Whether songs are mixed into one another (see util/automix.ts). On unless the listener turns it off, and theirs alone. */
export const automixAtom = atomWithStorage<boolean>('harmony-automix', true, undefined, { getOnInit: false });
