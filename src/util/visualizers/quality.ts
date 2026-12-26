// Keeps the frames coming. When they arrive late for a good while the look is drawn with fewer pixels, and if even that is
// not enough it stops glowing. A step that makes no difference (the browser itself is held to 30 a second, say) is undone,
// and no more are tried.

const SCALES = [1, 0.8, 0.65, 0.5];
/** Frames looked at before deciding anything. */
const WINDOW = 90;
/** Slower than this (seconds a frame, about 48 a second) counts as late. */
const LATE = 0.021;

export class Quality {
	private level = 0;
	private count = -WINDOW;
	private total = 0;
	private before = 0;
	private settled = false;

	/** The share of the pixels, along each side, to draw. */
	get scale() {
		return SCALES[Math.min(this.level, SCALES.length - 1)]!;
	}

	get glow() {
		return this.level < SCALES.length;
	}

	/** To be told of every frame; says whether `scale` has changed. */
	frame(dt: number) {
		if (this.settled) return false;
		// The first ones are the page still loading, and a long gap is the page having been out of sight.
		if (++this.count <= 0 || dt >= 0.1) return false;
		this.total += dt;
		if (this.count < WINDOW) return false;
		const average = this.total / this.count;
		this.count = 0;
		this.total = 0;
		const was = this.scale;
		if (this.before > 0 && average > this.before * 0.93) {
			this.level--;
			this.settled = true;
		} else if (average > LATE && this.level < SCALES.length) {
			this.before = average;
			this.level++;
		} else this.before = 0;
		return this.scale !== was;
	}
}
