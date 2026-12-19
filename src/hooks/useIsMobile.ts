import { useSyncExternalStore } from 'react';

// Below Chakra's `md` breakpoint (48em). One listener for the whole app: `useBreakpointValue` sets up its own in every
// component that calls it, which is every row of a list.
const QUERY = '(min-width: 48em)';

let query: MediaQueryList | undefined;
const listeners = new Set<() => void>();

const getQuery = () => {
	if (!query) {
		query = window.matchMedia(QUERY);
		query.addEventListener('change', () => {
			for (const notify of listeners) notify();
		});
	}
	return query;
};

const subscribe = (listener: () => void) => {
	getQuery();
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

// A touch-sized window, as `useBreakpointValue({ base: true, md: false })` says.
const read = () => !getQuery().matches;

/** Whether the window is narrower than a tablet. */
export function useIsMobile() {
	return useSyncExternalStore(subscribe, read, () => true);
}
