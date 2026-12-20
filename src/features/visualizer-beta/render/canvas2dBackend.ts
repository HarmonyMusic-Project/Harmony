import { BACKGROUND, MAX_LUMA, SEED_STRIDE, createSeeds, particlePosition } from './fixedScene';
import type { FrameBackend, SceneFrame } from './types';

export interface Canvas2dSurface {
	getContext(id: string): unknown;
}

export interface Canvas2dContext {
	fillStyle: string | CanvasGradient | CanvasPattern;
	fillRect(x: number, y: number, w: number, h: number): void;
}

const TONES = 4;
const toColor = (level: number, tone: number): string => {
	const v = Math.round(255 * MAX_LUMA * level);
	return `rgb(${Math.round(v * (0.55 + 0.15 * tone))},${Math.round(v * 0.8)},${v})`;
};
const COLORS = Array.from({ length: TONES }, (_, i) => toColor(0.75, i));

/** The fallback: small squares in four colours, drawn in four batches. Position maths is shared with the shader. */
export function createCanvas2dBackend(canvas: Canvas2dSurface, maxParticles: number): FrameBackend {
	const ctx = canvas.getContext('2d') as Canvas2dContext | null;
	if (!ctx) throw new Error('No 2D context');
	const seeds = createSeeds(maxParticles);
	const pos = new Float32Array(2);
	const toneOf = new Uint8Array(maxParticles);
	for (let i = 0; i < maxParticles; i++)
		toneOf[i] = Math.min(TONES - 1, Math.floor((seeds[i * SEED_STRIDE + 3] ?? 0) * TONES));
	let count = maxParticles;
	let width = 1;
	let height = 1;
	let ratio = 1;
	const background = `rgb(${Math.round(255 * BACKGROUND)},${Math.round(255 * BACKGROUND)},${Math.round(255 * BACKGROUND * 1.3)})`;

	return {
		kind: 'canvas2d',
		resize(w, h, pixelRatio) {
			width = Math.max(1, w);
			height = Math.max(1, h);
			ratio = pixelRatio > 0 ? pixelRatio : 1;
		},
		setParticleCount(n) {
			count = Math.max(0, Math.min(maxParticles, Math.floor(n)));
		},
		draw(frame: SceneFrame) {
			ctx.fillStyle = background;
			ctx.fillRect(0, 0, width, height);
			const halfW = width * 0.5;
			const halfH = height * 0.5;
			for (let tone = 0; tone < TONES; tone++) {
				ctx.fillStyle = COLORS[tone] ?? '#fff';
				for (let i = 0; i < count; i++) {
					if (toneOf[i] !== tone) continue;
					particlePosition(seeds, i, frame.timeSec, pos);
					const size = (1.5 + 2.5 * (seeds[i * SEED_STRIDE + 3] ?? 0)) * ratio;
					ctx.fillRect(
						halfW + (pos[0] ?? 0) * halfW - size / 2,
						halfH - (pos[1] ?? 0) * halfH - size / 2,
						size,
						size
					);
				}
			}
		},
		suspend() {},
		restore: () => true,
		dispose() {}
	};
}
