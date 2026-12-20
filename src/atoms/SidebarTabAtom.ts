import { atomWithStorage } from 'jotai/utils';

/** The sidebar tab last looked at (playlist, lyrics or related), kept when the sidebar closes and across visits. */
export const sidebarTabAtom = atomWithStorage('harmony-sidebar-tab', 0);
/** Where the Lyrics tab sits among the sidebar's tabs. */
export const LYRICS_TAB = 1;
