// The "bliss point": keeps the equalizer's bars where they look best, whatever the song or its mastering.
//
// The browser's own byte spectrum stops at -30 dB, which a loud master passes in every bass bin, so the bars sat at full
// height all the time. This works from the true level in decibels instead, and does what a mastering engineer would:
//  1. Tilt: music falls about 3 dB for each octave, so the highs are lifted and the bass held back to the same footing.
//  2. Balance: each band slowly learns how loud it usually is, and is nudged halfway towards the average, so one band
//     that is always loud (or always quiet) doesn't pin or flatten its bars.
//  3. Reference: a slow follower of how loud the spectrum is now (its 75th percentile), quick to rise and slow to fall. The
//     bars are measured from it, so a loud track and a quiet one, or a loud chorus after a soft verse, look the same size.
//  4. Window: the reference sits at `TARGET` of the height, with `RANGE` dB across the whole bar, so the usual level is a
//     bit over half and a hit reaches higher without arriving at the top.
//  5. Soft knee: past `KNEE` the curve bends towards 1 and never flattens abruptly, so peaks are rounded rather than clipped.

/** The decibels across the full height of a bar. */
const RANGE = 40;
/** Where the usual loudness sits, as a fraction of the height. */
const TARGET = 0.6;
/** Above this fraction the curve bends towards the top instead of going straight to it. */
const KNEE = 0.76;
/** Decibels the spectrum is lifted for each octave above 1 kHz (and lowered below it). */
const TILT = 3;
/** The reference can't go lower than this, so noise isn't blown up in a quiet passage, nor higher than this. */
const REF_MIN = -75;
const REF_MAX = -10;
/** Under this the spectrum is silence: nothing is measured and nothing is shown. */
const SILENCE = -95;
/** How far, in decibels, a band may be nudged by balancing. */
const BALANCE_LIMIT = 10;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export class BlissPoint {
	private readonly tilt: Float32Array;
	private readonly mean: Float32Array;
	private readonly scratch: Float32Array;
	private ref = -45;
	private learned = false;

	/** `hz` is the middle frequency of each band. */
	constructor(hz: ArrayLike<number>) {
		this.tilt = Float32Array.from(hz, (f) => TILT * Math.log2(Math.max(20, f) / 1000));
		this.mean = new Float32Array(hz.length);
		this.scratch = new Float32Array(hz.length);
	}

	/** The reference level now, in decibels. */
	get reference() {
		return this.ref;
	}

	/** Forgets what it has learned, for a new song. */
	reset() {
		this.ref = -45;
		this.learned = false;
	}

	/**
	 * `db` is each band's level in decibels (about -100 for nothing to 0 for full scale); `out` gets 0 to 1 for each.
	 * `frames` is the time since the last call in 60ths of a second, `boost` the listener's sensitivity in decibels.
	 * Returns false when there is only silence.
	 */
	process(db: ArrayLike<number>, out: Float32Array, frames = 1, boost = 0): boolean {
		const n = this.tilt.length;
		let loudest = -Infinity;
		for (let i = 0; i < n; i++) {
			const level = Math.max(-120, db[i] ?? -120);
			this.scratch[i] = level + this.tilt[i]!;
			// Compared to the true level, before the tilt, which only moves the whole spectrum.
			if (level > loudest) loudest = level;
		}
		if (loudest < SILENCE) {
			out.fill(0);
			return false;
		}

		// What each band is usually at, slowly (about 15 seconds), starting from where it is.
		const learn = 1 - 0.999 ** frames;
		let average = 0;
		for (let i = 0; i < n; i++) {
			this.mean[i] = this.learned ? this.mean[i]! + (this.scratch[i]! - this.mean[i]!) * learn : this.scratch[i]!;
			average += this.mean[i]!;
		}
		this.learned = true;
		average /= n;

		// The spectrum's loudness now: its 75th percentile once balanced.
		const balanced = out;
		for (let i = 0; i < n; i++) {
			balanced[i] = this.scratch[i]! + clamp(0.5 * (average - this.mean[i]!), -BALANCE_LIMIT, BALANCE_LIMIT);
		}
		const sorted = Float32Array.from(balanced).sort();
		const p75 = sorted[Math.floor((n - 1) * 0.75)]!;

		// Quick to rise, so a sudden loud part doesn't pin the bars; slow to fall (about 4 seconds), so the quiet after it shows.
		const rate = p75 > this.ref ? 1 - 0.7 ** frames : 1 - 0.996 ** frames;
		this.ref = clamp(this.ref + (p75 - this.ref) * rate, REF_MIN, REF_MAX);

		const lift = TARGET + boost / RANGE;
		for (let i = 0; i < n; i++) {
			const x = (balanced[i]! - this.ref) / RANGE + lift;
			const y = x < KNEE ? x : KNEE + (1 - KNEE) * Math.tanh((x - KNEE) / (1 - KNEE));
			out[i] = clamp(y, 0, 1) ** 1.15;
		}
		return true;
	}
}
