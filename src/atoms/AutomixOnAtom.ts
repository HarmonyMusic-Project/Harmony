import { atom } from 'jotai';
import { isHostAtom } from '../components/general/AppFlow';
import { automixAtom, automixSessionAtom } from './AutomixAtom';

/** Whether Automix is on for this player: the host's own choice, or, for a listener, the host's. */
export const automixOnAtom = atom((get) => (get(isHostAtom) ? get(automixAtom) : (get(automixSessionAtom) ?? true)));
