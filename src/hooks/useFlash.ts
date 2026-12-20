import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A short-lived "on" state for feedback shown on the control itself: `flash()` turns it on, and it turns itself off after
 * `ms`. Used in place of a toast, e.g. a button that reads "Copied" or "Try again" for a moment.
 */
export function useFlash(ms = 2500) {
	const [on, setOn] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	useEffect(() => () => clearTimeout(timer.current), []);

	const flash = useCallback(() => {
		clearTimeout(timer.current);
		setOn(true);
		timer.current = setTimeout(() => setOn(false), ms);
	}, [ms]);

	return [on, flash] as const;
}
