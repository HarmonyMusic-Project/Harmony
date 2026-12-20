'use client';

import { Button } from '@chakra-ui/react';
import { useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import { MdNotificationsActive, MdPersonAdd } from 'react-icons/md';
import { accountAtom } from '../../atoms/AccountAtom';
import { useFlash } from '../../hooks/useFlash';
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
	const [failed, flashFailed] = useFlash();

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
		if (!ok) {
			setState({ ...state, subscribed: !next });
			flashFailed();
		}
	};

	return (
		<Button
			variant={state.subscribed ? 'outline' : 'solid'}
			borderRadius='full'
			colorScheme={failed ? 'red' : undefined}
			leftIcon={state.subscribed ? <MdNotificationsActive fontSize='20px' /> : <MdPersonAdd fontSize='20px' />}
			aria-pressed={state.subscribed}
			isLoading={working}
			onClick={() => void toggle()}
		>
			{failed ? "Couldn't update. Try again" : state.subscribed ? 'Subscribed' : 'Subscribe'}
		</Button>
	);
}
