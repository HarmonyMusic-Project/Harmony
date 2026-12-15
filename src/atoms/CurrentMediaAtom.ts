import { atom } from 'jotai';
import type { Media } from '../types/content/Media';

export const currentMediaAtom = atom<Media | null>(null);

/** Just the playing song's id: a component reading this re-renders only when the song itself changes. */
export const currentMediaIdAtom = atom((get) => get(currentMediaAtom)?.id ?? null);
