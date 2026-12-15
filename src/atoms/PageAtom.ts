import { atom } from 'jotai';
import type { PageRef } from '../types/pages';

/** The pages opened so far, newest last. Empty means the Home/search view. */
export const pageStackAtom = atom<PageRef[]>([]);

/** The page being shown, if any. */
export const currentPageAtom = atom((get) => get(pageStackAtom).at(-1) ?? null);
