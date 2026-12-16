import { atomWithStorage } from 'jotai/utils';

/** The sidebar tab last looked at (playlist, lyrics or related), kept when the sidebar closes and across visits. */
export const sidebarTabAtom = atomWithStorage('harmony-sidebar-tab', 0);
