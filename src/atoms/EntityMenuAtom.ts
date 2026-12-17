import { atom } from 'jotai';

/** An album, playlist or artist whose context menu is open, and where on the screen it was asked for. */
export type MenuEntity = { type: 'ALBUM' | 'PLAYLIST' | 'ARTIST'; id: string; name: string };
export const entityMenuAtom = atom<({ x: number; y: number } & MenuEntity) | null>(null);
