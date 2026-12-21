import { useEffect, useState } from 'react';

/** The value, and for `ms` after it is gone the last one there was: what is closing needs something to show on its way out. */
export function useLingering<T>(value: T | null, ms: number): T | null {
	const [kept, setKept] = useState(value);
	if (value !== null && value !== kept) setKept(value);

	useEffect(() => {
		if (value !== null || kept === null) return;
		const timer = setTimeout(() => setKept(null), ms);
		return () => clearTimeout(timer);
	}, [value, kept, ms]);

	return value ?? kept;
}
