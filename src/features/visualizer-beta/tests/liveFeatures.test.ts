import { describe, expect, test } from 'bun:test';
import {
	type BandId,
	type LiveFeatureExtractor,
	type OnsetEvent,
	createLiveFeatureExtractor,
	toLiveFeatures
} from '../analysis/liveFeatureExtractor';
import type { AudioTap, TapStatus } from '../audio/audioTap';

const SR = 44100;
const FFT = 2048;

/** A tap whose waveform is a function of the sample index, read as the last 2048 samples before `endSample`. */
function makeTap(signal: (n: number) => number) {
	let endSample = 0;
	let status: TapStatus = { kind: 'live', generation: 1 };
	const wave = new Float32Array(FFT);
	const tap: AudioTap = {
		status: () => status,
		readSpectrumDb: () => null,
		readWaveform: () => {
			if (status.kind !== 'live') return null;
			for (let i = 0; i < FFT; i++) wave[i] = signal(endSample - FFT + i);
			return wave;
		},
		readBands: () => false,
		binHz: () => (status.kind === 'live' ? SR / FFT : null),
		getContext: () => null,
		outputLatencyMs: () => null,
		dispose: () => {}
	};
	return {
		tap,
		setEnd: (n: number) => {
			endSample = n;
		},
		setStatus: (s: TapStatus) => {
			status = s;
		}
	};
}

/** Small deterministic noise in -1..1. */
function noise(n: number): number {
	let x = (Math.imul(n | 0, 0x9e3779b1) + 0x7f4a7c15) | 0;
	x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
	x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
	x ^= x >>> 16;
	return ((x >>> 0) / 0xffffffff) * 2 - 1;
}

interface Run {
	onsets: OnsetEvent[];
	frames: number;
	extractor: LiveFeatureExtractor;
}

function run(signal: (n: number) => number, seconds: number, fps: number): Run {
	const sim = makeTap(signal);
	const extractor = createLiveFeatureExtractor(sim.tap);
	const onsets: OnsetEvent[] = [];
	const total = Math.floor(seconds * fps);
	for (let f = 1; f <= total; f++) {
		const t = f / fps;
		sim.setEnd(Math.round(t * SR));
		extractor.update(Math.round(t * 1e6), t * 1000);
		extractor.drainOnsets((e) => onsets.push({ ...e }));
	}
	return { onsets, frames: total, extractor };
}

/** One time per event: onsets of different bands closer than `gapMs` are one broadband event. */
function mergeBands(onsets: OnsetEvent[], gapMs = 30): number[] {
	const times = onsets.map((o) => o.timeUs / 1000).sort((a, b) => a - b);
	const out: number[] = [];
	for (const t of times) {
		const last = out[out.length - 1];
		if (last === undefined || t - last > gapMs) out.push(t);
	}
	return out;
}

/** Precision/recall/F1 with a tolerance in ms; also the median absolute timing error of the matches. */
function score(detected: number[], truth: number[], tolMs: number) {
	const used = new Set<number>();
	const errors: number[] = [];
	for (const t of truth) {
		let best = -1;
		let bestErr = Number.POSITIVE_INFINITY;
		detected.forEach((d, i) => {
			const err = Math.abs(d - t);
			if (!used.has(i) && err < bestErr) {
				best = i;
				bestErr = err;
			}
		});
		if (best >= 0 && bestErr <= tolMs) {
			used.add(best);
			errors.push(bestErr);
		}
	}
	const tp = errors.length;
	const precision = detected.length ? tp / detected.length : 0;
	const recall = truth.length ? tp / truth.length : 0;
	const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
	errors.sort((a, b) => a - b);
	const median = errors.length ? (errors[Math.floor(errors.length / 2)] ?? 0) : Number.NaN;
	return { precision, recall, f1, median, tp };
}

/** 5 ms decaying burst (mid tone plus noise), over a faint noise floor. */
function clickSignal(times: number[]) {
	const starts = times.map((t) => Math.round(t * SR));
	const len = Math.round(0.005 * SR);
	return (n: number): number => {
		let v = 0.0005 * noise(n + 7);
		for (const s of starts) {
			const k = n - s;
			if (k >= 0 && k < len) {
				const env = Math.exp((-k / len) * 5);
				v += 0.8 * env * (0.6 * Math.sin((2 * Math.PI * 1800 * k) / SR) + 0.4 * noise(n));
			}
		}
		return v;
	};
}

const beats = (bpm: number, seconds: number, first = 0.5) => {
	const out: number[] = [];
	for (let t = first; t < seconds; t += 60 / bpm) out.push(t);
	return out;
};

describe('live feature extractor', () => {
	test('absolute silence: data present, no onsets, no NaN, crest is null', () => {
		const { onsets, extractor } = run(() => 0, 5, 60);
		expect(onsets.length).toBe(0);
		const f = extractor.frame;
		expect(f.hasData).toBe(true);
		expect(f.silence).toBe('absolute');
		expect(f.rms).toBe(0);
		expect(f.crest).toBeNull();
		expect(f.centroidHz).toBeNull();
		for (const v of f.level) expect(Number.isFinite(v)).toBe(true);
		for (const v of f.norm) expect(Number.isFinite(v)).toBe(true);
	});

	test('very quiet noise (dither): no onsets and finite numbers', () => {
		const { onsets, extractor } = run((n) => 3e-5 * noise(n), 5, 60);
		expect(onsets.length).toBe(0);
		expect(extractor.frame.silence).toBe('absolute');
		expect(Number.isFinite(extractor.frame.rms ?? Number.NaN)).toBe(true);
	});

	test('an unavailable tap gives no data, no onsets and nulls (it is not silence)', () => {
		const sim = makeTap(() => 0.5);
		const extractor = createLiveFeatureExtractor(sim.tap);
		sim.setStatus({ kind: 'unavailable', reason: 'no-capture' });
		for (let f = 1; f < 120; f++) extractor.update(f * 16667, f * 16.667);
		const frame = extractor.frame;
		expect(frame.hasData).toBe(false);
		expect(frame.reason).toBe('no-capture');
		expect(frame.silence).toBeNull();
		expect(frame.rms).toBeNull();
		expect(frame.crest).toBeNull();
		expect(frame.confidence).toBe('none');
		expect(toLiveFeatures(frame, 0, false)).toBeNull();
		let n = 0;
		extractor.drainOnsets(() => n++);
		expect(n).toBe(0);
	});

	test('coming back from unavailable does not fire on a stale spectrum', () => {
		const sim = makeTap(() => 0.3 * Math.sin((2 * Math.PI * 440 * 1) / SR));
		const extractor = createLiveFeatureExtractor(sim.tap);
		sim.setStatus({ kind: 'unavailable', reason: 'suspended' });
		extractor.update(1000, 1);
		sim.setStatus({ kind: 'live', generation: 2 });
		sim.setEnd(SR);
		extractor.update(20000, 20);
		expect(extractor.frame.hasData).toBe(true);
		expect(extractor.frame.confidence).toBe('low');
		expect(extractor.frame.onsetsThisFrame).toBe(0);
	});

	for (const bpm of [90, 128]) {
		test(`click track at ${bpm} BPM, 60 fps: F1 >= 0.95 at 20 ms, median <= 10 ms`, () => {
			const truth = beats(bpm, 30);
			const { onsets } = run(clickSignal(truth), 31, 60);
			const result = score(
				mergeBands(onsets),
				truth.map((t) => t * 1000),
				20
			);
			console.log(`click ${bpm} BPM @60fps`, JSON.stringify(result));
			expect(result.f1).toBeGreaterThanOrEqual(0.95);
			expect(result.median).toBeLessThanOrEqual(10);
		});
	}

	test('click track at 128 BPM, 30 fps (reported; the 20 ms tolerance is tighter than one frame here)', () => {
		const truth = beats(128, 30);
		const { onsets } = run(clickSignal(truth), 31, 30);
		const result = score(
			mergeBands(onsets),
			truth.map((t) => t * 1000),
			33
		);
		console.log('click 128 BPM @30fps (tol 33ms)', JSON.stringify(result));
		expect(result.f1).toBeGreaterThanOrEqual(0.9);
	});

	test('kick and bass at the same time are found in different bands; an off-beat bass pluck is not a sub onset', () => {
		const kicks = beats(120, 24, 0.5);
		const plucks = kicks.map((t) => t + 0.25);
		const sk = kicks.map((t) => Math.round(t * SR));
		const sp = plucks.map((t) => Math.round(t * SR));
		const signal = (n: number): number => {
			let v = 0.0004 * noise(n);
			for (const s of sk) {
				const k = n - s;
				if (k >= 0 && k < 0.35 * SR) {
					const t = k / SR;
					// A kick: 45 Hz thump with a short pitch drop.
					v +=
						0.6 *
						Math.exp(-t * 14) *
						Math.sin(2 * Math.PI * (45 * t + (20 * (1 - Math.exp(-t * 40))) / 40));
				}
			}
			for (const s of [...sk, ...sp]) {
				const k = n - s;
				if (k >= 0 && k < 0.12 * SR) {
					const t = k / SR;
					// A bass note at 110 Hz with a short (8 ms) attack, as played notes have.
					v += 0.35 * Math.min(1, t / 0.008) * Math.exp(-t * 9) * Math.sin(2 * Math.PI * 110 * t);
				}
			}
			return v;
		};
		const { onsets } = run(signal, 25, 60);
		const times = (band: BandId) => onsets.filter((o) => o.band === band).map((o) => o.timeUs / 1000);
		const sub = times('sub');
		const bass = times('bass');
		const near = (list: number[], t: number, ms: number) => list.some((x) => Math.abs(x - t * 1000) <= ms);
		const settled = kicks.filter((t) => t > 2);
		const kicksInSub = settled.filter((t) => near(sub, t, 40)).length;
		const kicksInBass = settled.filter((t) => near(bass, t, 40)).length;
		const plucksInBass = plucks.filter((t) => t > 2 && t < 23).filter((t) => near(bass, t, 40)).length;
		const plucksInSub = plucks.filter((t) => t > 2 && t < 23).filter((t) => near(sub, t, 40)).length;
		console.log('kick+bass', { kicks: settled.length, kicksInSub, kicksInBass, plucksInBass, plucksInSub });
		expect(kicksInSub / settled.length).toBeGreaterThanOrEqual(0.9);
		expect(kicksInBass / settled.length).toBeGreaterThanOrEqual(0.9);
		expect(plucksInBass).toBeGreaterThan(0);
		expect(plucksInSub).toBe(0);
	});

	test('a steady tone gives levels, a low centroid and flatness near 0, and no onsets after warm-up', () => {
		const { onsets, extractor } = run((n) => 0.3 * Math.sin((2 * Math.PI * 440 * n) / SR), 6, 60);
		expect(onsets.length).toBe(0);
		const f = extractor.frame;
		expect(f.silence).toBe('none');
		expect(f.confidence).toBe('high');
		expect(f.centroidHz ?? 0).toBeGreaterThan(300);
		expect(f.centroidHz ?? 0).toBeLessThan(700);
		expect(f.flatness ?? 1).toBeLessThan(0.1);
		expect(f.rms ?? 0).toBeCloseTo(0.3 / Math.SQRT2, 2);
		expect(f.crest ?? 0).toBeCloseTo(Math.SQRT2, 1);
		// 440 Hz is in the low-mid/mid bands, not in the sub.
		expect(f.level[0] ?? 1).toBeLessThan(0.2);
		expect(f.level[2] ?? 0).toBeGreaterThan(0.5);
	});

	test('white noise is flat; a quiet tone keeps a lower absolute level than a loud one (norm does not erase level)', () => {
		const noisy = run((n) => 0.2 * noise(n), 3, 60).extractor.frame;
		expect(noisy.flatness ?? 0).toBeGreaterThan(0.5);
		const quiet = run((n) => 0.01 * Math.sin((2 * Math.PI * 440 * n) / SR), 6, 60).extractor.frame;
		const loud = run((n) => 0.5 * Math.sin((2 * Math.PI * 440 * n) / SR), 6, 60).extractor.frame;
		expect(quiet.level[2] ?? 1).toBeLessThan(loud.level[2] ?? 0);
		expect(quiet.norm[2] ?? 1).toBeLessThan(0.7);
	});

	test('seek/discontinuity does not fire on the jump itself', () => {
		const sim = makeTap((n) => 0.3 * Math.sin((2 * Math.PI * 220 * n) / SR));
		const extractor = createLiveFeatureExtractor(sim.tap);
		let count = 0;
		for (let f = 1; f <= 300; f++) {
			sim.setEnd(Math.round((f / 60) * SR));
			extractor.update(Math.round((f / 60) * 1e6), (f / 60) * 1000);
		}
		extractor.markDiscontinuity();
		for (let f = 1; f <= 60; f++) {
			const t = 120 + f / 60;
			sim.setEnd(Math.round(t * SR));
			extractor.update(Math.round(t * 1e6), (300 + f) * 16.667);
			extractor.drainOnsets(() => count++);
		}
		expect(count).toBe(0);
	});

	test('the queue is bounded and counts what it drops; the frame object is reused', () => {
		const truth = beats(240, 40, 0.5);
		const sim = makeTap(clickSignal(truth));
		const extractor = createLiveFeatureExtractor(sim.tap);
		const frame = extractor.frame;
		for (let f = 1; f <= 40 * 60; f++) {
			sim.setEnd(Math.round((f / 60) * SR));
			expect(extractor.update(Math.round((f / 60) * 1e6), (f / 60) * 1000)).toBe(frame);
		}
		let kept = 0;
		extractor.drainOnsets(() => kept++);
		expect(kept).toBeLessThanOrEqual(64);
		expect(extractor.droppedOnsets).toBeGreaterThan(0);
	});

	test('timing on this machine (not a phone): mean ms per update', () => {
		const sim = makeTap(clickSignal(beats(128, 20)));
		const extractor = createLiveFeatureExtractor(sim.tap);
		const frames = 1200;
		// Warm the JIT, then measure only extractor.update (the fake tap's signal generation is included in readWaveform,
		// so the figure is an upper bound for the extractor itself).
		for (let f = 1; f <= 300; f++) {
			sim.setEnd(Math.round((f / 60) * SR));
			extractor.update(Math.round((f / 60) * 1e6), (f / 60) * 1000);
		}
		const start = performance.now();
		for (let f = 301; f <= 300 + frames; f++) {
			sim.setEnd(Math.round((f / 60) * SR));
			extractor.update(Math.round((f / 60) * 1e6), (f / 60) * 1000);
		}
		const ms = (performance.now() - start) / frames;
		console.log(`mean ms/update incl. fake waveform generation: ${ms.toFixed(3)}`);
		expect(ms).toBeLessThan(5);
	});
});
