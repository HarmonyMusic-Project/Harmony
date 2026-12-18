import { atom } from 'jotai';
import type { Media } from '../types/content/Media';

/** Where a song sits in one of the account's own playlists, for the menu to be able to take it out. */
export type PlaylistEntry = { playlistId: string; setVideoId: string; onRemove: () => void };

/** The song whose context menu is open, and where on the screen it was asked for. */
export const songMenuAtom = atom<{ x: number; y: number; media: Media; entry?: PlaylistEntry } | null>(null);
