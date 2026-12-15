import { atom } from 'jotai';

/** The image of the open artist / album / playlist page, which tints the app's background while it's open. */
export const pageImageAtom = atom<string | null>(null);
