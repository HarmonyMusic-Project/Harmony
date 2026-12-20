// The one door between the player and the BETA. It wraps what the player already has and replaces none of it:
// - the clock is the playing element (`player.element` of `src/util/playerElement.ts`), read when asked; its events only
//   say that something changed. `currentSecondsAtom` (about 4 Hz) is not used.
// - the sound is the analyser `src/util/audioLevels.ts` already has listening to a copy of the song, read through
//   `AudioTap`, which adds no node and no path to the speakers.
// It never sets anything on the element (volume, time, rate, muted), never plays or pauses it, never resumes, suspends or
// closes an audio context, and never opens a second player or a second copy of the sound.
//
// `discontinuityId` goes up on a seek, a new source in the element, a track change, a deck swap (the element changes
// with no event during a mix), a rate change, and a jump the events did not announce (a repeat by `loop`, a sync from a
// room host): the clock and any cursor restart on it.

import { canReadAudio, getAnalysisTap } from '../../../util/audioLevels';
import { player } from '../../../util/playerElement';
import {
	type AuthorizedAudio,
	BETA_CONTRACT_VERSION,
	type LiveFeatures,
	type PlaybackSnapshot,
	type PlaybackState,
	type PlayerAudioAdapter,
	type TrackRef
} from '../core/types';
import { type AudioTap, type BandLevels, type TapContext, type TapStatus, createAudioTap } from './audioTap';
import { FeatureRingBuffer } from './featureRingBuffer';

/** The parts of an HTMLMediaElement the adapter reads. It writes none of them. */
export interface MediaElementLike {
	readonly currentTime: number;
	readonly playbackRate: number;
	readonly paused: boolean;
	readonly ended: boolean;
	readonly readyState: number;
	addEventListener(type: string, listener: () => void): void;
	removeEventListener(type: string, listener: () => void): void;
}

export interface AdapterEnv {
	getElement(): MediaElementLike | null;
	getTrack(): TrackRef | null;
	/** performance.now() in the app; injectable for tests. */
	nowMs(): number;
	tap: AudioTap;
}

/** A snapshot that can be written in place, for the frame loop (no allocation per frame). */
export interface PlaybackSample {
	positionSec: number;
	rate: number;
	state: PlaybackState;
	discontinuityId: number;
}

export interface BetaPlayerAdapter extends PlayerAudioAdapter {
	/** `getSnapshot()` without allocating: the clock fields are written into `out`. */
	readInto(out: PlaybackSample): PlaybackSample;
	/** The analysis context, borrowed and only while it runs. Never close or resume it. */
	getAudioContext(): TapContext | null;
	/** The read-only tap on the sound. */
	acquireAnalysisTap(): AudioTap;
	/** Same as `getAudio`. */
	resolveAudio(track: TrackRef): Promise<AuthorizedAudio>;
	dispose(): void;
}

const EVENTS = [
	'seeking',
	'seeked',
	'ratechange',
	'play',
	'playing',
	'pause',
	'waiting',
	'canplay',
	'ended',
	'emptied',
	'loadstart',
	'loadedmetadata'
] as const;

/** A backward move larger than this, with no event, is a jump (a repeat by `loop`, for one). */
const BACKWARD_JUMP_SEC = 0.25;
/** A forward move larger than expected by this, with no event, is a jump. */
const FORWARD_JUMP_SEC = 1;
/** readyState below HAVE_FUTURE_DATA while not paused means the element is waiting for data. */
const HAVE_FUTURE_DATA = 3;
/** About two seconds at 20 readings a second; the bass peak compares against this window. */
const BASS_HISTORY = 40;

const sameTrack = (a: TrackRef | null, b: TrackRef | null) =>
	a === b || (!!a && !!b && a.id === b.id && a.source === b.source && a.durationSec === b.durationSec);

/** What the tap's state means for the panel: live is `live-only`; a browser or app that can't is `unavailable`. */
export function audioFromTap(status: TapStatus): AuthorizedAudio | null {
	if (status.kind === 'live') return { kind: 'live-only' };
	switch (status.reason) {
		case 'no-capture':
			return { kind: 'unavailable', reason: 'This browser gives no live copy of the sound' };
		case 'not-readable':
			return { kind: 'unavailable', reason: 'This app does not allow reading its audio' };
		default:
			// Not started, waiting for a gesture or no song yet: nothing is known, which is not the same as unavailable.
			return null;
	}
}

export function createPlayerAudioAdapter(env: AdapterEnv): BetaPlayerAdapter {
	let disposed = false;
	let bound: MediaElementLike | null = null;
	let waiting = false;
	let pendingJump = false;
	let primed = false;
	let lastNow = 0;

	let track: TrackRef | null = null;
	let positionSec = 0;
	let rate = 1;
	let state: PlaybackState = 'idle';
	let discontinuityId = 0;

	let cached: PlaybackSnapshot | null = null;
	const listeners = new Set<(snapshot: PlaybackSnapshot) => void>();

	const bands: BandLevels = { bass: 0, mid: 0, treble: 0 };
	const bassHistory = new FeatureRingBuffer(BASS_HISTORY);
	let historyKey = '';

	const onEvent = (type: string) => () => {
		if (type === 'seeking' || type === 'emptied' || type === 'loadstart') pendingJump = true;
		if (type === 'waiting') waiting = true;
		if (type === 'playing' || type === 'pause' || type === 'canplay' || type === 'emptied' || type === 'ended')
			waiting = false;
		update();
	};
	const handlers = EVENTS.map((type) => [type, onEvent(type)] as const);

	const bind = (element: MediaElementLike | null) => {
		if (bound) for (const [type, handler] of handlers) bound.removeEventListener(type, handler);
		bound = element;
		waiting = false;
		if (bound) for (const [type, handler] of handlers) bound.addEventListener(type, handler);
	};

	const deriveState = (element: MediaElementLike | null): PlaybackState => {
		if (!element || !track) return 'idle';
		if (element.ended) return 'ended';
		if (element.paused) return 'paused';
		if (waiting || element.readyState < HAVE_FUTURE_DATA) return 'buffering';
		return 'playing';
	};

	/** Reads the element. True when more than the position changed (what subscribers hear about). */
	const refresh = (): boolean => {
		if (disposed) return false;
		const element = env.getElement();
		let jump = false;
		if (element !== bound) {
			bind(element);
			jump = true;
		}

		const nextTrack = env.getTrack();
		const trackChanged = !sameTrack(track, nextTrack);
		if (trackChanged) jump = true;
		track = nextTrack;

		const now = env.nowMs();
		const time = element ? element.currentTime : 0;
		const nextPosition = Number.isFinite(time) && time > 0 ? time : 0;
		const elementRate = element ? element.playbackRate : 1;
		const nextRate = Number.isFinite(elementRate) && elementRate > 0 ? elementRate : 1;
		const nextState = deriveState(element);

		if (pendingJump) jump = true;
		pendingJump = false;
		if (primed && nextRate !== rate) jump = true;
		if (primed && !jump) {
			const elapsed = Math.max(0, now - lastNow) / 1000;
			const expected = state === 'playing' ? positionSec + elapsed * rate : positionSec;
			if (nextPosition < positionSec - BACKWARD_JUMP_SEC || nextPosition > expected + FORWARD_JUMP_SEC)
				jump = true;
		}

		const changed = !primed || jump || trackChanged || nextState !== state || nextRate !== rate;
		if (jump && primed) discontinuityId++;
		if (changed || nextPosition !== positionSec) cached = null;
		positionSec = nextPosition;
		rate = nextRate;
		state = nextState;
		lastNow = now;
		primed = true;
		return changed;
	};

	const getSnapshot = (): PlaybackSnapshot => {
		refresh();
		cached ??= { v: BETA_CONTRACT_VERSION, track, positionSec, rate, state, discontinuityId };
		return cached;
	};

	const update = () => {
		if (!refresh() || listeners.size === 0) return;
		cached ??= { v: BETA_CONTRACT_VERSION, track, positionSec, rate, state, discontinuityId };
		const snapshot = cached;
		for (const listener of [...listeners]) listener(snapshot);
	};

	const getAudio = async (asked: TrackRef): Promise<AuthorizedAudio> => {
		refresh();
		if (!track || track.id !== asked.id) return { kind: 'unavailable', reason: 'Not the song playing now' };
		return audioFromTap(env.tap.status()) ?? { kind: 'unavailable', reason: 'No live sound to read yet' };
	};

	const readLive = (): LiveFeatures | null => {
		const status = env.tap.status();
		refresh();
		const key = status.kind === 'live' ? `${status.generation}:${discontinuityId}` : '';
		if (key !== historyKey) {
			bassHistory.clear();
			historyKey = key;
		}
		if (status.kind !== 'live' || !env.tap.readBands(bands)) return null;
		const mean = bassHistory.mean();
		// A peak of low-frequency energy over its recent mean. It is not called a kick: nothing has classified it.
		const bassPeak =
			mean !== null &&
			bassHistory.size >= 8 &&
			bands.bass >= 0.2 &&
			bands.bass > mean * 1.35 &&
			bands.bass - mean > 0.05;
		bassHistory.push(bands.bass);
		return {
			v: BETA_CONTRACT_VERSION,
			positionSec,
			bass: { value: bands.bass, confidence: 'medium' },
			mid: { value: bands.mid, confidence: 'medium' },
			treble: { value: bands.treble, confidence: 'medium' },
			bassPeak
		};
	};

	refresh();

	return {
		getSnapshot,
		subscribe(listener) {
			if (disposed) return () => {};
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		getAudio,
		resolveAudio: getAudio,
		readLive,
		readInto(out) {
			refresh();
			out.positionSec = positionSec;
			out.rate = rate;
			out.state = state;
			out.discontinuityId = discontinuityId;
			return out;
		},
		getAudioContext: () => env.tap.getContext(),
		acquireAnalysisTap: () => env.tap,
		dispose() {
			if (disposed) return;
			bind(null);
			disposed = true;
			listeners.clear();
			env.tap.dispose();
		}
	};
}

/** The adapter on the real player: `player.element` and the audioLevels tap. `getTrack` comes from the app's state. */
export function createDefaultPlayerAudioAdapter(getTrack: () => TrackRef | null): BetaPlayerAdapter {
	const getElement = () => player.element;
	return createPlayerAudioAdapter({
		getElement,
		getTrack,
		nowMs: () => performance.now(),
		tap: createAudioTap({ getSource: getAnalysisTap, canRead: canReadAudio, getElement })
	});
}
