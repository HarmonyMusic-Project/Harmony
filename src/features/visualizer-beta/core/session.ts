import { clampDpr } from './profiles';
import type { QualityProfile } from './types';

/** The parts of a canvas the session uses (so it can be tested without a browser). */
export interface SessionCanvas {
	width: number;
	height: number;
	readonly clientWidth: number;
	readonly clientHeight: number;
}

export interface SessionEnv {
	devicePixelRatio(): number;
	createObserver(onResize: () => void): { observe(target: SessionCanvas): void; disconnect(): void };
}

/**
 * Keeps the canvas's pixel size in step with its box, at a ratio capped by the profile. It owns one observer and nothing
 * else: no frame loop, no listener, no audio. `dispose` can be called more than once.
 */
export function startSession(canvas: SessionCanvas, profile: QualityProfile, env: SessionEnv): () => void {
	const resize = () => {
		const ratio = clampDpr(env.devicePixelRatio(), profile);
		canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
		canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
	};
	resize();
	const observer = env.createObserver(resize);
	observer.observe(canvas);
	let live = true;
	return () => {
		if (!live) return;
		live = false;
		observer.disconnect();
	};
}
