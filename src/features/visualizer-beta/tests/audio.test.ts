import { describe, expect, test } from 'bun:test';
import { type AudioTap, type TapSource, createAudioTap } from '../audio/audioTap';
import { FeatureRingBuffer } from '../audio/featureRingBuffer';
import { type ClockInput, MediaClock, clampCalibrationMs } from '../audio/mediaClock';
import {
	type MediaElementLike,
	type PlaybackSample,
	audioFromTap,
	createPlayerAudioAdapter
} from '../audio/playerAudioAdapter';
import { BETA_CONTRACT_VERSION, type PlaybackSnapshot, type TrackRef } from '../core/types';

const FRAME_MS = 1000 / 60;
const FRAME_US = FRAME_MS * 1000;

// ---------------------------------------------------------------------------------------------------------------------
// Fakes. Time is injected everywhere: nothing here reads the real clock.

class FakeElement implements MediaElementLike {
	private time = 0;
	private speed = 1;
	paused = true;
	ended = false;
	readyState = 4;
	writes = 0;
	readonly listeners = new Map<string, Set<() => void>>();
	captureStream?: () => unknown = () => ({});

	get currentTime() {
		return this.time;
	}
	set currentTime(_value: number) {
		this.writes++;
	}
	get playbackRate() {
		return this.speed;
	}
	set playbackRate(_value: number) {
		this.writes++;
	}
	/** What the browser does; not a write by the code under test. */
	setTime(seconds: number) {
		this.time = seconds;
	}
	setRate(rate: number) {
		this.speed = rate;
		this.emit('ratechange');
	}
	addEventListener(type: string, listener: () => void) {
		let set = this.listeners.get(type);
		if (!set) {
			set = new Set();
			this.listeners.set(type, set);
		}
		set.add(listener);
	}
	removeEventListener(type: string, listener: () => void) {
		this.listeners.get(type)?.delete(listener);
	}
	emit(type: string) {
		for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
	}
	listenerCount() {
		let n = 0;
		for (const set of this.listeners.values()) n += set.size;
		return n;
	}
}

class FakeAnalyser {
	fftSize = 2048;
	smoothingTimeConstant = 0.55;
	minDecibels = -100;
	maxDecibels = -30;
	connects = 0;
	fill: (db: Float32Array) => void = (db) => db.fill(Number.NEGATIVE_INFINITY);
	wave: (w: Float32Array) => void = (w) => w.fill(0);
	get frequencyBinCount() {
		return this.fftSize / 2;
	}
	getFloatFrequencyData(array: Float32Array) {
		this.fill(array);
	}
	getFloatTimeDomainData(array: Float32Array) {
		this.wave(array);
	}
	connect() {
		this.connects++;
	}
}

class FakeContext {
	state = 'running';
	sampleRate = 48000;
	currentTime = 10;
	outputLatency?: number;
	baseLatency?: number;
	stamp?: { contextTime?: number; performanceTime?: number };
	resumes = 0;
	closes = 0;
	getOutputTimestamp() {
		return this.stamp ?? {};
	}
	resume() {
		this.resumes++;
	}
	close() {
		this.closes++;
	}
}

const makeTapEnv = () => {
	const context = new FakeContext();
	const analyser = new FakeAnalyser();
	const source: { value: TapSource | null } = { value: { context, analyser, generation: 1 } };
	const element = new FakeElement();
	const env = {
		canRead: () => true,
		getElement: (): unknown => element,
		getSource: () => source.value
	};
	return { context, analyser, source, element, env };
};

const track = (id: string, durationSec: number | null = 200): TrackRef => ({
	v: BETA_CONTRACT_VERSION,
	id,
	source: 'remote',
	durationSec
});

const makeAdapter = (tap?: AudioTap) => {
	const now = { ms: 0 };
	const element = { current: new FakeElement() as FakeElement | null };
	const current = { track: track('a') as TrackRef | null };
	const tapEnv = makeTapEnv();
	const adapter = createPlayerAudioAdapter({
		getElement: () => element.current,
		getTrack: () => current.track,
		nowMs: () => now.ms,
		tap: tap ?? createAudioTap(tapEnv.env)
	});
	return { adapter, now, element, current, tapEnv };
};

const input = (
	positionSec: number,
	state: ClockInput['state'] = 'playing',
	discontinuityId = 0,
	rate = 1
): ClockInput => ({
	positionSec,
	rate,
	state,
	discontinuityId
});

// ---------------------------------------------------------------------------------------------------------------------

describe('FeatureRingBuffer', () => {
	test('keeps the last N, oldest dropped, no NaN stored', () => {
		const ring = new FeatureRingBuffer(3);
		expect(ring.mean()).toBeNull();
		expect(ring.push(Number.NaN)).toBe(false);
		for (const v of [1, 2, 3, 4]) ring.push(v);
		expect(ring.size).toBe(3);
		expect(ring.recent(0)).toBe(4);
		expect(ring.recent(2)).toBe(2);
		expect(ring.recent(3)).toBeNull();
		expect(ring.mean()).toBe(3);
		expect(ring.max()).toBe(4);
		ring.clear();
		expect(ring.size).toBe(0);
	});
	test('a bad capacity is refused', () => {
		expect(() => new FeatureRingBuffer(0)).toThrow();
		expect(() => new FeatureRingBuffer(1.5)).toThrow();
	});
});

describe('MediaClock', () => {
	/** An element whose currentTime moves in 20 ms steps and is read a little late, as browsers do. */
	const stepped = (trueSec: number) => Math.floor((trueSec - 0.005) / 0.02) * 0.02;

	test('playing: follows the element within a frame, with no step bigger than a frame', () => {
		const clock = new MediaClock();
		let last = -1;
		for (let i = 0; i < 600; i++) {
			const perf = 1000 + i * FRAME_MS;
			const trueSec = 5 + i * (FRAME_MS / 1000);
			const us = clock.estimateMediaAtDisplayUs(perf, input(stepped(trueSec)));
			expect(Number.isInteger(us)).toBe(true);
			if (i > 30) expect(Math.abs(us - trueSec * 1e6)).toBeLessThan(FRAME_US * 2);
			if (last >= 0) {
				expect(us).toBeGreaterThanOrEqual(last);
				expect(Math.abs(us - last - FRAME_US)).toBeLessThanOrEqual(FRAME_US);
			}
			last = us;
		}
		expect(clock.epoch).toBe(1);
	});

	test('paused and buffering freeze; resuming does not jump', () => {
		const clock = new MediaClock();
		let us = 0;
		for (let i = 0; i < 60; i++) us = clock.estimateMediaAtDisplayUs(i * FRAME_MS, input(i * (FRAME_MS / 1000)));
		const pausedAt = 60 * (FRAME_MS / 1000);
		const frozen = clock.estimateMediaAtDisplayUs(60 * FRAME_MS, input(pausedAt, 'paused'));
		// One frame on from the last one shown, give or take a frame.
		expect(Math.abs(frozen - us - FRAME_US)).toBeLessThanOrEqual(FRAME_US);
		for (let i = 61; i < 120; i++) {
			expect(clock.estimateMediaAtDisplayUs(i * FRAME_MS, input(pausedAt, 'paused'))).toBe(frozen);
		}
		for (let i = 120; i < 150; i++) {
			expect(clock.estimateMediaAtDisplayUs(i * FRAME_MS, input(pausedAt, 'buffering'))).toBe(frozen);
		}
		const resumed = clock.estimateMediaAtDisplayUs(150 * FRAME_MS, input(pausedAt, 'playing'));
		expect(resumed).toBe(frozen);
		const next = clock.estimateMediaAtDisplayUs(151 * FRAME_MS, input(pausedAt + FRAME_MS / 1000));
		expect(Math.abs(next - resumed - FRAME_US)).toBeLessThanOrEqual(FRAME_US);
		expect(clock.epoch).toBe(1);
	});

	test('ended freezes at the end', () => {
		const clock = new MediaClock();
		clock.estimateMediaAtDisplayUs(0, input(199.9));
		const end = clock.estimateMediaAtDisplayUs(100, input(200, 'ended'));
		expect(end).toBe(200_000_000);
		expect(clock.estimateMediaAtDisplayUs(5000, input(200, 'ended'))).toBe(end);
	});

	test('a seek (new discontinuityId) restarts at once', () => {
		const clock = new MediaClock();
		for (let i = 0; i < 10; i++) clock.estimateMediaAtDisplayUs(i * FRAME_MS, input(i * (FRAME_MS / 1000)));
		expect(clock.estimateMediaAtDisplayUs(10 * FRAME_MS, input(90, 'playing', 1))).toBe(90_000_000);
		expect(clock.epoch).toBe(2);
	});

	test('a rate change restarts; then time goes at that rate', () => {
		const clock = new MediaClock();
		clock.estimateMediaAtDisplayUs(0, input(10));
		const a = clock.estimateMediaAtDisplayUs(FRAME_MS, input(10, 'playing', 1, 1.5));
		const b = clock.estimateMediaAtDisplayUs(2 * FRAME_MS, input(10 + 1.5 * (FRAME_MS / 1000), 'playing', 1, 1.5));
		expect(a).toBe(10_000_000);
		expect(b - a).toBe(Math.round(1.5 * FRAME_US));
	});

	test('an unannounced big jump is not smoothed: it restarts and counts an epoch', () => {
		const clock = new MediaClock();
		for (let i = 0; i < 10; i++) clock.estimateMediaAtDisplayUs(i * FRAME_MS, input(30 + i * (FRAME_MS / 1000)));
		const before = clock.epoch;
		expect(clock.estimateMediaAtDisplayUs(10 * FRAME_MS, input(0))).toBe(0);
		expect(clock.epoch).toBe(before + 1);
	});

	test('calibration sign: positive shows a click earlier, by the amount, clamped to ±250 ms', () => {
		const clickUs = 10_000_000;
		const firstFrameAtClick = (calibrationMs: number) => {
			const clock = new MediaClock();
			for (let i = 0; i < 2000; i++) {
				const perf = i * FRAME_MS;
				if (clock.estimateMediaAtDisplayUs(perf, input(9 + perf / 1000), calibrationMs) >= clickUs) return perf;
			}
			return Number.NaN;
		};
		const plain = firstFrameAtClick(0);
		const early = firstFrameAtClick(100);
		const late = firstFrameAtClick(-100);
		expect(plain - early).toBeGreaterThan(100 - FRAME_MS);
		expect(plain - early).toBeLessThan(100 + FRAME_MS);
		expect(late - plain).toBeGreaterThan(100 - FRAME_MS);
		expect(late - plain).toBeLessThan(100 + FRAME_MS);
		expect(clampCalibrationMs(1000)).toBe(250);
		expect(clampCalibrationMs(-1000)).toBe(-250);
		expect(clampCalibrationMs(Number.NaN)).toBe(0);
	});

	test('no NaN from bad input', () => {
		const clock = new MediaClock();
		const bad: ClockInput = { positionSec: Number.NaN, rate: Number.NaN, state: 'playing', discontinuityId: 0 };
		for (const perf of [Number.NaN, 0, 16, Number.POSITIVE_INFINITY]) {
			const us = clock.estimateMediaAtDisplayUs(perf, bad, Number.NaN, Number.NaN);
			expect(Number.isFinite(us)).toBe(true);
			expect(us).toBeGreaterThanOrEqual(0);
		}
	});
});

describe('AudioTap', () => {
	test('live: reads into its own buffers and never changes or connects the analyser', () => {
		const { env, analyser, context } = makeTapEnv();
		const tap = createAudioTap(env);
		expect(tap.status()).toEqual({ kind: 'live', generation: 1 });
		expect(tap.readSpectrumDb()?.length).toBe(1024);
		expect(tap.readWaveform()?.length).toBe(2048);
		expect(tap.binHz()).toBeCloseTo(48000 / 2048);
		expect(analyser.fftSize).toBe(2048);
		expect(analyser.smoothingTimeConstant).toBe(0.55);
		expect(analyser.connects).toBe(0);
		expect(context.resumes).toBe(0);
		tap.dispose();
		expect(context.closes).toBe(0);
		expect(tap.readSpectrumDb()).toBeNull();
	});

	test('silence gives zeros, never NaN', () => {
		const { env, analyser } = makeTapEnv();
		analyser.wave = (w) => w.fill(Number.NaN);
		const tap = createAudioTap(env);
		const db = tap.readSpectrumDb();
		expect(db && [...db].every((v) => v === -100)).toBe(true);
		const wave = tap.readWaveform();
		expect(wave && [...wave].every((v) => v === 0)).toBe(true);
		const bands = { bass: Number.NaN, mid: Number.NaN, treble: Number.NaN };
		expect(tap.readBands(bands)).toBe(true);
		expect(bands).toEqual({ bass: 0, mid: 0, treble: 0 });
	});

	test('honest unavailable states; a suspended context is not resumed', () => {
		const { env, source, context, element } = makeTapEnv();
		const tap = createAudioTap(env);
		context.state = 'suspended';
		expect(tap.status()).toEqual({ kind: 'unavailable', reason: 'suspended' });
		expect(tap.readSpectrumDb()).toBeNull();
		expect(tap.getContext()).toBeNull();
		expect(context.resumes).toBe(0);
		source.value = null;
		expect(tap.status()).toEqual({ kind: 'unavailable', reason: 'not-started' });
		// Safari, iOS and Firefox (no captureStream): unavailable, no bypass.
		element.captureStream = undefined;
		expect(tap.status()).toEqual({ kind: 'unavailable', reason: 'no-capture' });
		expect(audioFromTap(tap.status())?.kind).toBe('unavailable');
		const blocked = createAudioTap({ ...env, canRead: () => false });
		expect(blocked.status()).toEqual({ kind: 'unavailable', reason: 'not-readable' });
		expect(createAudioTap({ ...env, getElement: () => null }).status()).toEqual({
			kind: 'unavailable',
			reason: 'no-player'
		});
	});

	test('output latency from getOutputTimestamp when valid, else the context figures, else null', () => {
		const { env, context } = makeTapEnv();
		const tap = createAudioTap(env);
		expect(tap.outputLatencyMs(1000)).toBeNull();
		// The sample at 9.95 s was heard at perf 1000; at perf 1010 the one heard is 9.96 and the context is at 10.
		context.stamp = { contextTime: 9.95, performanceTime: 1000 };
		expect(tap.outputLatencyMs(1010)).toBeCloseTo(40);
		context.stamp = { contextTime: 0, performanceTime: 0 };
		context.outputLatency = 0.03;
		context.baseLatency = 0.01;
		expect(tap.outputLatencyMs(1010)).toBeCloseTo(40);
		context.outputLatency = 9;
		expect(tap.outputLatencyMs(1010)).toBeNull();
	});
});

describe('PlayerAudioAdapter', () => {
	const play = (el: FakeElement) => {
		el.paused = false;
		el.emit('play');
		el.emit('playing');
	};

	test('play, pause, buffering and ended states, read from the element', () => {
		const { adapter, element } = makeAdapter();
		const el = element.current!;
		expect(adapter.getSnapshot().state).toBe('paused');
		play(el);
		expect(adapter.getSnapshot().state).toBe('playing');
		el.emit('waiting');
		expect(adapter.getSnapshot().state).toBe('buffering');
		el.emit('playing');
		expect(adapter.getSnapshot().state).toBe('playing');
		el.readyState = 2;
		expect(adapter.getSnapshot().state).toBe('buffering');
		el.readyState = 4;
		el.paused = true;
		el.emit('pause');
		expect(adapter.getSnapshot().state).toBe('paused');
		el.ended = true;
		el.emit('ended');
		expect(adapter.getSnapshot().state).toBe('ended');
	});

	test('no element or no track is idle', () => {
		const { adapter, element, current } = makeAdapter();
		current.track = null;
		expect(adapter.getSnapshot().state).toBe('idle');
		current.track = track('a');
		element.current = null;
		expect(adapter.getSnapshot().state).toBe('idle');
	});

	test('discontinuities: seek, rate change, track change, deck swap, unannounced loop; not plain playback', () => {
		const { adapter, element, current, now } = makeAdapter();
		const el = element.current!;
		play(el);
		const heard: PlaybackSnapshot[] = [];
		adapter.subscribe((s) => heard.push(s));
		let id = adapter.getSnapshot().discontinuityId;

		for (let i = 1; i <= 120; i++) {
			now.ms = i * FRAME_MS;
			el.setTime(i * (FRAME_MS / 1000));
			expect(adapter.getSnapshot().discontinuityId).toBe(id);
		}

		el.setTime(100);
		el.emit('seeking');
		expect(adapter.getSnapshot().discontinuityId).toBe(++id);
		expect(heard[heard.length - 1]?.discontinuityId).toBe(id);

		el.setRate(1.25);
		expect(adapter.getSnapshot().discontinuityId).toBe(++id);
		expect(adapter.getSnapshot().rate).toBe(1.25);

		current.track = track('b');
		expect(adapter.getSnapshot().discontinuityId).toBe(++id);

		const next = new FakeElement();
		next.paused = false;
		element.current = next;
		expect(adapter.getSnapshot().discontinuityId).toBe(++id);
		expect(el.listenerCount()).toBe(0);
		expect(next.listenerCount()).toBeGreaterThan(0);

		// `loop` sends the time back to 0; caught even without an event.
		now.ms += FRAME_MS;
		next.setTime(180);
		adapter.getSnapshot();
		id = adapter.getSnapshot().discontinuityId;
		now.ms += FRAME_MS;
		next.setTime(0.01);
		expect(adapter.getSnapshot().discontinuityId).toBe(id + 1);
	});

	test('readInto writes the same clock without a new object', () => {
		const { adapter, element, now } = makeAdapter();
		play(element.current!);
		element.current!.setTime(3);
		now.ms = 10;
		const out: PlaybackSample = { positionSec: 0, rate: 0, state: 'idle', discontinuityId: -1 };
		const same = adapter.readInto(out);
		expect(same).toBe(out);
		const snap = adapter.getSnapshot();
		expect(out).toEqual({
			positionSec: snap.positionSec,
			rate: snap.rate,
			state: snap.state,
			discontinuityId: snap.discontinuityId
		});
	});

	test('never writes to the element (time, rate)', () => {
		const { adapter, element, now } = makeAdapter();
		const el = element.current!;
		play(el);
		for (let i = 0; i < 100; i++) {
			now.ms = i * FRAME_MS;
			el.setTime(i / 60);
			adapter.getSnapshot();
			adapter.readLive();
		}
		el.emit('seeking');
		el.setRate(2);
		adapter.getSnapshot();
		expect(el.writes).toBe(0);
	});

	test('getAudio: live-only on the playing song, unavailable otherwise', async () => {
		const { adapter, tapEnv } = makeAdapter();
		expect(await adapter.getAudio(track('a'))).toEqual({ kind: 'live-only' });
		expect((await adapter.getAudio(track('zzz'))).kind).toBe('unavailable');
		tapEnv.element.captureStream = undefined;
		expect((await adapter.resolveAudio(track('a'))).kind).toBe('unavailable');
	});

	test('readLive: finite in silence, a bass peak only over the recent mean, null when not live', () => {
		const { adapter, tapEnv } = makeAdapter();
		const silent = adapter.readLive();
		expect(silent?.bass).toEqual({ value: 0, confidence: 'medium' });
		expect(silent?.bassPeak).toBe(false);
		tapEnv.analyser.fill = (db) => db.fill(-90);
		for (let i = 0; i < 12; i++) expect(adapter.readLive()?.bassPeak).toBe(false);
		tapEnv.analyser.fill = (db) => {
			db.fill(-90);
			db.fill(-35, 0, 12);
		};
		expect(adapter.readLive()?.bassPeak).toBe(true);
		tapEnv.source.value = null;
		expect(adapter.readLive()).toBeNull();
	});

	test('dispose removes every listener; 20 mount/unmount cycles leave none', () => {
		const el = new FakeElement();
		for (let i = 0; i < 20; i++) {
			const { env } = makeTapEnv();
			const adapter = createPlayerAudioAdapter({
				getElement: () => el,
				getTrack: () => track('a'),
				nowMs: () => i,
				tap: createAudioTap(env)
			});
			let calls = 0;
			adapter.subscribe(() => calls++);
			adapter.dispose();
			adapter.dispose();
			el.emit('seeking');
			expect(calls).toBe(0);
		}
		expect(el.listenerCount()).toBe(0);
	});
});
