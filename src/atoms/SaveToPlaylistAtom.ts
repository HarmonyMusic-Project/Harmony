import { atom } from 'jotai';
import type { Media } from '../types/content/Media';

/** The songs being saved to one of the account's playlists: the dialog for it is open while this is set. */
export const saveToPlaylistAtom = atom<Media[] | null>(null);
