'use client';

import { Button } from '@chakra-ui/react';
import { useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import { MdNotificationsActive, MdPersonAdd } from 'react-icons/md';
import { accountAtom } from '../../atoms/AccountAtom';
import { useAccountToast } from '../../hooks/useAccountToast';
import { artistSubscription, canActAsAccount, setSubscription } from '../../util/account';

/**
 * Subscribe to an artist, or take the subscription off, as the account. It asks the account whether it is subscribed when it
 * appears, and is not shown at all where there is no account to subscribe as.
 */
export default function SubscribeButton({ artistId }: Readonly<{ artistId: string }>) {
	const account = useAtomValue(accountAtom);
	const available = account.status === 'in' && canActAsAccount();
	const [state, setState] = useState<{ subscribed: boolean; channelId: string } | null>(null);
	const [working, setWorking] = useState(false);
	const tell = useAccountToast();

	useEffect(() => {
		setState(null);
		if (!available) return;
		let cancelled = false;
		void artistSubscription(artistId).then((found) => {
			if (!cancelled) setState(found);
		});
		return () => {
			cancelled = true;
		};
	}, [artistId, available]);

	// Nothing to offer until the account has said whether it subscribes (a page with no subscribe button, such as one for an
	// artist the account can't subscribe to, never does).
	if (!available || !state) return null;

	const toggle = async () => {
		if (working) return;
		const next = !state.subscribed;
		setState({ ...state, subscribed: next });
		setWorking(true);
		const ok = await setSubscription(state.channelId, next);
		setWorking(false);
		if (ok) tell(next ? 'Subscribed' : 'Unsubscribed', 'success');
		else {
			setState({ ...state, subscribed: !next });
			tell("YouTube didn't take that. Try again.", 'error');
		}
	};

	return (
		<Button
			variant={state.subscribed ? 'outline' : 'solid'}
			borderRadius='full'
			leftIcon={state.subscribed ? <MdNotificationsActive fontSize='20px' /> : <MdPersonAdd fontSize='20px' />}
			aria-pressed={state.subscribed}
			isLoading={working}
			onClick={() => void toggle()}
		>
			{state.subscribed ? 'Subscribed' : 'Subscribe'}
		</Button>
	);
}
