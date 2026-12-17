import { atom } from 'jotai';
import type { Media } from '../types/content/Media';

/** The song whose context menu is open, and where on the screen it was asked for. */
export const songMenuAtom = atom<{ x: number; y: number; media: Media } | null>(null);
