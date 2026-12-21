// What Automix learns about a song: where its sound starts and ends, how loud it is, its tempo and beats, where the bars
// begin, and its key. Plain signal processing with no dependencies (no Essentia, which is AGPL), and no network: it is
// given the decoded sound and returns numbers. Runs in a worker (automixWorker.ts).
//
// The beat tracker follows Ellis, "Beat Tracking by Dynamic Programming" (2007): an onset-strength curve, a tempo from
// its autocorrelation, then the beats that best fit that tempo and the onsets. Downbeats are the beats whose phase carries
// the most low-frequency (kick) energy. The key is the best match of the song's pitch classes to the Krumhansl-Kessler
// profiles.

export type Key = {
	/** 0 = C, 1 = C sharp ... 11 = B. */
	tonic: number;
	minor: boolean;
	/** 0 to 1: how far the best key stands out from the second best. */
	confidence: number;
};

/** Everything is in seconds. */
export type Analysis = {
	duration: number;
	/** Where the sound starts, after any silence. */
	firstAudible: number;
	/** Where the sound ends, before any silence. */
	lastAudible: number;
	/** How long the song takes to reach its usual loudness. */
	introLen: number;
	/** How long it spends fading out or quiet at the end. */
	outroLen: number;
	/** How loud the song is, in LUFS (ITU-R BS.1770, as measured by loudness meters; usually between -20 and -5). */
	lufs: number;
	/** The time of every beat, between the first and last sound. Empty if no steady beat was found. */
	beats: number[];
	/** How strong the onset is at each of those beats (1 is about the average attack): where it is low, the beat is a guess. */
	beatStrength: number[];
	bpm: number;
	/** 0 to 1: how clearly the song keeps a tempo. Below about 0.35 the beats can't be trusted. */
	tempoConfidence: number;
	/**
	 * The beat (an index into `beats`) where the song's first big section starts: the point where the music, after a
	 * quieter build or intro, comes in at its full weight (a drop). -1 if there is none in the first minute or two.
	 */
	dropBeat: number;
	/** How much louder, in dB, the four bars after the drop are than the four before. */
	dropRise: number;
	/** Which of the 4 beats in a bar is the first (a beat's index modulo 4), or -1 if that couldn't be told. */
	downbeat: number;
	/** Of the song's first and last half minute of sound. */
	keyIn: Key | null;
	keyOut: Key | null;
};

const FRAME = 1024;
const HOP = 256;
const SILENCE_STEP = 0.05;
/** How long a stretch, in steps, its loudness is judged over: a single note in a quiet ending is not the song going on. */
const STRETCH = 40;
/** How far under its usual loudness, in dB, a song has thinned out. */
const THIN = 5;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// ---------------------------------------------------------------- Fourier transform

const half = FRAME / 2;
const cosTable = new Float32Array(half);
const sinTable = new Float32Array(half);
const reverse = new Uint16Array(FRAME);
const hann = new Float32Array(FRAME);
for (let i = 0; i < half; i++) {
	cosTable[i] = Math.cos((2 * Math.PI * i) / FRAME);
	sinTable[i] = -Math.sin((2 * Math.PI * i) / FRAME);
}
for (let i = 0; i < FRAME; i++) {
	hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));
	let r = 0;
	for (let bit = 0; bit < 10; bit++) if (i & (1 << bit)) r |= 1 << (9 - bit);
	reverse[i] = r;
}

function fft(re: Float32Array, im: Float32Array) {
	for (let i = 0; i < FRAME; i++) {
		const j = reverse[i]!;
		if (j > i) {
			const a = re[i]!;
			re[i] = re[j]!;
			re[j] = a;
			const b = im[i]!;
			im[i] = im[j]!;
			im[j] = b;
		}
	}
	for (let size = 2; size <= FRAME; size <<= 1) {
		const step = FRAME / size;
		const halfSize = size >> 1;
		for (let start = 0; start < FRAME; start += size) {
			for (let k = 0, t = 0; k < halfSize; k++, t += step) {
				const a = start + k;
				const b = a + halfSize;
				const wr = cosTable[t]!;
				const wi = sinTable[t]!;
				const xr = re[b]! * wr - im[b]! * wi;
				const xi = re[b]! * wi + im[b]! * wr;
				re[b] = re[a]! - xr;
				im[b] = im[a]! - xi;
				re[a] = re[a]! + xr;
				im[a] = im[a]! + xi;
			}
		}
	}
}

// ---------------------------------------------------------------- loudness: where the sound is

function loudness(samples: Float32Array, sampleRate: number) {
	const size = Math.max(1, Math.round(sampleRate * SILENCE_STEP));
	const count = Math.floor(samples.length / size);
	const db = new Float32Array(count);
	for (let i = 0; i < count; i++) {
		let sum = 0;
		for (let s = i * size; s < (i + 1) * size; s++) sum += samples[s]! * samples[s]!;
		db[i] = 10 * Math.log10(sum / size + 1e-12);
	}
	const sorted = Float32Array.from(db).sort();
	const loud = sorted[Math.floor(sorted.length * 0.9)] ?? -20;
	// Quiet enough to be silence to a listener (a song's last reverb, or the noise floor of an old recording, sits at -55):
	// -50 dB or 36 dB under the song's body, whichever is higher, so what is heard as the end is where the song ends.
	const quiet = Math.max(-50, loud - 36);
	const average = (from: number, to: number) => {
		let sum = 0;
		for (let i = from; i < to; i++) sum += db[i]!;
		return sum / Math.max(1, to - from);
	};

	// Sound is a few steps in a row above the floor, so a click in silence doesn't count.
	const heard = (i: number) => i >= 0 && i + 3 <= count && average(i, i + 3) > quiet;
	let first = 0;
	while (first < count && !heard(first)) first++;
	let last = count - 1;
	while (last > first && !heard(last - 3)) last--;
	const duration = samples.length / sampleRate;
	if (first >= last) return { firstAudible: 0, lastAudible: duration, introLen: 0, outroLen: 0 };

	// Where the song reaches its usual loudness, and where it leaves it for good, by the power of whole stretches.
	const power = new Float64Array(count + 1);
	for (let i = 0; i < count; i++) power[i + 1] = power[i]! + 10 ** (db[i]! / 10);
	const stretch = (from: number, to: number) => (power[to]! - power[from]!) / Math.max(1, to - from);
	const stretches: number[] = [];
	for (let i = first; i + STRETCH <= last; i += 5) stretches.push(stretch(i, i + STRETCH));
	stretches.sort((x, y) => x - y);
	const full = (stretches[Math.floor(stretches.length * 0.9)] ?? 0) * 10 ** (-THIN / 10);
	// A stretch counts as loud when a small part of it (some 8 steps) is, so the edge itself is that much further in.
	const edge = 8;
	let settled = first;
	while (settled < last && stretch(Math.max(first, settled - STRETCH), settled + 1) < full) settled++;
	if (settled > first) settled = Math.max(first, settled - edge);
	let fading = last;
	while (fading > first && stretch(fading, Math.min(last + 1, fading + STRETCH)) < full) fading--;
	if (fading < last) fading = Math.min(last, fading + edge);

	return {
		firstAudible: Math.min(8, first * SILENCE_STEP),
		lastAudible: Math.min(duration, (last + 1) * SILENCE_STEP),
		introLen: Math.min(20, (settled - first) * SILENCE_STEP),
		outroLen: Math.min(20, (last - fading) * SILENCE_STEP)
	};
}

// ---------------------------------------------------------------- loudness: how loud the song is

/** A biquad filter from its coefficients, run over a signal, handing each filtered sample to `use`. */
function filtered(
	signal: Float32Array,
	[b0, b1, b2, a1, a2]: number[],
	[c0, c1, c2, d1, d2]: number[],
	use: (sample: number, index: number) => void
) {
	let x1 = 0;
	let x2 = 0;
	let y1 = 0;
	let y2 = 0;
	let u1 = 0;
	let u2 = 0;
	let v1 = 0;
	let v2 = 0;
	for (let i = 0; i < signal.length; i++) {
		const x = signal[i]!;
		const y = b0! * x + b1! * x1 + b2! * x2 - a1! * y1 - a2! * y2;
		x2 = x1;
		x1 = x;
		y2 = y1;
		y1 = y;
		const v = c0! * y + c1! * u1 + c2! * u2 - d1! * v1 - d2! * v2;
		u2 = u1;
		u1 = y;
		v2 = v1;
		v1 = v;
		use(v, i);
	}
}

/** The two filters of BS.1770's K-weighting (a high shelf, then a high pass), worked out for any sample rate. */
function kWeighting(sampleRate: number) {
	const shelf = () => {
		const gain = 3.999843853973347;
		const q = 0.7071752369554196;
		const w = (2 * Math.PI * 1681.974450955533) / sampleRate;
		const A = 10 ** (gain / 40);
		const alpha = Math.sin(w) / (2 * q);
		const cos = Math.cos(w);
		const root = 2 * Math.sqrt(A) * alpha;
		const a0 = A + 1 - (A - 1) * cos + root;
		return [
			(A * (A + 1 + (A - 1) * cos + root)) / a0,
			(-2 * A * (A - 1 + (A + 1) * cos)) / a0,
			(A * (A + 1 + (A - 1) * cos - root)) / a0,
			(2 * (A - 1 - (A + 1) * cos)) / a0,
			(A + 1 - (A - 1) * cos - root) / a0
		];
	};
	const highPass = () => {
		const q = 0.5003270373238773;
		const w = (2 * Math.PI * 38.13547087602444) / sampleRate;
		const alpha = Math.sin(w) / (2 * q);
		const cos = Math.cos(w);
		const a0 = 1 + alpha;
		return [(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0];
	};
	return [shelf(), highPass()] as const;
}

/**
 * The song's loudness as a loudness meter reports it (BS.1770-4 / EBU R128 integrated loudness): K-weighted, in 400 ms
 * blocks that overlap by 75%, ignoring silence and anything more than 10 LU under the rest. Channels are summed in power.
 */
function integratedLoudness(channels: Float32Array[], sampleRate: number) {
	const hop = Math.round(sampleRate * 0.1);
	const hops = Math.floor(channels[0]!.length / hop);
	if (hops < 4) return -23;
	const energy = new Float64Array(hops);
	const [shelf, high] = kWeighting(sampleRate);
	for (const channel of channels) {
		filtered(channel, shelf, high, (sample, index) => {
			const h = Math.floor(index / hop);
			if (h < hops) energy[h] = energy[h]! + sample * sample;
		});
	}

	const blocks: number[] = [];
	for (let h = 0; h + 4 <= hops; h++) {
		blocks.push((energy[h]! + energy[h + 1]! + energy[h + 2]! + energy[h + 3]!) / (hop * 4));
	}
	const decibels = (power: number) => -0.691 + 10 * Math.log10(power + 1e-12);
	const heard = blocks.filter((power) => decibels(power) > -70);
	if (heard.length === 0) return -70;
	const mean = (list: number[]) => list.reduce((sum, power) => sum + power, 0) / list.length;
	const relative = decibels(mean(heard)) - 10;
	const kept = heard.filter((power) => decibels(power) > relative);
	return decibels(mean(kept.length ? kept : heard));
}

// ---------------------------------------------------------------- spectrum: onsets and pitch classes

const BANDS = 16;
const LOW_TOP_BIN = 8; // about 170 Hz: the kick and the bass
const KEY_FROM_BIN = 5; // about 110 Hz: below it kicks, not notes, fill the bins
const KEY_TO_BIN = 97; // about 2.1 kHz

function spectrum(samples: Float32Array, sampleRate: number) {
	const frames = Math.max(0, Math.floor((samples.length - FRAME) / HOP) + 1);
	const onset = new Float32Array(frames);
	const kick = new Float32Array(frames);
	const seconds = Math.ceil(samples.length / sampleRate) + 1;
	const chroma = Array.from({ length: seconds }, () => new Float32Array(12));

	const edges: number[] = [];
	for (let b = 0; b <= BANDS; b++) edges.push(Math.round(2 * Math.pow(200, b / BANDS)));
	const pitchClass = new Int8Array(half);
	for (let k = KEY_FROM_BIN; k <= KEY_TO_BIN; k++) {
		const hz = (k * sampleRate) / FRAME;
		pitchClass[k] = (((Math.round(12 * Math.log2(hz / 440)) + 69) % 12) + 12) % 12;
	}

	const re = new Float32Array(FRAME);
	const im = new Float32Array(FRAME);
	const previous = new Float32Array(BANDS);
	let previousKick = 0;
	const scale = 4 / FRAME;

	for (let f = 0; f < frames; f++) {
		const offset = f * HOP;
		for (let i = 0; i < FRAME; i++) {
			re[i] = samples[offset + i]! * hann[i]!;
			im[i] = 0;
		}
		fft(re, im);

		let flux = 0;
		for (let b = 0; b < BANDS; b++) {
			let sum = 0;
			const from = edges[b]!;
			const to = Math.max(from + 1, edges[b + 1]!);
			for (let k = from; k < to; k++) sum += Math.hypot(re[k]!, im[k]!);
			const level = Math.log1p((sum / (to - from)) * scale * 400);
			const rise = level - previous[b]!;
			if (rise > 0 && f > 0) flux += rise;
			previous[b] = level;
		}
		onset[f] = flux;

		let low = 0;
		for (let k = 1; k <= LOW_TOP_BIN; k++) low += Math.hypot(re[k]!, im[k]!);
		const kickLevel = Math.log1p(low * scale * 400);
		kick[f] = f > 0 ? Math.max(0, kickLevel - previousKick) : 0;
		previousKick = kickLevel;

		const row = chroma[Math.min(seconds - 1, Math.floor((offset + half) / sampleRate))]!;
		for (let k = KEY_FROM_BIN; k <= KEY_TO_BIN; k++) {
			const magnitude = Math.hypot(re[k]!, im[k]!);
			row[pitchClass[k]!] = row[pitchClass[k]!]! + magnitude * magnitude;
		}
	}

	return { onset, kick, chroma, frameRate: sampleRate / HOP };
}

// ---------------------------------------------------------------- tempo and beats

/** The onset curve with its slow trend taken off and its spread made 1, so peaks stand out the same in any song. */
function normalise(onset: Float32Array, frameRate: number) {
	const n = onset.length;
	const out = new Float32Array(n);
	const window = Math.max(3, Math.round(frameRate));
	const prefix = new Float64Array(n + 1);
	for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + onset[i]!;
	let sum = 0;
	for (let i = 0; i < n; i++) {
		const from = Math.max(0, i - window);
		const to = Math.min(n, i + window + 1);
		out[i] = Math.max(0, onset[i]! - (prefix[to]! - prefix[from]!) / (to - from));
		sum += out[i]! * out[i]!;
	}
	const spread = Math.sqrt(sum / Math.max(1, n)) || 1;
	for (let i = 0; i < n; i++) out[i] = out[i]! / spread;
	return out;
}

function tempo(curve: Float32Array, frameRate: number) {
	const n = curve.length;
	const minLag = Math.floor((frameRate * 60) / 200);
	const maxLag = Math.ceil((frameRate * 60) / 60);
	const reach = maxLag * 2;
	if (n < reach * 4) return [];

	const auto = new Float32Array(reach + 2);
	for (let lag = minLag; lag <= reach + 1; lag++) {
		let sum = 0;
		for (let t = 0; t + lag < n; t++) sum += curve[t]! * curve[t + lag]!;
		auto[lag] = sum / (n - lag);
	}

	// Ellis' preference for tempi near 120 beats a minute, and credit for the multiples of a lag the song also repeats at.
	const centre = frameRate * 0.5;
	const prefer = (lag: number) => Math.exp(-0.5 * Math.pow(Math.log2(lag / centre) / 1.4, 2));
	const scores = new Float32Array(maxLag + 2);
	for (let lag = minLag; lag <= maxLag; lag++) scores[lag] = prefer(lag) * (auto[lag]! + 0.5 * auto[lag * 2]!);

	let mean = 0;
	for (let l = minLag; l <= maxLag; l++) mean += auto[l]!;
	mean /= maxLag - minLag + 1;

	// The several tempi the song might be in: the peaks of that score, best first, none within 8% of a better one.
	const peaks: number[] = [];
	for (let lag = minLag + 1; lag < maxLag; lag++) {
		if (scores[lag]! > scores[lag - 1]! && scores[lag]! >= scores[lag + 1]!) peaks.push(lag);
	}
	peaks.sort((x, y) => scores[y]! - scores[x]!);
	const chosen: number[] = [];
	for (const peak of peaks) {
		if (chosen.length < 4 && chosen.every((other) => Math.abs(peak / other - 1) > 0.08)) chosen.push(peak);
	}

	return chosen.map((best) => {
		// Between steps, by fitting a parabola through the peak.
		const a = auto[best - 1]!;
		const b = auto[best]!;
		const c = auto[best + 1]!;
		const bend = a - 2 * b + c;
		const lag = best + (bend < 0 ? clamp((0.5 * (a - c)) / bend, -0.5, 0.5) : 0);
		// How far the peak rises above a typical lag: steady music stands well out, music without a pulse hardly at all.
		const confidence = clamp((b - mean) / Math.max(b, 1e-6) / 0.55, 0, 1) * clamp(b / 0.25, 0, 1);
		return { lag, bpm: (frameRate * 60) / lag, confidence };
	});
}

/** Ellis' dynamic programme: the string of beats, a period apart, that together catch the most onset strength. */
function trackBeats(curve: Float32Array, period: number, tightness = 100) {
	const n = curve.length;
	const low = Math.max(1, Math.round(period / 2));
	const high = Math.max(low + 1, Math.round(period * 2));
	const penalty = new Float32Array(high + 1);
	for (let d = low; d <= high; d++) penalty[d] = tightness * Math.pow(Math.log(d / period), 2);

	const total = new Float32Array(n);
	const link = new Int32Array(n).fill(-1);
	for (let t = 0; t < n; t++) {
		let best = -Infinity;
		let from = -1;
		for (let d = low; d <= high && d <= t; d++) {
			const value = total[t - d]! - penalty[d]!;
			if (value > best) {
				best = value;
				from = t - d;
			}
		}
		if (from >= 0 && best > 0) {
			total[t] = curve[t]! + best;
			link[t] = from;
		} else {
			total[t] = curve[t]!;
		}
	}

	let end = n - 1;
	for (let t = Math.max(0, n - Math.round(period * 2)); t < n; t++) if (total[t]! > total[end]!) end = t;
	const frames: number[] = [];
	for (let t = end; t >= 0; t = link[t]!) {
		frames.push(t);
		if (link[t] === -1) break;
	}
	return frames.reverse();
}

/** Which of the four beats of a bar is the first: the one whose beats, every fourth, carry the most low-frequency attack. */
function findDownbeat(frames: number[], kick: Float32Array) {
	if (frames.length < 16) return -1;
	const totals = [0, 0, 0, 0];
	const counts = [0, 0, 0, 0];
	frames.forEach((frame, i) => {
		const from = Math.max(0, frame - 1);
		const to = Math.min(kick.length - 1, frame + 1);
		let top = 0;
		for (let f = from; f <= to; f++) top = Math.max(top, kick[f]!);
		totals[i % 4]! += top;
		counts[i % 4]!++;
	});
	const means = totals.map((total, phase) => total / Math.max(1, counts[phase]!));
	const best = means.indexOf(Math.max(...means));
	const others = (means.reduce((sum, value) => sum + value, 0) - means[best]!) / 3;
	// Kicks that are all alike carry nothing to tell the beats apart: better to say so than to guess. (The attack is
	// measured on a log scale, so even a clearly stronger first beat is only a few percent above the rest.)
	return means[best]! > others * 1.05 ? best : -1;
}

// ---------------------------------------------------------------- key

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(a: ArrayLike<number>, b: ArrayLike<number>) {
	let ma = 0;
	let mb = 0;
	for (let i = 0; i < 12; i++) {
		ma += a[i]!;
		mb += b[i]!;
	}
	ma /= 12;
	mb /= 12;
	let ab = 0;
	let aa = 0;
	let bb = 0;
	for (let i = 0; i < 12; i++) {
		ab += (a[i]! - ma) * (b[i]! - mb);
		aa += (a[i]! - ma) ** 2;
		bb += (b[i]! - mb) ** 2;
	}
	return ab / Math.sqrt(aa * bb || 1);
}

function keyOf(chroma: Float32Array[], from: number, to: number): Key | null {
	const total = new Float32Array(12);
	for (let s = Math.max(0, Math.floor(from)); s < Math.min(chroma.length, Math.ceil(to)); s++) {
		for (let i = 0; i < 12; i++) total[i] = total[i]! + chroma[s]![i]!;
	}
	if (total.every((value) => value === 0)) return null;

	const scores: { tonic: number; minor: boolean; score: number }[] = [];
	for (let tonic = 0; tonic < 12; tonic++) {
		for (const minor of [false, true]) {
			const profile = (minor ? MINOR : MAJOR).map((_, i, all) => all[(i - tonic + 12) % 12]!);
			scores.push({ tonic, minor, score: correlation(total, profile) });
		}
	}
	scores.sort((a, b) => b.score - a.score);
	const [best, second] = scores as [(typeof scores)[number], (typeof scores)[number]];
	return {
		tonic: best.tonic,
		minor: best.minor,
		confidence: clamp((best.score - second.score) / 0.12, 0, 1)
	};
}

// ---------------------------------------------------------------- structure: where the song's first drop is

/**
 * The first point, after a build or an intro, where the music comes in at its full weight: where the loudness of the next
 * four bars is well above that of the four before, and as loud as the song's body. DJs (and Spotify's Mix) bring the next
 * song in on that point rather than at its very start, which is often a long, thin intro.
 */
function findDrop(samples: Float32Array, sampleRate: number, beats: number[], firstAudible: number, duration: number) {
	const step = 0.1;
	const size = Math.round(sampleRate * step);
	const count = Math.floor(samples.length / size);
	const power = new Float64Array(count);
	for (let i = 0; i < count; i++) {
		let sum = 0;
		for (let k = i * size; k < (i + 1) * size; k++) sum += samples[k]! * samples[k]!;
		power[i] = sum / size;
	}
	const sorted = Float64Array.from(power).sort();
	const body = 10 * Math.log10((sorted[Math.floor(count * 0.9)] ?? 1e-9) + 1e-12);
	const level = (from: number, to: number) => {
		const a = Math.max(0, Math.floor(from / step));
		const b = Math.min(count, Math.ceil(to / step));
		let sum = 0;
		for (let i = a; i < b; i++) sum += power[i]!;
		return 10 * Math.log10(sum / Math.max(1, b - a) + 1e-12);
	};

	const limit = Math.min(120, duration * 0.6);
	let best = { index: -1, rise: 0 };
	let found = false;
	for (let i = 4; i + 8 < beats.length; i++) {
		const time = beats[i]!;
		if (time < firstAudible + 6) continue;
		if (time > limit) break;
		const bars = beats[i + 4]! - time;
		const rise = level(time, time + 4 * bars) - level(time - 4 * bars, time);
		const weight = level(time, time + 4 * bars);
		const drops = rise >= 4 && weight >= body - 4;
		if (drops) {
			// The first of them, at the beat where the rise is greatest (it peaks exactly on the boundary).
			found = true;
			if (rise > best.rise) best = { index: i, rise };
		} else if (found) {
			break;
		}
	}
	return best;
}

// ---------------------------------------------------------------- the whole analysis

/** `channels` is the song, one array of samples per channel, at `sampleRate`. */
export function analyse(channels: Float32Array[], sampleRate: number): Analysis {
	const samples = new Float32Array(channels[0]!.length);
	for (const channel of channels) {
		for (let i = 0; i < samples.length; i++) samples[i] = samples[i]! + channel[i]! / channels.length;
	}
	const duration = samples.length / sampleRate;
	const sound = loudness(samples, sampleRate);
	const result: Analysis = {
		duration,
		...sound,
		lufs: integratedLoudness(channels, sampleRate),
		beats: [],
		beatStrength: [],
		bpm: 0,
		tempoConfidence: 0,
		downbeat: -1,
		dropBeat: -1,
		dropRise: 0,
		keyIn: null,
		keyOut: null
	};

	const { onset, kick, chroma, frameRate } = spectrum(samples, sampleRate);
	result.keyIn = keyOf(chroma, sound.firstAudible, sound.firstAudible + 30);
	result.keyOut = keyOf(chroma, sound.lastAudible - 30, sound.lastAudible);

	const curve = normalise(onset, frameRate);
	const candidates = tempo(curve, frameRate);
	if (candidates.length === 0) return result;

	const peak = (frame: number) => {
		let top = 0;
		for (let i = frame - 2; i <= frame + 2; i++) top = Math.max(top, curve[i] ?? 0);
		return top;
	};
	/** How strong the onsets are on the beats, and how strong between them as a share of that. */
	const between = (list: number[]) => {
		let onBeat = 0;
		let offBeat = 0;
		for (let i = 0; i + 1 < list.length; i++) {
			onBeat += peak(list[i]!);
			offBeat += peak(Math.round((list[i]! + list[i + 1]!) / 2));
		}
		const n = Math.max(1, list.length - 1);
		return { onBeat: onBeat / n, ratio: onBeat > 0 ? offBeat / onBeat : 1 };
	};

	// The onsets that stand out, to hold each tempo's beats against: a right tempo has a beat at nearly every one of them
	// (recall) and an onset at nearly every beat (precision). A tempo that is a polyrhythm of the right one (two thirds,
	// say) is precise but misses a third of the onsets, one twice as fast misses nothing but lands on silence half the time.
	const strong: number[] = [];
	for (let f = 2; f < curve.length - 2; f++) {
		if (curve[f]! > 1 && curve[f]! >= curve[f - 1]! && curve[f]! > curve[f + 1]!) strong.push(f);
	}
	const fitOf = (list: number[]) => {
		if (list.length < 16 || strong.length === 0) return 0;
		let hit = 0;
		let covered = 0;
		let at = 0;
		for (const onset of strong) {
			while (at + 1 < list.length && list[at + 1]! <= onset) at++;
			const near = Math.min(Math.abs(list[at]! - onset), Math.abs((list[at + 1] ?? Infinity) - onset));
			if (near <= 2) covered++;
		}
		for (const frame of list) if (peak(frame) > 1) hit++;
		const precision = hit / list.length;
		const recall = covered / strong.length;
		return precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
	};

	// Each tempo the song might be in is tried, and the one whose beats fit best is kept. (The autocorrelation alone can
	// settle on a polyrhythm of the real tempo.)
	let found = candidates[0]!;
	let frames: number[] = [];
	let bestFit = -Infinity;
	for (const candidate of candidates) {
		const tried = trackBeats(curve, candidate.lag);
		if (tried.length < 16) continue;
		const fit = fitOf(tried) * (0.5 + 0.5 * candidate.confidence);
		if (fit > bestFit) {
			bestFit = fit;
			found = candidate;
			frames = tried;
		}
	}
	if (frames.length === 0) return result;
	let bpm = found.bpm;

	// One octave out is the usual mistake: a song at 150 found at 75 (every other beat), or the other way about. The
	// onsets between the beats say which: where they are nearly as strong as on the beats, the real beat is the faster one.
	if (bpm < 95 && frames.length > 16 && between(frames).ratio > 0.65) {
		const doubled: number[] = [];
		frames.forEach((frame, i) => {
			doubled.push(frame);
			const next = frames[i + 1];
			if (next !== undefined) doubled.push(Math.round((frame + next) / 2));
		});
		frames = doubled;
		bpm *= 2;
	} else if (bpm > 180 && frames.length > 16) {
		const strength = [0, 0];
		frames.forEach((frame, i) => {
			strength[i % 2] = strength[i % 2]! + peak(frame);
		});
		frames = frames.filter((_, i) => i % 2 === (strength[1]! > strength[0]! ? 1 : 0));
		bpm /= 2;
	}

	const toTime = (frame: number) => (frame * HOP + FRAME / 2) / sampleRate;
	const inside = frames.filter(
		(frame) => toTime(frame) >= sound.firstAudible - 0.05 && toTime(frame) <= sound.lastAudible + 0.05
	);

	// How far to trust it: beats that stand out from what lies between them, and a steady spacing.
	const gaps = inside.slice(1).map((frame, i) => frame - inside[i]!);
	const typical = [...gaps].sort((x, y) => x - y)[Math.floor(gaps.length / 2)] ?? 1;
	const steady = gaps.filter((gap) => Math.abs(gap / typical - 1) < 0.05).length / Math.max(1, gaps.length);
	const standsOut = clamp(1 / Math.max(between(inside).ratio, 0.01) - 1, 0, 1);
	const trust = found.confidence * (0.6 * standsOut + 0.4 * clamp((steady - 0.5) / 0.35, 0, 1));

	result.beats = inside.map(toTime);
	result.beatStrength = inside.map(peak);
	result.bpm = bpm;
	result.tempoConfidence = inside.length >= 16 ? trust : 0;
	result.downbeat = findDownbeat(inside, kick);
	const drop = findDrop(samples, sampleRate, result.beats, sound.firstAudible, duration);
	result.dropBeat = drop.index;
	result.dropRise = drop.rise;
	return result;
}
