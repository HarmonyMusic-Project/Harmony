/** Where the flag is kept in the browser. The same key as the atom in `atoms/VisualizerModeAtom.ts`. */
export const BETA_FLAG_KEY = 'harmony.visualizer.beta';

/**
 * The BETA is off unless it is turned on: by the build (`NEXT_PUBLIC_VISUALIZER_BETA=1`) or, for one browser, by
 * `localStorage.setItem('harmony.visualizer.beta', 'true')`. A stored `false` wins over the build, so it can be turned off.
 */
export function resolveBetaFlag(stored: string | null, buildDefault: string | undefined): boolean {
	if (stored !== null) {
		try {
			return JSON.parse(stored) === true;
		} catch {
			return false;
		}
	}
	return buildDefault === '1' || buildDefault === 'true';
}

/** The flag's starting value for the atom. Safe on the server (it is off there). */
export function readBetaFlag(): boolean {
	if (typeof window === 'undefined') return false;
	let stored: string | null = null;
	try {
		stored = window.localStorage.getItem(BETA_FLAG_KEY);
	} catch {
		// Storage can be blocked; that is the same as unset.
	}
	return resolveBetaFlag(stored, process.env['NEXT_PUBLIC_VISUALIZER_BETA']);
}
