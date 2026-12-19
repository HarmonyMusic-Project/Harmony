import { describe, expect, test } from 'bun:test';
import { BlissPoint } from './blissPoint';

const N = 64;
const hz = Array.from({ length: N }, (_, i) => 40 * (12000 / 40) ** (i / N));
// A music-like spectrum: falls 4 dB an octave from a level, with a little ripple so bands differ.
const music = (level: number, t = 0) => hz.map((f, i) => level - 4 * Math.log2(f / 40) + 3 * Math.sin(i * 0.7 + t));
const run = (bliss: BlissPoint, make: (frame: number) => number[], frames: number) => {
	const out = new Float32Array(N);
	const seen: number[][] = [];
	for (let k = 0; k < frames; k++) {
		bliss.process(make(k), out);
		seen.push(Array.from(out));
	}
	return seen;
};
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

describe('BlissPoint', () => {
	test('a very loud master does not sit at full height', () => {
		const frames = run(new BlissPoint(hz), (k) => music(-5, k * 0.2), 600);
		const last = frames.slice(-120).flat();
		expect(mean(last)).toBeLessThan(0.75);
		expect(last.filter((v) => v >= 0.99).length / last.length).toBeLessThan(0.02);
	});

	test('the same song at any volume looks the same', () => {
		const loud = run(new BlissPoint(hz), (k) => music(-15, k * 0.2), 900).slice(-60).flat();
		const quiet = run(new BlissPoint(hz), (k) => music(-45, k * 0.2), 900).slice(-60).flat();
		expect(Math.abs(mean(loud) - mean(quiet))).toBeLessThan(0.05);
	});

	test('a hit rises above the usual level without clipping', () => {
		const bliss = new BlissPoint(hz);
		run(bliss, (k) => music(-30, k * 0.2), 600);
		const out = new Float32Array(N);
		bliss.process(music(-30 + 10), out); // 10 dB louder for one frame
		const hit = mean(Array.from(out));
		const steady = mean(run(bliss, (k) => music(-30, k * 0.2), 1)[0]!);
		expect(hit).toBeGreaterThan(steady + 0.1);
		expect(Math.max(...out)).toBeLessThanOrEqual(1);
	});

	test('a sudden louder part is followed within a second', () => {
		const bliss = new BlissPoint(hz);
		run(bliss, (k) => music(-40, k * 0.2), 600);
		const after = run(bliss, (k) => music(-15, k * 0.2), 60).slice(-1)[0]!;
		expect(mean(after)).toBeLessThan(0.8);
	});

	test('silence shows nothing', () => {
		const bliss = new BlissPoint(hz);
		const out = new Float32Array(N).fill(1);
		expect(bliss.process(new Array(N).fill(-Infinity), out)).toBe(false);
		expect(Math.max(...out)).toBe(0);
	});

	test('bass does not drown the highs', () => {
		const frames = run(new BlissPoint(hz), (k) => music(-10, k * 0.2), 900).slice(-60);
		const low = mean(frames.flatMap((f) => f.slice(0, 12)));
		const high = mean(frames.flatMap((f) => f.slice(-12)));
		expect(Math.abs(low - high)).toBeLessThan(0.3);
	});

	test('sensitivity raises and lowers the bars', () => {
		const at = (boost: number) => {
			const bliss = new BlissPoint(hz);
			const out = new Float32Array(N);
			for (let k = 0; k < 300; k++) bliss.process(music(-30, k * 0.2), out, 1, boost);
			return mean(Array.from(out));
		};
		expect(at(6)).toBeGreaterThan(at(0));
		expect(at(-6)).toBeLessThan(at(0));
	});
});
