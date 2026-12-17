import { useToast } from '@chakra-ui/react';
import { useAtom } from 'jotai';
import { useCallback, useEffect } from 'react';
import { accountAtom } from '../atoms/AccountAtom';
import { SESSION_LAPSED, accountBridge, accountInfo, setAccountSignedIn } from '../util/account';

/**
 * Keeps what the page knows about the desktop app's Google account in step with it: who is signed in at the start, and
 * after a sign-in or out. Does nothing in a browser, which has no account. Call once, near the top of the app.
 */
export function useAccountSync() {
	const [account, setAccount] = useAtom(accountAtom);
	const toast = useToast();

	const load = useCallback(async () => {
		const bridge = accountBridge();
		if (!bridge) return;

		const { signedIn, canSignIn = false } = await bridge.status().catch(() => ({ signedIn: false, canSignIn: false }));
		if (!signedIn) {
			setAccountSignedIn(false);
			setAccount({ status: 'out', info: null, canSignIn });
			return;
		}
		// Signed in at once, so the feed is already the account's by the time it is asked for.
		setAccountSignedIn(true);
		const info = await accountInfo();
		setAccount({ status: 'in', info, canSignIn });
	}, [setAccount]);

	useEffect(() => {
		void load();
	}, [load]);

	// Google can end the session on its own: a feed that comes back as a visitor's says so.
	useEffect(() => {
		const onLapsed = () => {
			setAccountSignedIn(false);
			setAccount((previous) => {
				if (previous.status !== 'in') return previous;
				toast({ status: 'warning', variant: 'subtle', position: 'top', title: 'Your Google session ended. Sign in again.' });
				return { ...previous, status: 'lapsed', info: null };
			});
		};
		window.addEventListener(SESSION_LAPSED, onLapsed);
		return () => window.removeEventListener(SESSION_LAPSED, onLapsed);
	}, [setAccount, toast]);

	return { account, reload: load };
}

/** What the account menu does. Each leaves the page knowing the result. */
export function useAccountActions() {
	const setAccount = useAtom(accountAtom)[1];

	const signIn = useCallback(async () => {
		const bridge = accountBridge();
		if (!bridge) return false;
		const { signedIn } = await bridge.signIn();
		if (!signedIn) return false;
		setAccountSignedIn(true);
		const info = await accountInfo();
		setAccount((previous) => ({ ...previous, status: 'in', info }));
		return true;
	}, [setAccount]);

	const signOut = useCallback(async () => {
		await accountBridge()?.signOut();
		setAccountSignedIn(false);
		setAccount((previous) => ({ ...previous, status: 'out', info: null }));
	}, [setAccount]);

	return { signIn, signOut };
}
