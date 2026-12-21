import { type ComponentType, useEffect, useState } from 'react';

const whenIdle = (run: () => void) => {
	if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 2000 });
	else window.setTimeout(run, 300);
};

/**
 * A component whose code is fetched after the app has started rather than with it. Unlike React's `lazy`, once the code is
 * there it draws in the same render that asks for it, so nothing blinks. Until then it draws nothing.
 */
export function loadLater<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
	let Loaded: ComponentType<P> | null = null;
	let loading: Promise<void> | null = null;

	const fetchNow = () => {
		loading ??= load().then(
			(module) => {
				Loaded = module.default;
			},
			() => {
				// Tried again the next time it is wanted.
				loading = null;
			}
		);
		return loading;
	};

	function Later(props: P) {
		const [, redraw] = useState(0);
		const missing = !Loaded;
		useEffect(() => {
			if (!missing) return;
			let live = true;
			void fetchNow().then(() => live && redraw((n) => n + 1));
			return () => {
				live = false;
			};
		}, [missing]);
		return Loaded ? <Loaded {...props} /> : null;
	}

	/** Fetches the code once the browser has nothing better to do, so it is there before it is needed. */
	const preload = () => whenIdle(() => void fetchNow());
	return [Later, preload] as const;
}
