// Live features of the sound being played, per frame, from the BETA's audio tap (`../audio/audioTap`).
//
// It reads the tap's last 2048 samples and makes its own FFT of them. The shared analyser's spectrum is smoothed by the
// browser (`smoothingTimeConstant` 0.55 in audioLevels) and that blurs the very attacks an onset is made of; its smoothing
// is not changed (it is not ours) and its spectrum is not used. Nothing here makes an audio node or connects anything.
//
// Honesty:
// - Tap not live -> `hasData` false, every number null, no onsets, no band values. Silence is another thing: the tap is
//   live and `silence` says `absolute` or `relative`, with real (small) band values and no onsets.
// - The shared analyser is a mono mix, so there is no mid/side here. Nothing is made up in its place.
// - An onset is "energy rose in this band". It is never called a kick or a snare: that is a classification (T09).
//
// The frame loop does not allocate: all buffers are made when the sample size is first seen (or changes). `update` writes
// into one mutable frame; onsets go to a bounded queue of preallocated slots.

import type { AudioTap, TapUnavailableReason } from '../audio/audioTap';
import type { Confidence } from '../core/types';
import { BETA_CONTRACT_VERSION, type LiveFeatures } from '../core/types';

export const BAND_IDS = ['sub', 'bass', 'lowMid', 'mid', 'highMid', 'high'] as const;
export type BandId = (typeof BAND_IDS)[number];
export const BAND_COUNT = BAND_IDS.length;
/** Band edges in Hz; the last band ends at the Nyquist frequency (never above 20 kHz). */
export const BAND_EDGES_HZ: readonly number[] = [20, 60, 250, 500, 2000, 6000, 20000];

export type SilenceState = 'none' | 'relative' | 'absolute';

/** An energy rise in one band. `timeUs` is audio time in whole microseconds from the start of the track. */
export interface OnsetEvent {
	timeUs: number;
	/** 0..1: how far over its adaptive threshold the rise went. */
	strength: number;
	band: BandId;
}

export interface LiveFrame {
	/** False when the tap is not live. Then every number below is null and the arrays hold nothing to read. */
	hasData: boolean;
	reason: TapUnavailableReason | null;
	/** `none` with no data; `low` while the adaptive statistics warm up (about 0.7 s); `high` after. */
	confidence: Confidence;
	/** The `nowUs` of the last real update. */
	timeUs: number;
	silence: SilenceState | null;
	rms: number | null;
	peak: number | null;
	/** peak / rms, null when it is silent (no division by zero). */
	crest: number | null;
	/** Spectral centroid in Hz, null when silent. */
	centroidHz: number | null;
	/** Spectral flatness 0 (tonal) .. 1 (noise), null when silent. */
	flatness: number | null;
	/** Absolute level per band, 0..1 (-90..0 dBFS), smoothed by real time. Read only when `hasData`. */
	level: Float32Array;
	/** Level against the band's own running p5..p95, 0..1; keeps a floor so quiet stays low. Read only when `hasData`. */
	norm: Float32Array;
	/** False for a band that is wholly above the Nyquist frequency. */
	bandValid: boolean[];
	/** Onsets found in the last `update` (also queued). */
	onsetsThisFrame: number;
}

const FLUX_HISTORY = 64;
const MIN_HISTORY = 24;
const WARMUP_FRAMES = 40;
const THRESHOLD_K = 3.5;
/** Added to the threshold so a quiet, noisy floor with a tiny MAD cannot fire. Flux is the sum of the rises over the band divided by sqrt(bins), so a narrow event in a wide band is not diluted. */
const MIN_FLUX = 0.1;
const REFRACTORY_US = 70_000;
const COMPRESS_GAIN = 10;
const DB_FLOOR = -90;
const ABSOLUTE_SILENCE_RMS = 1e-4;
const RELATIVE_SILENCE_FRACTION = 0.01;
/** Below this the sound is too low for an onset to mean anything (-66 dBFS RMS). */
const ONSET_GATE_RMS = 5e-4;
const LEVEL_ATTACK_S = 0.01;
const LEVEL_RELEASE_S = 0.12;
const QUANTILE_RATE_PER_S = 0.25;
const MIN_NORM_SPAN = 0.15;
const REF_DECAY_PER_S = 0.1;
const QUEUE_CAPACITY = 64;
/** Where in the window an energy rise peaks in the flux: the centre of a Hann window. */
const ONSET_LAG_FRACTION = 0.5;
const MAX_GAP_US = 2_000_000;

/**
 * Tukey window: cosine tapers over the outer quarter of each side, flat in the middle. A Hann window gives almost no
 * weight to what just arrived, so with 30 fps (hop longer than half the window) a click that enters near the end is
 * seen too weakly or not at all; this one still weights it.
 */
const TUKEY_TAPER = 0.5;
function tukey(i: number, n: number): number {
	const x = i / (n - 1);
	const edge = TUKEY_TAPER / 2;
	if (x < edge) return 0.5 - 0.5 * Math.cos((Math.PI * x) / edge);
	if (x > 1 - edge) return 0.5 - 0.5 * Math.cos((Math.PI * (1 - x)) / edge);
	return 1;
}

export interface LiveFeatureExtractor {
	/** The frame it fills. Same object every time. */
	readonly frame: LiveFrame;
	/**
	 * Reads the tap and updates `frame`. `nowUs` is the audio clock in whole microseconds (it stamps onsets), `wallMs`
	 * a monotonic clock for the smoothing, which is by real time and not by frame count. A repeated `nowUs` is a no-op.
	 */
	update(nowUs: number, wallMs: number): LiveFrame;
	/** Gives the queued onsets oldest first and empties the queue. */
	drainOnsets(visit: (event: Readonly<OnsetEvent>) => void): void;
	/** How many onsets were dropped because the queue was full and nobody drained it. */
	readonly droppedOnsets: number;
	/** Seek, track change or repeat: forgets what must not carry over (previous spectrum, refractory, queued onsets). */
	markDiscontinuity(): void;
	dispose(): void;
}

export function createLiveFeatureExtractor(tap: AudioTap): LiveFeatureExtractor {
	const frame: LiveFrame = {
		hasData: false,
		reason: 'not-started',
		confidence: 'none',
		timeUs: 0,
		silence: null,
		rms: null,
		peak: null,
		crest: null,
		centroidHz: null,
		flatness: null,
		level: new Float32Array(BAND_COUNT),
		norm: new Float32Array(BAND_COUNT),
		bandValid: new Array<boolean>(BAND_COUNT).fill(false),
		onsetsThisFrame: 0
	};

	const queue: OnsetEvent[] = Array.from({ length: QUEUE_CAPACITY }, () => ({ timeUs: 0, strength: 0, band: 'sub' }));
	let queueStart = 0;
	let queueCount = 0;
	let dropped = 0;

	// Buffers sized by the sample count; made again only if the analyser changes it.
	let size = 0;
	let re = new Float64Array(0);
	let im = new Float64Array(0);
	let cosT = new Float64Array(0);
	let sinT = new Float64Array(0);
	let rev = new Uint16Array(0);
	let win = new Float64Array(0);
	let prevLog = new Float64Array(0);
	let amp = new Float64Array(0);
	let coherentGain = 1;
	let sampleRate = 0;
	let binFrom = new Int32Array(BAND_COUNT);
	let binTo = new Int32Array(BAND_COUNT);

	// Per band adaptive state.
	const history = new Float64Array(BAND_COUNT * FLUX_HISTORY);
	const histCount = new Int32Array(BAND_COUNT);
	const histHead = new Int32Array(BAND_COUNT);
	const scratch = new Float64Array(FLUX_HISTORY);
	const flux1 = new Float64Array(BAND_COUNT);
	const flux2 = new Float64Array(BAND_COUNT);
	const thr1 = new Float64Array(BAND_COUNT);
	const smoothLevel = new Float64Array(BAND_COUNT);
	const quantLo = new Float64Array(BAND_COUNT);
	const quantHi = new Float64Array(BAND_COUNT);
	const lastOnsetUs = new Float64Array(BAND_COUNT);
	let time1Us = 0;
	/** Whether the sound was loud enough for onsets in the frame before (the one a peak is judged on). */
	let gate1 = false;
	let frames = 0;
	let havePrev = false;
	let haveLevels = false;
	let lastNowUs = Number.NaN;
	let lastWallMs = Number.NaN;
	let refRms = 0;
	let disposed = false;

	const resetAdaptive = () => {
		gate1 = false;
		histCount.fill(0);
		histHead.fill(0);
		flux1.fill(0);
		flux2.fill(0);
		thr1.fill(Number.POSITIVE_INFINITY);
		lastOnsetUs.fill(Number.NEGATIVE_INFINITY);
		frames = 0;
		havePrev = false;
		haveLevels = false;
		refRms = 0;
		lastNowUs = Number.NaN;
		lastWallMs = Number.NaN;
	};

	const clearQueue = () => {
		queueStart = 0;
		queueCount = 0;
	};

	const setUnavailable = (reason: TapUnavailableReason | null) => {
		frame.hasData = false;
		frame.reason = reason;
		frame.confidence = 'none';
		frame.silence = null;
		frame.rms = null;
		frame.peak = null;
		frame.crest = null;
		frame.centroidHz = null;
		frame.flatness = null;
		frame.level.fill(0);
		frame.norm.fill(0);
		frame.onsetsThisFrame = 0;
	};

	const allocate = (n: number, sr: number): boolean => {
		if (n < 256 || n > 4096 || (n & (n - 1)) !== 0 || !(sr > 0)) return false;
		if (n !== size) {
			size = n;
			re = new Float64Array(n);
			im = new Float64Array(n);
			cosT = new Float64Array(n / 2);
			sinT = new Float64Array(n / 2);
			rev = new Uint16Array(n);
			win = new Float64Array(n);
			prevLog = new Float64Array(n / 2);
			amp = new Float64Array(n / 2);
			const bits = Math.log2(n);
			let gain = 0;
			for (let i = 0; i < n; i++) {
				let r = 0;
				for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
				rev[i] = r;
				win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
				gain += win[i] ?? 0;
			}
			coherentGain = gain;
			for (let i = 0; i < n / 2; i++) {
				cosT[i] = Math.cos((2 * Math.PI * i) / n);
				sinT[i] = -Math.sin((2 * Math.PI * i) / n);
			}
			resetAdaptive();
		}
		if (sr !== sampleRate) {
			sampleRate = sr;
			const hz = sr / n;
			const half = n / 2;
			binFrom = new Int32Array(BAND_COUNT);
			binTo = new Int32Array(BAND_COUNT);
			const nyquist = sr / 2;
			for (let b = 0; b < BAND_COUNT; b++) {
				const lo = BAND_EDGES_HZ[b] ?? 0;
				const hi = Math.min(BAND_EDGES_HZ[b + 1] ?? nyquist, nyquist);
				const from = Math.max(1, Math.ceil(lo / hz));
				const to = Math.min(half, Math.max(from + 1, Math.ceil(hi / hz)));
				const valid = lo < nyquist && from < half;
				binFrom[b] = from;
				binTo[b] = valid ? to : from;
				frame.bandValid[b] = valid;
			}
			resetAdaptive();
		}
		return true;
	};

	const fft = () => {
		const n = size;
		// Bit reversal.
		for (let i = 0; i < n; i++) {
			const j = rev[i] ?? 0;
			if (j > i) {
				const tr = re[i] ?? 0;
				re[i] = re[j] ?? 0;
				re[j] = tr;
			}
		}
		for (let len = 2; len <= n; len <<= 1) {
			const halfLen = len >> 1;
			const step = n / len;
			for (let start = 0; start < n; start += len) {
				for (let k = 0; k < halfLen; k++) {
					const c = cosT[k * step] ?? 1;
					const s = sinT[k * step] ?? 0;
					const a = start + k;
					const b = a + halfLen;
					const br = re[b] ?? 0;
					const bi = im[b] ?? 0;
					const tr = br * c - bi * s;
					const ti = br * s + bi * c;
					const ar = re[a] ?? 0;
					const ai = im[a] ?? 0;
					re[b] = ar - tr;
					im[b] = ai - ti;
					re[a] = ar + tr;
					im[a] = ai + ti;
				}
			}
		}
	};

	/** Median of the first `count` entries of `scratch` (sorted in place, insertion sort: the array is small). */
	const medianOfScratch = (count: number): number => {
		for (let i = 1; i < count; i++) {
			const v = scratch[i] ?? 0;
			let j = i - 1;
			while (j >= 0 && (scratch[j] ?? 0) > v) {
				scratch[j + 1] = scratch[j] ?? 0;
				j--;
			}
			scratch[j + 1] = v;
		}
		const mid = count >> 1;
		return count % 2 === 1 ? (scratch[mid] ?? 0) : ((scratch[mid - 1] ?? 0) + (scratch[mid] ?? 0)) / 2;
	};

	/** median + K * 1.4826 * MAD of a band's history, plus the floor. Infinity until there is enough history. */
	const thresholdOf = (b: number): number => {
		const count = histCount[b] ?? 0;
		if (count < MIN_HISTORY) return Number.POSITIVE_INFINITY;
		const base = b * FLUX_HISTORY;
		for (let i = 0; i < count; i++) scratch[i] = history[base + i] ?? 0;
		const median = medianOfScratch(count);
		for (let i = 0; i < count; i++) scratch[i] = Math.abs((history[base + i] ?? 0) - median);
		const mad = medianOfScratch(count);
		return median + THRESHOLD_K * 1.4826 * mad + MIN_FLUX;
	};

	const pushOnset = (timeUs: number, strength: number, band: BandId) => {
		let slot: OnsetEvent | undefined;
		if (queueCount < QUEUE_CAPACITY) {
			slot = queue[(queueStart + queueCount) % QUEUE_CAPACITY];
			queueCount++;
		} else {
			slot = queue[queueStart];
			queueStart = (queueStart + 1) % QUEUE_CAPACITY;
			dropped++;
		}
		if (!slot) return;
		slot.timeUs = timeUs;
		slot.strength = strength;
		slot.band = band;
		frame.onsetsThisFrame++;
	};

	const update = (nowUs: number, wallMs: number): LiveFrame => {
		if (disposed) return frame;
		const status = tap.status();
		if (status.kind !== 'live') {
			// No data: nothing carries over, so coming back does not fire on a stale spectrum.
			if (frame.hasData || frame.reason !== status.reason) {
				resetAdaptive();
				clearQueue();
			}
			setUnavailable(status.reason);
			return frame;
		}
		if (!Number.isFinite(nowUs) || !Number.isFinite(wallMs)) return frame;
		if (nowUs === lastNowUs && frame.hasData) return frame;
		const wave = tap.readWaveform();
		const hz = tap.binHz();
		if (!wave || !hz || !allocate(wave.length, hz * wave.length)) {
			setUnavailable('not-started');
			return frame;
		}

		// A jump back, or a long gap, is a discontinuity: the previous spectrum says nothing about this one.
		const gapUs = nowUs - lastNowUs;
		if (!Number.isNaN(lastNowUs) && (gapUs < 0 || gapUs > MAX_GAP_US)) {
			havePrev = false;
			gate1 = false;
			flux1.fill(0);
			flux2.fill(0);
			thr1.fill(Number.POSITIVE_INFINITY);
			lastOnsetUs.fill(Number.NEGATIVE_INFINITY);
		}
		const dtS = Number.isNaN(lastWallMs) ? 0 : Math.min(0.25, Math.max(0, (wallMs - lastWallMs) / 1000));
		lastNowUs = nowUs;
		lastWallMs = wallMs;

		frame.hasData = true;
		frame.reason = null;
		frame.timeUs = nowUs;
		frame.onsetsThisFrame = 0;

		// Time domain: RMS, peak, crest.
		let sumSq = 0;
		let peak = 0;
		for (let i = 0; i < size; i++) {
			const v = wave[i] ?? 0;
			sumSq += v * v;
			const a = v < 0 ? -v : v;
			if (a > peak) peak = a;
			re[i] = v * (win[i] ?? 0);
			im[i] = 0;
		}
		const rms = Math.sqrt(sumSq / size);
		frame.rms = rms;
		frame.peak = peak;

		// Reference level for "relative" silence: the loudest recent RMS, decaying slowly.
		refRms = Math.max(rms, refRms * (1 - REF_DECAY_PER_S * dtS));
		const absolute = rms < ABSOLUTE_SILENCE_RMS;
		const silent = absolute || (refRms > 0 && rms < refRms * RELATIVE_SILENCE_FRACTION);
		frame.silence = absolute ? 'absolute' : silent ? 'relative' : 'none';
		frame.crest = absolute ? null : peak / rms;

		fft();

		// Spectrum: amplitudes normalized so a full-scale sine reads about 1; compressed log for the flux.
		const half = size >> 1;
		const norm = 2 / coherentGain;
		let powerSum = 0;
		let weighted = 0;
		let logSum = 0;
		let logCount = 0;
		const binHz = sampleRate / size;
		for (let k = 1; k < half; k++) {
			const r = re[k] ?? 0;
			const i2 = im[k] ?? 0;
			const a = Math.sqrt(r * r + i2 * i2) * norm;
			amp[k] = a;
			const p = a * a;
			powerSum += p;
			weighted += p * k * binHz;
			logSum += Math.log(p + 1e-20);
			logCount++;
		}
		if (absolute || powerSum <= 0) {
			frame.centroidHz = null;
			frame.flatness = null;
		} else {
			frame.centroidHz = weighted / powerSum;
			// Geometric over arithmetic mean of power, in logs so it cannot underflow.
			const geo = logSum / logCount;
			const arith = Math.log(powerSum / logCount);
			frame.flatness = Math.min(1, Math.max(0, Math.exp(geo - arith)));
		}

		const gateOpen = rms >= ONSET_GATE_RMS && !silent;
		const lagUs = ((size / sampleRate) * 1e6 * ONSET_LAG_FRACTION) | 0;
		const decayAttack = dtS > 0 ? 1 - Math.exp(-dtS / LEVEL_ATTACK_S) : 1;
		const decayRelease = dtS > 0 ? 1 - Math.exp(-dtS / LEVEL_RELEASE_S) : 1;
		const quantStep = QUANTILE_RATE_PER_S * dtS;
		const warm = frames >= WARMUP_FRAMES;

		for (let b = 0; b < BAND_COUNT; b++) {
			const from = binFrom[b] ?? 0;
			const to = binTo[b] ?? 0;
			if (!frame.bandValid[b] || to <= from) {
				frame.level[b] = 0;
				frame.norm[b] = 0;
				continue;
			}
			let bandPower = 0;
			let fluxSum = 0;
			for (let k = from; k < to; k++) {
				const a = amp[k] ?? 0;
				bandPower += a * a;
				const l = Math.log1p(a * COMPRESS_GAIN);
				const d = l - (prevLog[k] ?? 0);
				if (havePrev && d > 0) fluxSum += d;
				prevLog[k] = l;
			}
			const flux = havePrev ? fluxSum / Math.sqrt(to - from) : 0;

			// Level: absolute (dBFS mapped to 0..1), smoothed by real time (fast attack, slower release).
			const db = bandPower > 1e-12 ? 10 * Math.log10(bandPower) : DB_FLOOR;
			const target = Math.min(1, Math.max(0, (db - DB_FLOOR) / -DB_FLOOR));
			const current = smoothLevel[b] ?? 0;
			const next = !haveLevels
				? target
				: current + (target - current) * (target > current ? decayAttack : decayRelease);
			smoothLevel[b] = next;
			frame.level[b] = next;

			// Robust range: running p5 / p95 by stochastic approximation; the span has a floor, so a steady quiet
			// signal does not blow up to 1 and nothing divides by zero.
			if (!haveLevels) {
				quantLo[b] = next;
				quantHi[b] = next;
			} else {
				const lo = quantLo[b] ?? next;
				const hi = quantHi[b] ?? next;
				quantLo[b] = lo + quantStep * (next > lo ? 0.05 : -0.95);
				quantHi[b] = hi + quantStep * (next > hi ? 0.95 : -0.05);
			}
			const lo = quantLo[b] ?? 0;
			const span = Math.max((quantHi[b] ?? 0) - lo, MIN_NORM_SPAN);
			frame.norm[b] = Math.min(1, Math.max(0, (next - lo) / span));

			// Onset: the previous frame's flux was a local peak over its adaptive threshold (one frame of delay buys
			// a real peak instead of "first frame over the line").
			const f1 = flux1[b] ?? 0;
			const f2 = flux2[b] ?? 0;
			const t1 = thr1[b] ?? Number.POSITIVE_INFINITY;
			if (warm && gate1 && havePrev && f1 > t1 && f1 >= f2 && f1 > flux) {
				const at = time1Us - lagUs;
				if (at - (lastOnsetUs[b] ?? Number.NEGATIVE_INFINITY) >= REFRACTORY_US) {
					lastOnsetUs[b] = at;
					const strength = Math.min(1, Math.max(0, 1 - t1 / f1));
					pushOnset(at < 0 ? 0 : Math.round(at), strength, BAND_IDS[b] ?? 'sub');
				}
			}

			// The threshold for the frame just read comes from the history before it.
			const threshold = thresholdOf(b);
			flux2[b] = f1;
			flux1[b] = flux;
			thr1[b] = threshold;
			if (havePrev) {
				const at = histHead[b] ?? 0;
				history[b * FLUX_HISTORY + at] = flux;
				histHead[b] = (at + 1) % FLUX_HISTORY;
				if ((histCount[b] ?? 0) < FLUX_HISTORY) histCount[b] = (histCount[b] ?? 0) + 1;
			}
		}
		time1Us = nowUs;
		gate1 = gateOpen;
		havePrev = true;
		haveLevels = true;
		frames++;
		frame.confidence = warm ? 'high' : 'low';
		return frame;
	};

	return {
		frame,
		update,
		drainOnsets(visit) {
			while (queueCount > 0) {
				const slot = queue[queueStart];
				queueStart = (queueStart + 1) % QUEUE_CAPACITY;
				queueCount--;
				if (slot) visit(slot);
			}
		},
		get droppedOnsets() {
			return dropped;
		},
		markDiscontinuity() {
			havePrev = false;
			gate1 = false;
			flux1.fill(0);
			flux2.fill(0);
			thr1.fill(Number.POSITIVE_INFINITY);
			lastOnsetUs.fill(Number.NEGATIVE_INFINITY);
			lastNowUs = Number.NaN;
			clearQueue();
		},
		dispose() {
			disposed = true;
			clearQueue();
			setUnavailable('not-started');
		}
	};
}

/**
 * The T02 `LiveFeatures` contract from a frame, or null without data. Allocates: for the panel and the adapter at a
 * low rate, not for the frame loop. Bass is the louder of sub and bass, and so on; `bassPeak` is an onset in sub or bass
 * in the last update (it is not a kick, and nobody has called it one).
 */
export function toLiveFeatures(frame: LiveFrame, positionSec: number, bassOnset: boolean): LiveFeatures | null {
	if (!frame.hasData) return null;
	const pick = (a: number, b: number) => Math.max(frame.level[a] ?? 0, frame.level[b] ?? 0);
	return {
		v: BETA_CONTRACT_VERSION,
		positionSec,
		bass: { value: pick(0, 1), confidence: frame.confidence },
		mid: { value: pick(2, 3), confidence: frame.confidence },
		treble: { value: pick(4, 5), confidence: frame.confidence },
		bassPeak: bassOnset
	};
}
