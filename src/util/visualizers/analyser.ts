// Listens, and turns what it hears into the numbers every look draws from. Where the browser doesn't let the page hear the
// audio, they are made up from the clock, so every look still moves.

import { binHz, readSpectrumDb, readWaveform } from '../audioLevels';
import { BlissPoint } from '../blissPoint';

/** How many pitch bands the analysis has, low to high. */
export const BANDS = 64;
/** How many points of the wave's shape. */
export const WAVE = 256;
// The bins the bands cover (about 21 Hz a bin): from the low end of the bass to where the highs stop mattering.
const FIRST_BIN = 2;
const LAST_BIN = 600;
const edge = (i: number) => FIRST_BIN * (LAST_BIN / FIRST_BIN) ** (i / BANDS);
const EDGES = Float32Array.from({ length: BANDS + 1 }, (_, i) => edge(i));
const CENTRES = Float32Array.from({ length: BANDS }, (_, i) => edge(i + 0.5));

/** The bands the kick and the bass are in. */
const LOW = 9;
/** How much of the last samples the wave's shape spans, and how far back its start may be looked for. */
const SPAN = 1400;
const SEARCH = 600;

const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));

export class Analyser {
	/** How loud each band is, 0 to 1, smoothed: quick up, slow down. */
	bands = new Float32Array(BANDS);
	/** The bands' recent highest, held a moment and then falling faster and faster. */
	peaks = new Float32Array(BANDS);
	/** The shape of the sound, -1 to 1, starting where it crosses the middle so that it stands still. */
	wave = new Float32Array(WAVE);
	bass = 0;
	mid = 0;
	treble = 0;
	/** How loud it all is, changing slowly. */
	energy = 0;
	/** 1 at the moment of a beat, fading to 0. */
	beat = 0;
	/** Seconds that go by faster the louder it is: what turns or travels by it speeds up without ever jumping. */
	flow = 0;
	private falling = new Float32Array(BANDS);
	private target = new Float32Array(BANDS);
	private before = new Float32Array(BANDS);
	private decibels = new Float32Array(BANDS);
	private rise = 0;
	private cooldown = 0;
	private gain = 1;
	// Keeps the levels at the height they look best at, whatever the song's loudness and mix (see `blissPoint.ts`).
	private bliss: BlissPoint | null = null;

	/** Moves on by `dt` seconds and says whether a beat has just landed. */
	step(t: number, dt: number, playing: boolean, reduced: boolean, sensitivity = 1) {
		// The same speed whatever the screen's: about 60 frames a second is what the numbers are made for.
		const frames = Math.min(4, dt * 60);
		if (!playing || !this.hear(frames, sensitivity)) this.imagine(t, playing);

		let sum = 0;
		for (let i = 0; i < BANDS; i++) {
			const goal = reduced ? this.target[i]! * 0.5 : this.target[i]!;
			const was = this.bands[i]!;
			// The highs come and go quicker than the lows, as they do in the ear.
			const rate = goal > was ? 0.55 : 0.1 + (i / BANDS) * 0.06;
			const now = was + (goal - was) * (1 - (1 - rate) ** frames);
			this.bands[i] = now;
			sum += now;
			if (now >= this.peaks[i]!) {
				this.peaks[i] = now;
				this.falling[i] = -0.012;
			} else {
				this.falling[i] = this.falling[i]! + 0.0007 * frames;
				this.peaks[i] = Math.max(now, this.peaks[i]! - Math.max(0, this.falling[i]!) * frames);
			}
		}
		this.bass = this.mean(0, 6);
		this.mid = this.mean(6, 28);
		this.treble = this.mean(28, BANDS);
		this.energy += (sum / BANDS - this.energy) * (1 - 0.95 ** frames);
		this.flow += dt * (0.35 + this.energy * 1.5);
		this.shape(t, playing, frames);
		return this.listenForBeat(playing, dt, frames);
	}

	private mean(from: number, to: number) {
		let sum = 0;
		for (let i = from; i < to; i++) sum += this.bands[i]!;
		return sum / (to - from);
	}

	/** The levels from the song itself, or false when it can't be heard (or is silent). */
	private hear(frames: number, sensitivity: number) {
		const spectrum = readSpectrumDb();
		if (!spectrum) return false;
		if (!this.bliss) {
			const hz = binHz();
			this.bliss = new BlissPoint(CENTRES.map((bin) => bin * hz));
		}
		for (let i = 0; i < BANDS; i++) {
			const from = EDGES[i]!;
			const to = EDGES[i + 1]!;
			if (to - from < 2) {
				// Down here the bands are narrower than the bins: what falls between two of them is worked out from both,
				// or several bands in a row would be the same step.
				const centre = CENTRES[i]!;
				const bin = Math.floor(centre);
				const k = centre - bin;
				this.decibels[i] = (spectrum[bin] ?? -120) * (1 - k) + (spectrum[bin + 1] ?? -120) * k;
				continue;
			}
			let peak = -200;
			for (let bin = Math.floor(from); bin < to; bin++) peak = Math.max(peak, spectrum[bin] ?? -200);
			this.decibels[i] = peak;
		}
		// The sensitivity is in decibels here: twice as sensitive is 6 dB more.
		return this.bliss.process(this.decibels, this.target, frames, 20 * Math.log10(Math.max(0.1, sensitivity)));
	}

	/** Levels made up from the clock. */
	private imagine(t: number, playing: boolean) {
		for (let i = 0; i < BANDS; i++) {
			this.target[i] = playing
				? clamp(
						0.24 +
							0.13 * Math.sin(t * 2.1 + i * 0.31) +
							0.1 * Math.sin(t * 3.7 - i * 0.53) +
							0.06 * Math.sin(t * 5.3 + i * 1.7) +
							0.14 * Math.max(0, Math.sin(t * 2.2)) * (1 - i / BANDS)
					)
				: 0;
		}
	}

	private shape(t: number, playing: boolean, frames: number) {
		const samples = playing ? readWaveform() : null;
		const ease = 1 - 0.35 ** frames;
		if (!samples) {
			for (let i = 0; i < WAVE; i++) {
				const goal = playing
					? 0.45 * Math.sin(t * 3 + i * 0.09) * (0.5 + this.bass) + 0.2 * Math.sin(i * 0.23 - t * 5)
					: 0;
				this.wave[i] = this.wave[i]! + (goal - this.wave[i]!) * ease;
			}
			return;
		}
		// Where it climbs through the middle most steeply, so each frame starts at the same point of the sound's cycle.
		let start = 0;
		let steepest = 0;
		for (let i = 8; i < SEARCH; i++) {
			if (samples[i]! < 128 || samples[i - 1]! >= 128) continue;
			const slope = samples[i + 8]! - samples[i - 8]!;
			if (slope > steepest) {
				steepest = slope;
				start = i;
			}
		}
		const step = SPAN / WAVE;
		let loudest = 0;
		for (let i = 0; i < WAVE; i++) {
			const from = start + Math.floor(i * step);
			let sum = 0;
			for (let k = 0; k < 5; k++) sum += samples[from + k] ?? 128;
			const value = (sum / 5 - 128) / 128;
			loudest = Math.max(loudest, Math.abs(value));
			this.wave[i] = this.wave[i]! + (clamp(value * this.gain, -1, 1) - this.wave[i]!) * ease;
		}
		// A quiet song's wave is shown larger, up to four times.
		const wanted = clamp(0.8 / Math.max(loudest, 0.01), 0.8, 4);
		this.gain += (wanted - this.gain) * (1 - (wanted < this.gain ? 0.9 : 0.995) ** frames);
	}

	/** A beat: the low bands climb together much faster than they have lately been climbing. */
	private listenForBeat(playing: boolean, dt: number, frames: number) {
		let climb = 0;
		for (let i = 0; i < LOW; i++) {
			climb += Math.max(0, this.target[i]! - this.before[i]!);
			this.before[i] = this.target[i]!;
		}
		climb /= LOW * Math.max(0.5, frames);
		this.cooldown -= dt;
		this.beat *= 0.9 ** frames;
		const hit = playing && this.cooldown <= 0 && climb > this.rise * 2.2 + 0.022;
		this.rise += (climb - this.rise) * (1 - 0.975 ** frames);
		if (hit) {
			this.beat = 1;
			this.cooldown = 0.24;
		}
		return hit;
	}
}
