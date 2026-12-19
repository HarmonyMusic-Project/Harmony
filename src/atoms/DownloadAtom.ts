import { atom } from 'jotai';
import type { Media } from '../types/content/Media';

/** The song whose download is being set up: the dialog for it is open while this is set. */
export const downloadAtom = atom<Media | null>(null);
