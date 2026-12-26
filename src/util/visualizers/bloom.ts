// The light that spills from what is bright. The picture is made small, twice, and laid large and soft behind itself: the
// shrinking and stretching are the blur, so it costs the same few copies whatever is drawn. It has a canvas of its own under
// the look's, a quarter of the size, which leaves the look itself sharp.

/** Below this many pixels browsers move a canvas off the graphics card, and copying to it becomes slow. */
const LEAST = 20000;

export class Bloom {
	private out: CanvasRenderingContext2D | null;
	private a: CanvasRenderingContext2D | null = null;
	private b: CanvasRenderingContext2D | null = null;
	private empty = true;
	private skip = false;

	constructor(private readonly canvas: HTMLCanvasElement) {
		this.out = canvas.getContext('2d');
	}

	/** `width` and `height` are the look's canvas's, in pixels of its own. */
	resize(width: number, height: number) {
		const scale = Math.max(0.25, Math.min(1, Math.sqrt(LEAST / Math.max(1, width * height))));
		const w = Math.max(1, Math.round(width * scale));
		const h = Math.max(1, Math.round(height * scale));
		this.a ??= document.createElement('canvas').getContext('2d');
		this.b ??= document.createElement('canvas').getContext('2d');
		for (const canvas of [this.canvas, this.a?.canvas, this.b?.canvas]) {
			if (!canvas || (canvas.width === w && canvas.height === h)) continue;
			canvas.width = w;
			canvas.height = h;
		}
		this.empty = true;
	}

	clear() {
		if (this.empty) return;
		this.out?.clearRect(0, 0, this.canvas.width, this.canvas.height);
		this.empty = true;
	}

	/** Lays the light of `source` in this canvas, as strong as `amount` (1 is usual). */
	spill(source: HTMLCanvasElement, amount: number) {
		const { out, a, b } = this;
		if (!out || !a || !b) return;
		if (amount <= 0.01) return this.clear();
		// Every other frame: light this soft can lag by one without anyone seeing it.
		this.skip = !this.skip;
		if (this.skip && !this.empty) return;
		const { width: w, height: h } = this.canvas;
		const copy = (to: CanvasRenderingContext2D, from: CanvasRenderingContext2D, size: number, next: number) => {
			to.globalCompositeOperation = 'copy';
			to.drawImage(from.canvas, 0, 0, w * size, h * size, 0, 0, w * next, h * next);
		};
		a.globalCompositeOperation = 'copy';
		a.imageSmoothingQuality = 'medium';
		a.drawImage(source, 0, 0, w, h);
		copy(b, a, 1, 0.4);
		copy(a, b, 0.4, 0.15);
		// `b` is now less than half and `a` a seventh: one close round things, the other a wide wash.
		out.clearRect(0, 0, w, h);
		out.imageSmoothingQuality = 'high';
		out.globalCompositeOperation = 'lighter';
		const lay = (from: CanvasRenderingContext2D, size: number, strength: number) => {
			for (let left = strength; left > 0.01; left -= 1) {
				out.globalAlpha = Math.min(1, left);
				out.drawImage(from.canvas, 0, 0, w * size, h * size, 0, 0, w, h);
			}
		};
		lay(b, 0.4, amount * 0.45);
		lay(a, 0.15, amount);
		out.globalAlpha = 1;
		this.empty = false;
	}
}
