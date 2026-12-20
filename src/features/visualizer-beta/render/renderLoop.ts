// The one requestAnimationFrame of the BETA. It draws; it never decides the time: the frame callback reads the player's
// clock. It stops when the tab is hidden or when disposed, and holds at most one pending frame request, which the
// ResourceTracker knows about. Frames are spaced to the profile's target fps (30 in Eco).

import type { ResourceTracker } from './resourceTracker';

export interface RenderLoopEnv {
	requestFrame(callback: (nowMs: number) => void): number;
	cancelFrame(id: number): void;
	isHidden(): boolean;
	/** Calls back when the tab is shown or hidden; returns the way to stop. */
	onVisibilityChange(callback: () => void): () => void;
}

export interface RenderLoop {
	start(): void;
	stop(): void;
	setTargetFps(fps: number): void;
	readonly running: boolean;
	readonly framesDrawn: number;
}

/** A frame is drawn when at least this much of the interval has gone by (the display's steps are not exact). */
const SLACK_MS = 2;

export function createRenderLoop(
	env: RenderLoopEnv,
	tracker: ResourceTracker,
	onFrame: (nowMs: number) => void,
	targetFps: number
): RenderLoop {
	let intervalMs = 1000 / Math.max(1, targetFps);
	let wanted = false;
	let pendingId: number | null = null;
	let pendingResource = 0;
	let lastDrawMs = Number.NEGATIVE_INFINITY;
	let frames = 0;
	let unwatch: (() => void) | null = null;
	let watchResource = 0;

	const cancelPending = () => {
		if (pendingId === null) return;
		tracker.release(pendingResource);
		pendingId = null;
	};

	const schedule = () => {
		if (!wanted || pendingId !== null || env.isHidden()) return;
		const id = env.requestFrame(tick);
		pendingId = id;
		pendingResource = tracker.add('raf', () => env.cancelFrame(id));
	};

	function tick(nowMs: number) {
		if (pendingId !== null) {
			tracker.release(pendingResource);
			// release() cancels; the frame already ran, so cancelling an old id is harmless.
			pendingId = null;
		}
		if (!wanted || env.isHidden()) return;
		if (nowMs - lastDrawMs >= intervalMs - SLACK_MS) {
			lastDrawMs = nowMs;
			frames++;
			try {
				onFrame(nowMs);
			} finally {
				schedule();
			}
			return;
		}
		schedule();
	}

	const onVisibility = () => {
		if (env.isHidden()) cancelPending();
		else {
			lastDrawMs = Number.NEGATIVE_INFINITY;
			schedule();
		}
	};

	return {
		start() {
			if (wanted) return;
			wanted = true;
			unwatch = env.onVisibilityChange(onVisibility);
			watchResource = tracker.add('listener', () => unwatch?.());
			schedule();
		},
		stop() {
			wanted = false;
			cancelPending();
			if (watchResource) tracker.release(watchResource);
			watchResource = 0;
			unwatch = null;
		},
		setTargetFps(fps) {
			intervalMs = 1000 / Math.max(1, fps);
		},
		get running() {
			return wanted;
		},
		get framesDrawn() {
			return frames;
		}
	};
}

export const browserLoopEnv = (): RenderLoopEnv => ({
	requestFrame: (cb) => window.requestAnimationFrame(cb),
	cancelFrame: (id) => window.cancelAnimationFrame(id),
	isHidden: () => document.hidden,
	onVisibilityChange: (cb) => {
		document.addEventListener('visibilitychange', cb);
		return () => document.removeEventListener('visibilitychange', cb);
	}
});
