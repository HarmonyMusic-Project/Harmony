import { useAtom } from 'jotai';
import { useCallback, useEffect } from 'react';
import { accountAtom } from '../atoms/AccountAtom';
import { SESSION_LAPSED, accountBridge, accountInfo, isAccountSignedIn, setAccountSignedIn } from '../util/account';
import type { SessionCookie } from '../util/cookieParser';

/**
 * Keeps what the page knows about the desktop app's Google account in step with it: who is signed in at the start, and
 * after a sign-in or out. Does nothing in a browser, which has no account. Call once, near the top of the app.
 */
export function useAccountSync() {
	const [account, setAccount] = useAtom(accountAtom);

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
		// The app still holds the cookies of a session that Google has ended: that is not being signed in.
		setAccount({ status: isAccountSignedIn() ? 'in' : 'lapsed', info, canSignIn });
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
				return { ...previous, status: 'lapsed', info: null };
			});
		};
		window.addEventListener(SESSION_LAPSED, onLapsed);
		return () => window.removeEventListener(SESSION_LAPSED, onLapsed);
	}, [setAccount]);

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
		const accepted = isAccountSignedIn();
		setAccount((previous) => ({ ...previous, status: accepted ? 'in' : 'lapsed', info }));
		return accepted;
	}, [setAccount]);

	/** Signs in with pasted cookies, once the app has checked them with YouTube Music. Says why when it did not work. */
	const signInWithCookies = useCallback(
		async (cookies: SessionCookie[]): Promise<{ ok: true } | { ok: false; reason: 'invalid' | 'failed' }> => {
			const bridge = accountBridge();
			if (!bridge?.signInWithCookies) return { ok: false, reason: 'failed' };
			const answer = await bridge.signInWithCookies(cookies).catch(() => null);
			// A refusal keeps the old session, so `signedIn` alone can't be trusted: a reason means it was not taken.
			if (!answer?.signedIn || answer.reason) return { ok: false, reason: answer?.reason === 'invalid' ? 'invalid' : 'failed' };
			setAccountSignedIn(true);
			const info = await accountInfo();
			setAccount((previous) => ({ ...previous, status: 'in', info }));
			return { ok: true };
		},
		[setAccount]
	);

	const signOut = useCallback(async () => {
		await accountBridge()?.signOut();
		setAccountSignedIn(false);
		setAccount((previous) => ({ ...previous, status: 'out', info: null }));
	}, [setAccount]);

	return { signIn, signInWithCookies, signOut };
}
