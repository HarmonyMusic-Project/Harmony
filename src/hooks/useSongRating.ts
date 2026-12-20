import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useState } from 'react';
import { accountAtom } from '../atoms/AccountAtom';
import type { Rating } from '../types/pages';
import { canActAsAccount, rateSong, songRating } from '../util/account';
import { isLocalId } from '../util/localFiles';
import { useAccountToast } from './useAccountToast';

/**
 * The account's like or dislike of a song, and what changes it. `available` is false where there is no account to rate as (a
 * browser, an older desktop app, nobody signed in), so the buttons are not offered there. A change shows at once and is put
 * back, with a message, if YouTube does not take it.
 */
export function useSongRating(videoId: string | undefined) {
	const account = useAtomValue(accountAtom);
	// A file from this device is nobody's to like on YouTube.
	const available = account.status === 'in' && canActAsAccount() && !isLocalId(videoId);
	const [rating, setRating] = useState<Rating>('INDIFFERENT');
	const tell = useAccountToast();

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
			if (await rateSong(videoId, next)) {
				tell(
					next === 'LIKE'
						? 'Added to Liked songs'
						: next === 'DISLIKE'
							? "Won't be suggested again"
							: 'Rating removed',
					'success'
				);
			} else {
				setRating(before);
				tell("YouTube didn't take that. Try again.", 'error');
			}
		},
		[videoId, rating, tell]
	);

	return {
		available,
		rating,
		toggleLike: () => change(rating === 'LIKE' ? 'INDIFFERENT' : 'LIKE'),
		toggleDislike: () => change(rating === 'DISLIKE' ? 'INDIFFERENT' : 'DISLIKE')
	};
}
