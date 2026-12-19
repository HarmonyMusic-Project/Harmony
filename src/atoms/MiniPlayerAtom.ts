import { atom } from 'jotai';

/**
 * The miniplayer, or null while it is closed: the browser's floating window (Picture in Picture for pages), or 'native'
 * for the desktop app's own small window, which the app owns.
 */
export const miniPlayerAtom = atom<Window | 'native' | null>(null);
