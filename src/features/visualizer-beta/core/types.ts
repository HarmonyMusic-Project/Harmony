// Shared contracts of the Visualizer BETA. Types only (plus the version constant): no audio, DOM or React in here, so
// every plane (data, control, render) can depend on this file without importing each other.

/** Bump when a contract below changes in a way that stored or cached data could not be read any more. */
export const BETA_CONTRACT_VERSION = 1 as const;

/** Which track a snapshot or an analysis is about. `id` is the app's own media id. */
export interface TrackRef {
	readonly v: typeof BETA_CONTRACT_VERSION;
	readonly id: string;
	readonly source: 'remote' | 'local';
	/** Null when the player does not know it (never a made-up 0). */
	readonly durationSec: number | null;
}

export type PlaybackState = 'idle' | 'playing' | 'paused' | 'buffering' | 'ended';

/**
 * The player's clock at one moment. The audio element's time is the master; the render only reads it.
 * `discontinuityId` changes on every seek, track change or repeat, so cursors know to restart.
 */
export interface PlaybackSnapshot {
	readonly v: typeof BETA_CONTRACT_VERSION;
	readonly track: TrackRef | null;
	readonly positionSec: number;
	readonly rate: number;
	readonly state: PlaybackState;
	readonly discontinuityId: number;
}

/** What the visualizer is allowed to read of a track's sound. Anything else is `unavailable`, never a bypass. */
export type AuthorizedAudio =
	| { readonly kind: 'file'; readonly file: Blob }
	| { readonly kind: 'bytes'; readonly bytes: ArrayBuffer }
	| { readonly kind: 'pcm'; readonly samples: Float32Array; readonly sampleRate: number }
	| { readonly kind: 'live-only' }
	| { readonly kind: 'unavailable'; readonly reason: string };

/** How much a measured value can be trusted. `none` goes with a null value. */
export type Confidence = 'none' | 'low' | 'medium' | 'high';

export interface Measured {
	/** Null when not known. */
	readonly value: number | null;
	readonly confidence: Confidence;
}

/** What the live tap can say right now, from the sound being played. Values are 0..1 when known. */
export interface LiveFeatures {
	readonly v: typeof BETA_CONTRACT_VERSION;
	readonly positionSec: number;
	readonly bass: Measured;
	readonly mid: Measured;
	readonly treble: Measured;
	/** A low-frequency energy peak. It is not called a kick: that needs a classification nobody has done. */
	readonly bassPeak: boolean;
}

/**
 * The only door between the player and the BETA. Read-only: it never connects anything to the output, never closes a
 * shared context and never resumes one without a user gesture.
 */
export interface PlayerAudioAdapter {
	getSnapshot(): PlaybackSnapshot;
	/** Calls back on each change of the snapshot; returns the way to stop. */
	subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void;
	/** The audio the visualizer may read for a track, or why it may not. */
	getAudio(track: TrackRef): Promise<AuthorizedAudio>;
	/** Null when there is no live tap (nothing is made up). */
	readLive(): LiveFeatures | null;
}

export type RenderBackend = 'canvas2d' | 'webgl2';

export type QualityProfileId = 'eco' | 'balanced' | 'high';

export interface QualityProfile {
	readonly v: typeof BETA_CONTRACT_VERSION;
	readonly id: QualityProfileId;
	readonly backend: RenderBackend;
	readonly maxParticles: number;
	/** The canvas's pixel ratio never goes above this. */
	readonly maxDpr: number;
	readonly targetFps: number;
}

/** What the panel says it is doing. No estimates of time are given for any of them. */
export type SessionStatus = 'idle' | 'reactive' | 'analyzing' | 'partial' | 'ready' | 'unavailable' | 'error';
