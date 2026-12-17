import { atom } from 'jotai';
import type { AccountInfo } from '../util/ytmusic';

/**
 * The Google account signed in to the desktop app. `unknown` until the app has been asked, `lapsed` when Google ended
 * the session on its own.
 */
export type AccountState = {
	status: 'unknown' | 'out' | 'in' | 'lapsed';
	info: AccountInfo | null;
	/** Whether this computer can sign in: the desktop app needs its sign-in helper, which is Windows only. */
	canSignIn: boolean;
};

export const accountAtom = atom<AccountState>({ status: 'unknown', info: null, canSignIn: false });
