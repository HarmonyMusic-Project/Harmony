import { atom } from 'jotai';
import type { Palette } from '../components/general/Backdrop';

/** The three colours of the background, taken from the cover (or the page's picture) behind it. */
export const paletteAtom = atom<Palette>({ a: '#FF0067', b: '#8877FF', c: '#FF0000' });
