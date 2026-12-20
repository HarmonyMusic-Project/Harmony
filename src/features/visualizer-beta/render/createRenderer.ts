// Puts the pieces together: probes the backend, owns the loop, the backends and the context-loss handling. It knows
// nothing of React or of the analysis. The audio is never touched: a lost graphics context only pauses drawing.

import { PROFILES, clampDpr } from '../core/profiles';
import type { QualityProfile, RenderBackend } from '../core/types';
import { createCanvas2dBackend } from './canvas2dBackend';
import { type ProbeCanvas, probeBackend } from './capabilities';
import { type RenderLoopEnv, createRenderLoop } from './renderLoop';
import { ResourceTracker } from './resourceTracker';
import type { FrameBackend, SceneFrame } from './types';
import { createWebgl2Backend } from './webgl2Backend';

/** Room for the biggest profile, so `setQuality` can go up without making new buffers. */
const ALLOCATED_PARTICLES = PROFILES.high.maxParticles;

export interface RenderCanvas extends EventTarget, ProbeCanvas {
	width: number;
	height: number;
	readonly clientWidth: number;
}

export type RendererStatus = 'running' | 'context-lost' | 'degraded' | 'failed' | 'disposed';

export interface RendererState {
	readonly backend: RenderBackend | null;
	readonly status: RendererStatus;
}

export interface RendererOptions {
	canvas: RenderCanvas;
	profile: QualityProfile;
	loopEnv: RenderLoopEnv;
	/** The player's clock: the song's position in microseconds for a frame shown at `nowMs`. */
	mediaUs: (nowMs: number) => number;
	createProbeCanvas: () => ProbeCanvas | null;
	reducedMotion: () => boolean;
	devicePixelRatio: () => number;
	/** How long to wait for the context to come back before degrading to 2D (ms). */
	restoreTimeoutMs?: number;
	setTimer?: (callback: () => void, ms: number) => number;
	clearTimer?: (id: number) => void;
	/**
	 * A fresh canvas to swap in when the old one can no longer give the needed context (a canvas that had a WebGL context
	 * cannot give a 2D one). Without it, a context that does not come back leaves the status `failed`.
	 */
	replaceCanvas?: (profile: QualityProfile) => RenderCanvas | null;
	onState?: (state: RendererState) => void;
}

export interface Renderer {
	setQuality(profile: QualityProfile): void;
	getState(): RendererState;
	readonly tracker: ResourceTracker;
	readonly framesDrawn: number;
	dispose(): void;
}

export function createRenderer(options: RendererOptions): Renderer {
	const tracker = new ResourceTracker();
	const setTimer = options.setTimer ?? ((cb, ms) => window.setTimeout(cb, ms));
	const clearTimer = options.clearTimer ?? ((id) => window.clearTimeout(id));
	const restoreTimeoutMs = options.restoreTimeoutMs ?? 3000;

	let canvas = options.canvas;
	let profile = options.profile;
	let backend: FrameBackend | null = null;
	let status: RendererStatus = 'running';
	let disposed = false;
	let timerResource = 0;
	let canvasListeners: ResourceTracker = tracker.child();
	const frame: SceneFrame = { timeSec: 0, mediaUs: 0 };
	let lastW = 0;
	let lastH = 0;
	let timeSec = 0;
	let lastNow = Number.NaN;

	const publish = () => options.onState?.({ backend: backend?.kind ?? null, status });

	const applySize = () => {
		const w = canvas.width;
		const h = canvas.height;
		if (w === lastW && h === lastH) return;
		lastW = w;
		lastH = h;
		const ratio = canvas.clientWidth > 0 ? w / canvas.clientWidth : clampDpr(options.devicePixelRatio(), profile);
		backend?.resize(w, h, ratio);
	};

	const makeBackend = (kind: RenderBackend): FrameBackend | null => {
		try {
			let made: FrameBackend | null = null;
			if (kind === 'webgl2') {
				const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
				made = gl ? createWebgl2Backend(gl, ALLOCATED_PARTICLES, tracker) : null;
			} else made = createCanvas2dBackend(canvas, ALLOCATED_PARTICLES);
			made?.setParticleCount(profile.maxParticles);
			return made;
		} catch {
			return null;
		}
	};

	const watchContext = () => {
		tracker.discardChild(canvasListeners);
		canvasListeners = tracker.child();
		if (backend?.kind !== 'webgl2') return;
		canvasListeners.listen(canvas, 'webglcontextlost', (event) => {
			event.preventDefault(); // without this the browser never offers the context back
			backend?.suspend();
			status = 'context-lost';
			publish();
			clearPending();
			const id = setTimer(() => {
				timerResource = 0;
				if (!disposed && status === 'context-lost') degrade();
			}, restoreTimeoutMs);
			timerResource = tracker.add('timer', () => clearTimer(id));
		});
		canvasListeners.listen(canvas, 'webglcontextrestored', () => {
			clearPending();
			if (disposed || !backend) return;
			if (backend.restore()) {
				backend.setParticleCount(profile.maxParticles);
				lastW = 0;
				status = 'running';
				publish();
			} else degrade();
		});
	};

	const clearPending = () => {
		if (timerResource) tracker.release(timerResource);
		timerResource = 0;
	};

	/** Context could not come back: go on in 2D on a new canvas, or say so. The audio is not touched. */
	const degrade = () => {
		backend?.dispose();
		backend = null;
		const next = options.replaceCanvas?.({ ...profile, backend: 'canvas2d' });
		const fallback = next ? ((canvas = next), makeBackend('canvas2d')) : null;
		if (fallback) {
			backend = fallback;
			backend.setParticleCount(profile.maxParticles);
			lastW = 0;
			status = 'degraded';
			watchContext();
		} else status = 'failed';
		publish();
	};

	const probed = probeBackend(options.createProbeCanvas).backend;
	const first: RenderBackend | null =
		profile.backend === 'webgl2' && probed === 'webgl2' ? 'webgl2' : probed ? 'canvas2d' : null;
	backend = first ? makeBackend(first) : null;
	if (!backend && first === 'webgl2') backend = makeBackend('canvas2d');
	if (!backend) status = 'failed';
	watchContext();

	const onFrame = (nowMs: number) => {
		if (!backend || status === 'context-lost' || status === 'failed') return;
		applySize();
		if (!options.reducedMotion()) {
			if (!Number.isNaN(lastNow)) timeSec += Math.min(0.25, Math.max(0, (nowMs - lastNow) / 1000));
			lastNow = nowMs;
		}
		frame.timeSec = timeSec;
		frame.mediaUs = options.mediaUs(nowMs);
		backend.draw(frame);
	};

	const loop = createRenderLoop(options.loopEnv, tracker, onFrame, profile.targetFps);
	if (backend) loop.start();
	publish();

	return {
		setQuality(next) {
			if (disposed) return;
			profile = next;
			loop.setTargetFps(next.targetFps);
			backend?.setParticleCount(next.maxParticles);
			lastW = 0; // the canvas size may have changed with the pixel ratio cap
		},
		getState: () => ({ backend: backend?.kind ?? null, status }),
		tracker,
		get framesDrawn() {
			return loop.framesDrawn;
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			status = 'disposed';
			loop.stop();
			backend?.dispose();
			backend = null;
			tracker.disposeAll();
		}
	};
}
