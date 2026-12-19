'use client';

import { useEffect } from 'react';

/**
 * React Scan (https://github.com/aidenybai/react-scan): outlines every component as it re-renders and shows a toolbar
 * with how often and how long, so what renders too much is easy to spot. Development only: the `import()` sits behind a
 * check the build resolves, so none of it is in the production bundle. Turn it off with NEXT_PUBLIC_REACT_SCAN=off in
 * `.env.local` (it adds some work of its own, which makes the app a little slower while it is on).
 */
export default function ReactScan() {
	useEffect(() => {
		// One branch around the whole thing, not an early return: the build drops a branch that can't run, import included.
		if (process.env.NODE_ENV === 'development') {
			// Read as written, so the build can replace it: a lookup by name would not be.
			// @ts-expect-error The dot access is what Next replaces; the typing only allows the lookup by name.
			if (process.env.NEXT_PUBLIC_REACT_SCAN !== 'off') void import('react-scan').then(({ scan }) => scan({ enabled: true }));
		}
	}, []);

	return null;
}
