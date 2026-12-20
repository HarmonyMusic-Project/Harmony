/**
 * A fixed-size ring of numbers. Its storage is made once, in the constructor; pushing and reading never allocate, so it
 * can live in the frame loop. Values that are not finite are refused rather than stored, so a mean is never NaN.
 */
export class FeatureRingBuffer {
	private readonly data: Float64Array;
	/** Index of the oldest value. */
	private start = 0;
	private count = 0;

	constructor(capacity: number) {
		if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError('capacity must be a positive integer');
		this.data = new Float64Array(capacity);
	}

	get capacity(): number {
		return this.data.length;
	}

	get size(): number {
		return this.count;
	}

	/** Adds a value, dropping the oldest when full. False (and nothing stored) when the value is not finite. */
	push(value: number): boolean {
		if (!Number.isFinite(value)) return false;
		const capacity = this.data.length;
		if (this.count < capacity) {
			this.data[(this.start + this.count) % capacity] = value;
			this.count++;
		} else {
			this.data[this.start] = value;
			this.start = (this.start + 1) % capacity;
		}
		return true;
	}

	/** The value `back` steps before the newest (0 is the newest), or null when there is none. */
	recent(back = 0): number | null {
		if (!Number.isInteger(back) || back < 0 || back >= this.count) return null;
		return this.data[(this.start + this.count - 1 - back) % this.data.length] ?? null;
	}

	/** The mean of what is stored, or null when empty. */
	mean(): number | null {
		if (this.count === 0) return null;
		let sum = 0;
		for (let i = 0; i < this.count; i++) sum += this.data[(this.start + i) % this.data.length] ?? 0;
		return sum / this.count;
	}

	/** The largest stored value, or null when empty. */
	max(): number | null {
		if (this.count === 0) return null;
		let best = Number.NEGATIVE_INFINITY;
		for (let i = 0; i < this.count; i++) {
			const value = this.data[(this.start + i) % this.data.length] ?? Number.NEGATIVE_INFINITY;
			if (value > best) best = value;
		}
		return best;
	}

	clear(): void {
		this.start = 0;
		this.count = 0;
	}
}
