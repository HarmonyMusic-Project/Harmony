// The BETA against the real audio modules of the player (`audioLevels.ts`, `mixOutput.ts`), with a fake Web Audio: it must
// add no node and no connection, resume or close nothing, and leave volume, the mix's bass EQ and the progress exactly as
// they are without it. Time is injected (performance.now is replaced); nothing waits on the real clock.

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { getAnalysisTap, listenTo, readLevels, readSpectrumDb, readWaveform } from '../../../util/audioLevels';
import { MixOutput } from '../../../util/mixOutput';
import { createAudioTap } from '../audio/audioTap';
import { MediaClock } from '../audio/mediaClock';
import { type MediaElementLike, createPlayerAudioAdapter } from '../audio/playerAudioAdapter';
import { BETA_CONTRACT_VERSION } from '../core/types';

const counts = { nodes: 0, connects: 0, toDestination: 0, resumes: 0, closes: 0, settingWrites: 0 };
/** Every value the mix's gains and bass filters were set to, in order. */
const paramLog: number[] = [];

class FakeParam {
	value = 0;
	setTargetAtTime(value: number) {
		this.value = value;
		paramLog.push(Math.round(value * 1e6) / 1e6);
	}
}

class FakeNode {
	constructor(readonly context: FakeAudioContext) {
		counts.nodes++;
	}
	connect(target: unknown) {
		counts.connects++;
		if (target === this.context.destination) counts.toDestination++;
		return target;
	}
	disconnect() {}
}

class FakeAnalyserNode extends FakeNode {
	private fft = 2048;
	private smoothing = 0.8;
	minDecibels = -100;
	maxDecibels = -30;
	get fftSize() {
		return this.fft;
	}
	set fftSize(value: number) {
		counts.settingWrites++;
		this.fft = value;
	}
	get smoothingTimeConstant() {
		return this.smoothing;
	}
	set smoothingTimeConstant(value: number) {
		counts.settingWrites++;
		this.smoothing = value;
	}
	get frequencyBinCount() {
		return this.fft / 2;
	}
	getByteFrequencyData(array: Uint8Array) {
		for (let i = 0; i < array.length; i++) array[i] = (i * 37) % 256;
	}
	getFloatFrequencyData(array: Float32Array) {
		for (let i = 0; i < array.length; i++) array[i] = -100 + (i % 70);
	}
	getByteTimeDomainData(array: Uint8Array) {
		for (let i = 0; i < array.length; i++) array[i] = 128 + ((i * 5) % 40) - 20;
	}
	getFloatTimeDomainData(array: Float32Array) {
		for (let i = 0; i < array.length; i++) array[i] = Math.sin(i / 10) * 0.3;
	}
}

class FakeAudioContext {
	state = 'running';
	sampleRate = 48000;
	currentTime = 1;
	readonly destination = { kind: 'destination' };
	constructor() {
		counts.nodes++;
	}
	resume() {
		counts.resumes++;
		return Promise.resolve();
	}
	close() {
		counts.closes++;
		return Promise.resolve();
	}
	createAnalyser() {
		return new FakeAnalyserNode(this);
	}
	createMediaStreamSource() {
		return new FakeNode(this);
	}
	createGain() {
		return Object.assign(new FakeNode(this), { gain: new FakeParam() });
	}
	createBiquadFilter() {
		return Object.assign(new FakeNode(this), { type: '', frequency: new FakeParam(), gain: new FakeParam() });
	}
	addEventListener() {}
	removeEventListener() {}
}

/** A song element as the player has it: what is set on it is logged, so any write by the BETA would show. */
class FakeMediaElement implements MediaElementLike {
	private values = { volume: 1, currentTime: 0, playbackRate: 1, muted: false };
	readonly log: string[] = [];
	paused = false;
	ended = false;
	readyState = 4;
	captureStream?: () => { getAudioTracks: () => unknown[] } = () => ({ getAudioTracks: () => [{}] });
	get volume() {
		return this.values.volume;
	}
	set volume(value: number) {
		this.log.push(`volume=${Math.round(value * 1e6) / 1e6}`);
		this.values.volume = value;
	}
	get currentTime() {
		return this.values.currentTime;
	}
	set currentTime(value: number) {
		this.log.push(`currentTime=${value}`);
		this.values.currentTime = value;
	}
	get playbackRate() {
		return this.values.playbackRate;
	}
	set playbackRate(value: number) {
		this.log.push(`playbackRate=${value}`);
		this.values.playbackRate = value;
	}
	get muted() {
		return this.values.muted;
	}
	set muted(value: boolean) {
		this.log.push(`muted=${value}`);
		this.values.muted = value;
	}
	/** The browser moving the song on; not a write by the code under test. */
	advance(seconds: number) {
		this.values.currentTime += seconds;
	}
	addEventListener() {}
	removeEventListener() {}
}

const globals = globalThis as unknown as Record<string, unknown>;
const saved = { window: globals['window'], AudioContext: globals['AudioContext'] };
let fakeNow = 0;
let nowSpy: ReturnType<typeof spyOn> | null = null;

beforeAll(() => {
	nowSpy = spyOn(performance, 'now').mockImplementation(() => fakeNow);
	globals['window'] = {};
	globals['AudioContext'] = FakeAudioContext;
});

afterAll(() => {
	globals['window'] = saved.window;
	globals['AudioContext'] = saved.AudioContext;
	nowSpy?.mockRestore();
});

const track = { v: BETA_CONTRACT_VERSION, id: 'song', source: 'remote', durationSec: 180 } as const;

const betaOn = (element: FakeMediaElement) => {
	const getElement = () => element;
	const tap = createAudioTap({ getSource: getAnalysisTap, canRead: () => true, getElement });
	return createPlayerAudioAdapter({ getElement, getTrack: () => track, nowMs: () => fakeNow, tap });
};

describe('BETA tap on the real audioLevels', () => {
	test('shares the existing analyser read-only: no node, connection, resume or setting more', () => {
		const element = new FakeMediaElement();
		expect(getAnalysisTap()).toBeNull();
		listenTo(element);
		const shared = getAnalysisTap();
		expect(shared?.generation).toBe(1);
		expect(shared?.analyser.fftSize).toBe(2048);
		expect(shared?.analyser.smoothingTimeConstant).toBe(0.55);
		// What audioLevels made by itself: nothing of it goes to the speakers.
		expect(counts.toDestination).toBe(0);
		const before = { ...counts };
		const levels = readLevels();
		const spectrum = [...(readSpectrumDb() ?? [])];
		const wave = [...(readWaveform() ?? [])];

		const adapter = betaOn(element);
		const clock = new MediaClock();
		for (let i = 0; i < 300; i++) {
			fakeNow = i * (1000 / 60);
			element.advance(1 / 60);
			const snap = adapter.getSnapshot();
			clock.estimateMediaAtDisplayUs(fakeNow, snap, 30);
			adapter.readLive();
			adapter.acquireAnalysisTap().readSpectrumDb();
			adapter.acquireAnalysisTap().readWaveform();
			adapter.acquireAnalysisTap().outputLatencyMs(fakeNow);
		}
		expect(adapter.acquireAnalysisTap().status()).toEqual({ kind: 'live', generation: 1 });
		adapter.dispose();

		expect(counts).toEqual(before);
		expect(element.log).toEqual([]);
		// The classic readers give the same as before the BETA read.
		expect(readLevels()).toEqual(levels);
		expect([...(readSpectrumDb() ?? [])]).toEqual(spectrum);
		expect([...(readWaveform() ?? [])]).toEqual(wave);
	});

	test('a new song bumps the generation; the BETA follows without making anything', () => {
		const element = new FakeMediaElement();
		const tap = createAudioTap({ getSource: getAnalysisTap, canRead: () => true, getElement: () => element });
		const first = tap.status();
		listenTo(element);
		expect(tap.status()).toEqual({ kind: 'live', generation: first.kind === 'live' ? first.generation + 1 : 2 });
	});

	test('a browser with no captureStream (Safari, iOS, Firefox) stays unavailable, nothing is rerouted', () => {
		const element = new FakeMediaElement();
		element.captureStream = undefined;
		const before = { ...counts };
		listenTo(element);
		const tap = createAudioTap({ getSource: getAnalysisTap, canRead: () => true, getElement: () => element });
		expect(tap.status()).toEqual({ kind: 'unavailable', reason: 'no-capture' });
		expect(counts).toEqual(before);
	});
});

describe('volume, mix EQ and progress are the same with the BETA on and off', () => {
	/** One mix, step by step, at fixed times. Returns everything the mix set on the elements and on its EQ. */
	const runMix = (withBeta: boolean) => {
		paramLog.length = 0;
		const outgoing = new FakeMediaElement();
		const incoming = new FakeMediaElement();
		const adapter = withBeta ? betaOn(incoming) : null;
		fakeNow = 10_000;
		const mix = new MixOutput(
			outgoing as unknown as HTMLMediaElement,
			incoming as unknown as HTMLMediaElement,
			true
		);
		const progress: number[] = [];
		for (let step = 0; step <= 60; step++) {
			fakeNow = 10_000 + step * 50;
			const t = step / 60;
			mix.set(1 - t, t, -26 * t, -26 * (1 - t));
			incoming.advance(0.05);
			if (adapter) {
				adapter.getSnapshot();
				adapter.readLive();
			}
			progress.push(incoming.currentTime);
		}
		mix.dispose(0.8);
		adapter?.dispose();
		return { outgoing: outgoing.log, incoming: incoming.log, eq: [...paramLog], progress };
	};

	test('identical writes and progress', () => {
		const off = runMix(false);
		const on = runMix(true);
		expect(on).toEqual(off);
		// The mix did run its graph (so the EQ was in play), and the BETA wrote nothing of its own.
		expect(off.incoming.some((entry) => entry.startsWith('volume='))).toBe(true);
		expect(off.eq.some((value) => value < 0)).toBe(true);
		expect(on.incoming.every((entry) => entry.startsWith('volume='))).toBe(true);
	});
});
