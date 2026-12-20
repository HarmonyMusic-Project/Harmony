import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useState } from 'react';
import { accountAtom } from '../atoms/AccountAtom';
import type { Rating } from '../types/pages';
import { canActAsAccount, rateSong, songRating } from '../util/account';
import { isLocalId } from '../util/localFiles';
import { useFlash } from './useFlash';

/**
 * The account's like or dislike of a song, and what changes it. `available` is false where there is no account to rate as (a
 * browser, an older desktop app, nobody signed in), so the buttons are not offered there. A change shows at once and is put
 * back, with `failed` set for a moment, if YouTube does not take it.
 */
export function useSongRating(videoId: string | undefined) {
	const account = useAtomValue(accountAtom);
	// A file from this device is nobody's to like on YouTube.
	const available = account.status === 'in' && canActAsAccount() && !isLocalId(videoId);
	const [rating, setRating] = useState<Rating>('INDIFFERENT');
	const [failed, flashFailed] = useFlash();

	useEffect(() => {
		setRating('INDIFFERENT');
		if (!videoId || !available) return;
		let cancelled = false;
		void songRating(videoId).then((found) => {
			if (!cancelled && found) setRating(found);
		});
		return () => {
			cancelled = true;
		};
	}, [videoId, available]);

	const change = useCallback(
		async (next: Rating) => {
			if (!videoId) return;
			const before = rating;
			setRating(next);
			if (!(await rateSong(videoId, next))) {
				setRating(before);
				flashFailed();
			}
		},
		[videoId, rating, flashFailed]
	);

	return {
		available,
		rating,
		/** True for a moment after YouTube did not take a change, so the buttons can say so. */
		failed,
		toggleLike: () => change(rating === 'LIKE' ? 'INDIFFERENT' : 'LIKE'),
		toggleDislike: () => change(rating === 'DISLIKE' ? 'INDIFFERENT' : 'DISLIKE')
	};
}
