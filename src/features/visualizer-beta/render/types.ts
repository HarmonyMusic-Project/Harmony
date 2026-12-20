import type { RenderBackend } from '../core/types';

/** What a backend is given each frame. One object is reused, so a frame allocates nothing. */
export interface SceneFrame {
	/** Seconds of free-running animation time (frozen when reduced motion is on). */
	timeSec: number;
	/** The song's position from the player's clock, in whole microseconds. Not used by the base scene (T06 will). */
	mediaUs: number;
}

export interface FrameBackend {
	readonly kind: RenderBackend;
	/** Pixel size of the drawing surface and the ratio of device pixels to CSS pixels. */
	resize(width: number, height: number, pixelRatio: number): void;
	setParticleCount(count: number): void;
	draw(frame: SceneFrame): void;
	/** Context lost: stop drawing and let go of the GL objects (they are gone anyway). */
	suspend(): void;
	/** Context back: make the GL objects again. False when it could not. */
	restore(): boolean;
	dispose(): void;
}
