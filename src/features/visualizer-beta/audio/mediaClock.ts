// Where the song is at the moment a frame is shown, in whole microseconds. The player's element (`currentTime`) is the
// master; this only smooths between its readings, which come in steps and a little late. requestAnimationFrame draws, it
// never decides the time.
//
// - An anchor `{media position, performance time, rate}` is kept and moved forward only while `playing`.
// - Each reading pulls the anchor toward the element's time by a small part of the difference, never more than a quarter
//   of the time gone by, so the shown time never runs backward and never leaps while playing.
// - A difference bigger than `hardResetMs` is not smoothed: the clock jumps to the element and counts an `epoch`, the
//   same as a discontinuity (consumers restart their cursors on either).
// - Paused, buffering, ended or idle: the time is the element's, frozen.
// - Seek, track change, repeat and rate change come as a new `discontinuityId` from the adapter: the anchor restarts.
//
// Calibration: POSITIVE = the visuals come EARLIER. With +40 ms, the frame shown at a moment is the one for 40 ms later in
// the song, so a visual hit appears 40 ms before its sound. Range ±250 ms; anything else is clamped (NaN is 0).
//
// Output latency (ms from the audio context to the speakers, see `AudioTap.outputLatencyMs`, which uses
// `AudioContext.getOutputTimestamp()` when it is valid) is optional and 0 by default: the song element does not play
// through that context, and its `currentTime` may already allow for the device's delay. Whether to pass it is to be
// measured on real devices; it is not assumed here.

import type { PlaybackSnapshot } from '../core/types';

/** The parts of a snapshot the clock needs. A mutable object of this shape can be reused frame after frame. */
export type ClockInput = Pick<PlaybackSnapshot, 'positionSec' | 'rate' | 'state' | 'discontinuityId'>;

export const CALIBRATION_LIMIT_MS = 250;

export const clampCalibrationMs = (ms: number): number =>
	Number.isFinite(ms) ? Math.min(CALIBRATION_LIMIT_MS, Math.max(-CALIBRATION_LIMIT_MS, ms)) : 0;

export interface MediaClockOptions {
	/** A difference from the element above this (ms) is jumped to, not smoothed. Default 200. */
	readonly hardResetMs?: number;
	/** The part of the difference taken on each reading. Default 0.1. */
	readonly gain?: number;
	/** The most a reading can speed up or slow down the time shown, as a part of the time gone by. Default 0.25. */
	readonly slew?: number;
}

const toUs = (seconds: number): number => (Number.isFinite(seconds) && seconds > 0 ? seconds * 1e6 : 0);

export class MediaClock {
	private readonly hardResetUs: number;
	private readonly gain: number;
	private readonly slew: number;
	private anchored = false;
	private anchorUs = 0;
	private anchorPerfMs = 0;
	private rate = 1;
	private discontinuityId = 0;
	private wasPlaying = false;
	private resets = 0;

	constructor(options: MediaClockOptions = {}) {
		this.hardResetUs = (options.hardResetMs ?? 200) * 1000;
		this.gain = options.gain ?? 0.1;
		this.slew = options.slew ?? 0.25;
	}

	/** Goes up each time the clock restarts from the element: a discontinuity, or a difference too big to smooth. */
	get epoch(): number {
		return this.resets;
	}

	/**
	 * The song's position for a frame shown at `perfNowMs` (performance.now() time base), in whole microseconds, never
	 * negative and never NaN. `calibrationMs`: positive = visuals earlier, clamped to ±250.
	 */
	estimateMediaAtDisplayUs(perfNowMs: number, snapshot: ClockInput, calibrationMs = 0, outputLatencyMs = 0): number {
		const measuredUs = toUs(snapshot.positionSec);
		const rate = Number.isFinite(snapshot.rate) && snapshot.rate > 0 ? snapshot.rate : 1;
		const perf = Number.isFinite(perfNowMs) ? perfNowMs : this.anchorPerfMs;
		const playing = snapshot.state === 'playing';

		if (!this.anchored || snapshot.discontinuityId !== this.discontinuityId || rate !== this.rate) {
			this.restart(measuredUs, perf);
			this.discontinuityId = snapshot.discontinuityId;
			this.rate = rate;
		} else if (!playing || !this.wasPlaying) {
			// Frozen, or just starting again from where it froze.
			this.anchor(measuredUs, perf);
		} else {
			const elapsedMs = perf - this.anchorPerfMs;
			if (elapsedMs < 0) {
				this.restart(measuredUs, perf);
			} else {
				const advanceUs = elapsedMs * 1000 * rate;
				const predictedUs = this.anchorUs + advanceUs;
				const errorUs = measuredUs - predictedUs;
				if (Math.abs(errorUs) > this.hardResetUs) {
					this.restart(measuredUs, perf);
				} else {
					const limit = advanceUs * this.slew;
					const correction = Math.min(limit, Math.max(-limit, errorUs * this.gain));
					this.anchor(predictedUs + correction, perf);
				}
			}
		}
		this.wasPlaying = playing;

		const latencyUs = Number.isFinite(outputLatencyMs) && outputLatencyMs > 0 ? outputLatencyMs * 1000 : 0;
		const shown = this.anchorUs - latencyUs + clampCalibrationMs(calibrationMs) * 1000;
		return shown > 0 ? Math.round(shown) : 0;
	}

	/** Forgets everything; the next estimate starts from the element. */
	reset(): void {
		this.anchored = false;
		this.wasPlaying = false;
	}

	private anchor(us: number, perfMs: number) {
		this.anchorUs = us;
		this.anchorPerfMs = perfMs;
		this.anchored = true;
	}

	private restart(us: number, perfMs: number) {
		this.anchor(us, perfMs);
		this.resets++;
	}
}
