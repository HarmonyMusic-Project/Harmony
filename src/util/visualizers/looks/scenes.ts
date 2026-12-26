// The looks that are places or matter: hills, skies, fire, storms, light shows.

import { BANDS } from '../analyser';
import {
	TAU,
	XS,
	YS,
	across,
	beam,
	choice,
	clamp,
	curve,
	ease,
	folded,
	glow,
	keep,
	level,
	loop,
	range,
	slice,
	toggle
} from '../draw';
import type { Frame, Look } from '../types';

type Range = { far: Float32Array; farther: Float32Array };

// Ridges one behind another, each slower and hazier than the one in front, under a light that swells with the bass.
export const mountain: Look = {
	id: 'mountain',
	label: 'Mountains',
	options: [
		range('layers', 'Layers', 3, 1, 3, 1),
		range('height', 'Height', 1, 0.4, 1.4, 0.05),
		choice('edge', 'From', 'bottom', [
			['bottom', 'The bottom'],
			['top', 'The top']
		])
	],
	cover: false,
	create: (): Range => ({ far: new Float32Array(BANDS), farther: new Float32Array(BANDS) }),
	draw(f, state: Range) {
		const { ctx, w, h, u, bands, bass, beat, t, dt, o } = f;
		if (o.edge === 'top') {
			ctx.translate(0, h);
			ctx.scale(1, -1);
		}
		// The ones behind follow the ones in front, late.
		for (let i = 0; i < BANDS; i++) {
			state.far[i] = ease(state.far[i]!, bands[i]!, 5, dt);
			state.farther[i] = ease(state.farther[i]!, state.far[i]!, 2.5, dt);
		}
		glow(f, 'haze', w * 0.5, h * 0.42, u * (0.5 + bass * 0.15), 0.5, 0.35 + beat * 0.15);
		glow(f, 'dot', w * 0.5, h * 0.36, u * (0.13 + bass * 0.03), 0.5, 0.85);
		const points = 72;
		const ridge = (from: Float32Array, base: number, tall: number, seed: number, pos: number, solid: number) => {
			for (let i = 0; i < points; i++) {
				const k = i / (points - 1);
				// The lows in the middle of the first, and further along in the others, so they don't line up.
				const loud = level(from, folded(k * 0.5 + seed * 0.21)) ** 1.7;
				const at = k * 1.3 + seed * 1.7 + t * 0.012 * (3 - seed);
				const land = Math.sin(at * 5) * 0.5 + Math.sin(at * 11.3) * 0.3 + Math.sin(at * 27) * 0.11;
				XS[i] = k * w;
				YS[i] = h * base - loud * h * tall * o.height - land * h * 0.075 * o.height;
			}
			ctx.beginPath();
			curve(ctx, points);
			ctx.lineTo(w, h);
			ctx.lineTo(0, h);
			ctx.closePath();
			// Dark enough to hide what is behind, and lit from above.
			const paint = ctx.createLinearGradient(0, h * (base - tall * o.height), 0, h);
			paint.addColorStop(0, f.blend(pos, solid, -16));
			paint.addColorStop(0.3, f.blend(pos, solid, -36));
			paint.addColorStop(0.65, f.blend(pos, solid, -52));
			paint.addColorStop(1, f.blend(pos, solid, -60));
			ctx.fillStyle = paint;
			ctx.fill();
			ctx.beginPath();
			curve(ctx, points);
			ctx.strokeStyle = f.blend(pos, 0.95, 18);
			ctx.lineWidth = 2;
			ctx.stroke();
		};
		if (o.layers >= 3) {
			ridge(state.farther, 0.68, 0.42, 2, 0.75, 0.8);
			// Mist in the valley.
			glow(f, 'haze', w * 0.3, h * 0.72, u * 0.45, 0.6, 0.22);
		}
		if (o.layers >= 2) {
			ridge(state.far, 0.8, 0.44, 1, 0.45, 0.92);
			glow(f, 'haze', w * 0.72, h * 0.86, u * 0.45, 0.3, 0.2);
		}
		ridge(bands, 0.94, 0.46, 0, 0.12, 0.97);
	}
};

/** A smaller picture, for what is soft or made pixel by pixel; drawn large it costs a fraction and looks smoother. */
type Layer = { canvas: HTMLCanvasElement | null; image: ImageData | null };
function layerOf(state: Layer, width: number, height: number) {
	state.canvas ??= document.createElement('canvas');
	if (state.canvas.width !== width || state.canvas.height !== height) {
		state.canvas.width = width;
		state.canvas.height = height;
		state.image = null;
	}
	return state.canvas.getContext('2d');
}

// Curtains of light hanging in the sky: fine rays, bright along the lower edge, rippling with their part of the sound.
export const aurora: Look = {
	id: 'aurora',
	label: 'Aurora',
	glow: 0.6,
	options: [
		range('ribbons', 'Ribbons', 5, 2, 8, 1),
		range('height', 'Height', 1, 0.5, 2, 0.05),
		range('wave', 'Waviness', 1, 0, 2.2, 0.05)
	],
	rotatable: true,
	cover: false,
	create: (): Layer => ({ canvas: null, image: null }),
	draw(f, state: Layer) {
		const { ctx, w, h, bands, bass, t, flow, o } = f;
		const width = Math.round(clamp(w / 5, 180, 300));
		const height = Math.round(clamp(h / 3, 120, 260));
		const layer = layerOf(state, width, height);
		if (!layer || !state.canvas) return;
		layer.globalCompositeOperation = 'source-over';
		layer.clearRect(0, 0, width, height);
		layer.globalCompositeOperation = 'lighter';
		const step = 2;
		for (let r = 0; r < o.ribbons; r++) {
			const part = r / (o.ribbons - 1);
			const loud = slice(bands, r, o.ribbons);
			for (let x = 0; x < width; x += step) {
				const k = x / width;
				const fold =
					Math.sin(k * (4.2 + r * 0.6) + flow * (0.32 + r * 0.05) + r * 1.9) * 0.085 +
					Math.sin(k * 10.5 - flow * 0.45 + r * 2.7) * 0.035 * (1 + loud);
				const foot = height * (0.46 + part * 0.27 + fold * o.wave);
				// The rays: three ripples of different widths, drifting along the curtain.
				const ray =
					0.5 +
					0.22 * Math.sin(k * 61 + r * 11 + t * 0.7) +
					0.16 * Math.sin(k * 143 - t * 1.1 + r * 5) +
					0.12 * Math.sin(k * 23 + t * 0.5 + r);
				const here = level(bands, clamp((r + k) / o.ribbons));
				const tall = height * (0.2 + loud * 0.3 + here * 0.18 + bass * 0.06) * o.height * (0.6 + ray * 0.7);
				const edge = Math.min(1, k * 6, (1 - k) * 6);
				layer.globalAlpha = clamp((0.1 + here * 0.42 + loud * 0.2) * (0.35 + ray * 1.1) * (0.35 + edge * 0.65));
				f.palette.light(layer, 'veil', clamp(part * 0.75 + k * 0.25), x, foot - tall, step, tall);
			}
		}
		layer.globalAlpha = 1;
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(state.canvas, 0, 0, w, h);
	}
};

type Road = { offset: number; stars: Float32Array };

// An old-style sunset over a grid that runs away to the horizon, with the sound as the mountains on it.
export const synthwave: Look = {
	id: 'synthwave',
	label: 'Synthwave',
	options: [
		range('horizon', 'Horizon', 0.52, 0.35, 0.7, 0.01),
		range('lines', 'Floor lines', 12, 6, 20, 1),
		toggle('sun', 'Sun', true),
		toggle('mountains', 'Mountains', true),
		toggle('grid', 'Floor grid', true)
	],
	cover: false,
	create: (): Road => ({ offset: 0, stars: Float32Array.from({ length: 70 * 3 }, () => Math.random()) }),
	draw(f, state: Road) {
		const { ctx, w, h, u, bands, bass, treble, beat, energy, t, dt, o } = f;
		const horizon = h * o.horizon;
		const cx = w / 2;
		state.offset = (state.offset + dt * (0.5 + energy * 2.4)) % 1;
		for (let i = 0; i < state.stars.length; i += 3) {
			const twinkle = 0.3 + 0.35 * Math.sin(t * (1 + state.stars[i + 2]! * 2) + i) + treble * 0.6;
			const y = state.stars[i + 1]! ** 1.5 * horizon * 0.9;
			glow(f, 'dot', state.stars[i]! * w, y, 1.5 + state.stars[i + 2]! * 3.5, 0.5, twinkle);
		}
		const radius = u * (0.22 + bass * 0.025 + beat * 0.012);
		const sunY = horizon - radius * 0.42;
		if (o.sun) {
			glow(f, 'haze', cx, sunY, radius * 2.3, 0.1, 0.4 + beat * 0.2);
			// Bands of it, thinner towards the bottom, with the sky seen between.
			const paint = ctx.createLinearGradient(0, sunY - radius, 0, horizon);
			paint.addColorStop(0, f.color(1, 1, 24));
			paint.addColorStop(0.55, f.blend(0.25, 1, 6));
			paint.addColorStop(1, f.color(0, 1, 0));
			ctx.save();
			ctx.beginPath();
			ctx.rect(0, 0, w, sunY);
			for (let i = 0; i < 6; i++) {
				const gap = radius * (0.012 + i * 0.007);
				ctx.rect(0, sunY + i * radius * 0.07 + gap, w, radius * 0.07 - gap);
			}
			ctx.clip();
			ctx.fillStyle = paint;
			ctx.beginPath();
			ctx.arc(cx, sunY, radius, 0, TAU);
			ctx.fill();
			ctx.restore();
		}
		if (o.mountains) {
			// Two ranges: the bands from the middle outwards, low in front of the sun and higher at the sides.
			for (const [scale, seed, back] of [
				[1.25, 3, true],
				[0.85, 0, false]
			] as const) {
				ctx.beginPath();
				ctx.moveTo(0, horizon);
				const count = 44;
				for (let i = 0; i <= count; i++) {
					const side = Math.abs(i / count - 0.5) * 2;
					const loud = level(bands, side * 0.8 + (back ? 0.12 : 0));
					// Sharp, not smooth: every other point is a dip.
					const jag = (i + seed) % 2 ? 0.62 : 1;
					ctx.lineTo((i / count) * w, horizon - (0.05 + loud) * h * 0.4 * scale * jag * (0.12 + side * 0.95));
				}
				ctx.lineTo(w, horizon);
				ctx.closePath();
				ctx.fillStyle = f.color(2, 0.96, back ? -40 : -50);
				ctx.fill();
				ctx.strokeStyle = f.color(2, back ? 0.45 : 1, back ? 0 : 14);
				ctx.lineWidth = back ? 1.2 : 1.8;
				ctx.stroke();
			}
		}
		const deep = h - horizon;
		const ground = ctx.createLinearGradient(0, horizon, 0, h);
		ground.addColorStop(0, f.color(0, 0.26 + beat * 0.15, -20));
		ground.addColorStop(0.5, f.color(1, 0.22, -40));
		ground.addColorStop(1, f.color(1, 0.1, -48));
		ctx.fillStyle = ground;
		ctx.fillRect(0, horizon, w, deep);
		if (o.grid) {
			// The lines across come from far away, bunched together, and spread as they near.
			for (let i = 0; i < o.lines; i++) {
				const away = o.lines - i - state.offset;
				const y = horizon + (deep * 1.1) / (1 + away * 0.62);
				const near = (y - horizon) / deep;
				ctx.fillStyle = f.color(0, clamp(0.12 + near * 0.9 + beat * 0.15), 10);
				ctx.fillRect(0, y, w, 0.8 + near * 2.2);
			}
			const fade = ctx.createLinearGradient(0, horizon, 0, h);
			fade.addColorStop(0, f.color(0, 0.1, 8));
			fade.addColorStop(0.3, f.color(0, 0.5, 8));
			fade.addColorStop(1, f.color(0, 0.85, 10));
			ctx.beginPath();
			const lanes = Math.ceil(w / deep) * 5;
			for (let i = -lanes; i <= lanes; i++) {
				ctx.moveTo(cx + i * deep * 0.055, horizon);
				ctx.lineTo(cx + i * deep * 0.52, h);
			}
			ctx.strokeStyle = fade;
			ctx.lineWidth = 1.5;
			ctx.stroke();
		}
		// The line of light where the sky meets the floor.
		ctx.fillStyle = f.color(0, 0.9, 24);
		ctx.fillRect(0, horizon - 1, w, 2);
		glow(f, 'haze', cx, horizon, u * 0.3, 0.1, 0.2 + bass * 0.25);
	}
};

// The field the blobs are found in: how much of one there is at each point of a grid, and the lines where it is enough.
const GRID = 72;
type Field = { values: Float32Array; next: Int32Array; x: Float32Array; y: Float32Array; drops: Float32Array };
const ENOUGH = 0.5;

/** Traces the edge of everything in the field over `ENOUGH`, as smooth closed lines. */
function trace(path: Path2D, field: Field, cols: number, rows: number, cell: number) {
	const { values, next, x, y } = field;
	const stride = cols + 1;
	const total = stride * (rows + 1);
	next.fill(-1, 0, total * 2);
	// An edge of the grid is known by its first corner; the ones that go down come after all those that go across.
	const cross = (edge: number, a: number, b: number) => {
		const k = (ENOUGH - values[a]!) / (values[b]! - values[a]!);
		x[edge] = ((a % stride) - 1 + (b - a === 1 ? k : 0)) * cell;
		y[edge] = (Math.floor(a / stride) - 1 + (b - a === 1 ? 0 : k)) * cell;
		return edge;
	};
	for (let row = 0; row < rows; row++) {
		for (let col = 0; col < cols; col++) {
			const a = row * stride + col;
			const b = a + 1;
			const d = a + stride;
			const c = d + 1;
			const kind =
				(values[a]! > ENOUGH ? 8 : 0) |
				(values[b]! > ENOUGH ? 4 : 0) |
				(values[c]! > ENOUGH ? 2 : 0) |
				(values[d]! > ENOUGH ? 1 : 0);
			if (kind === 0 || kind === 15) continue;
			const top = () => cross(a, a, b);
			const bottom = () => cross(d, d, c);
			const left = () => cross(total + a, a, d);
			const right = () => cross(total + b, b, c);
			// Always with the blob on the same hand, so the pieces follow on from one another.
			if (kind === 1) next[left()] = bottom();
			else if (kind === 2) next[bottom()] = right();
			else if (kind === 3) next[left()] = right();
			else if (kind === 4) next[right()] = top();
			else if (kind === 5) {
				next[left()] = bottom();
				next[right()] = top();
			} else if (kind === 6) next[bottom()] = top();
			else if (kind === 7) next[left()] = top();
			else if (kind === 8) next[top()] = left();
			else if (kind === 9) next[top()] = bottom();
			else if (kind === 10) {
				next[top()] = left();
				next[bottom()] = right();
			} else if (kind === 11) next[top()] = right();
			else if (kind === 12) next[right()] = left();
			else if (kind === 13) next[right()] = bottom();
			else next[bottom()] = left();
		}
	}
	// Every line closes, so following one always comes back to where it began.
	for (let start = 0; start < total * 2; start++) {
		let n = 0;
		for (let edge = start; next[edge]! >= 0; n++) {
			if (n < XS.length) {
				XS[n] = x[edge]!;
				YS[n] = y[edge]!;
			}
			const to = next[edge]!;
			next[edge] = -1;
			edge = to;
		}
		loop(path, Math.min(n, XS.length));
	}
}

// Drops of coloured liquid that drift about, swell with the part of the sound that is theirs, and run into one another.
export const blobs: Look = {
	id: 'blobs',
	label: 'Blobs',
	options: [
		range('count', 'Blobs', 7, 3, 12, 1),
		range('size', 'Size', 1, 0.5, 2, 0.05),
		range('drift', 'Drift', 1, 0.2, 2.5, 0.05)
	],
	cover: true,
	create: (): Field => {
		const nodes = (GRID + 3) * (GRID + 3);
		return {
			values: new Float32Array(nodes),
			next: new Int32Array(nodes * 2),
			x: new Float32Array(nodes * 2),
			y: new Float32Array(nodes * 2),
			drops: new Float32Array(13 * 3)
		};
	},
	draw(f, state: Field) {
		const { ctx, w, h, u, core, bands, bass, beat, flow, o } = f;
		const cell = Math.max(w, h) / GRID;
		// A row and a column more all round, always empty, so the edge closes outside the screen.
		const cols = Math.ceil(w / cell) + 2;
		const rows = Math.ceil(h / cell) + 2;
		const stride = cols + 1;
		const { values } = state;
		const placed = state.drops;
		values.fill(0, 0, stride * (rows + 1));
		const { count } = o;
		const drops = count + 1;
		for (let i = 0; i < drops; i++) {
			// The last is round the cover, for the others to run into.
			const middle = i === count;
			const loud = middle ? bass : slice(bands, i, count);
			const time = flow * 0.62 * o.drift;
			const x = w / 2 + (middle ? 0 : Math.sin(time * (0.5 + i * 0.07) + i * 1.9) * w * 0.36);
			const y = h / 2 + (middle ? 0 : Math.cos(time * (0.62 + i * 0.05) + i * 2.4) * h * 0.33);
			const r = middle
				? core * (1.12 + bass * 0.16 + beat * 0.06)
				: u * (0.055 + loud * 0.13 + beat * 0.01) * o.size;
			placed.set([x, y, r], i * 3);
			const reach = r * 1.85;
			const gx = x / cell + 1;
			const gy = y / cell + 1;
			const far = reach / cell;
			for (let row = Math.max(1, Math.ceil(gy - far)); row <= Math.min(rows - 1, gy + far); row++)
				for (let col = Math.max(1, Math.ceil(gx - far)); col <= Math.min(cols - 1, gx + far); col++) {
					const away = 1 - ((col - gx) ** 2 + (row - gy) ** 2) / (far * far);
					if (away > 0) values[row * stride + col]! += away * away;
				}
		}
		const edge = new Path2D();
		trace(edge, state, cols, rows, cell);
		ctx.save();
		ctx.clip(edge);
		// Each brings its colour, and they mix where they meet.
		ctx.fillStyle = f.color(1, 0.55, -22);
		ctx.fillRect(0, 0, w, h);
		for (let i = 0; i < drops; i++) {
			const x = placed[i * 3]!;
			const y = placed[i * 3 + 1]!;
			const r = placed[i * 3 + 2]!;
			const pos = i === count ? 0.5 : i / Math.max(1, count - 1);
			glow(f, 'haze', x, y, r * 2.3, pos, 0.95);
			// Lit from above, on one side.
			glow(f, 'haze', x - r * 0.3, y - r * 0.38, r * 0.9, pos, 0.7);
		}
		ctx.restore();
		ctx.strokeStyle = across(f, 0, w, 0.95, 20);
		ctx.lineWidth = 2;
		ctx.stroke(edge);
	}
};

// Beams of light fanning out and sweeping through haze, each lit by a part of the sound.
export const lasers: Look = {
	id: 'lasers',
	label: 'Lasers',
	glow: 0.6,
	options: [
		range('beams', 'Beams', 18, 6, 40, 2),
		range('spread', 'Spread', 1.05, 0.4, 1.6, 0.05),
		range('width', 'Width', 1, 0.4, 3, 0.05),
		toggle('sweep', 'Sweep', true),
		choice('origin', 'From', 'bottom', [
			['bottom', 'The bottom'],
			['top', 'The top'],
			['center', 'The middle']
		])
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, u, bands, bass, beat, flow, o } = f;
		const { beams } = o;
		const far = Math.hypot(w, h);
		const x = w / 2;
		const y = o.origin === 'top' ? 0 : o.origin === 'center' ? h / 2 : h;
		const down = o.origin === 'top' ? 1 : -1;
		ctx.globalCompositeOperation = 'lighter';
		for (let i = 0; i < beams; i++) {
			const loud = slice(bands, i, beams);
			const k = i / (beams - 1);
			const angleAt = (time: number) => {
				const sweep = o.sweep ? Math.sin(time * 0.62) * 0.22 + Math.sin(time * 0.37 + i * 0.4) * 0.07 : 0;
				return o.origin === 'center'
					? (i / beams) * TAU + sweep
					: (down * Math.PI) / 2 + (k - 0.5) * 2 * o.spread + sweep * (i % 2 ? 1 : -1);
			};
			const lit = 0.16 + loud ** 1.5 * 1.35;
			const length = far * (0.45 + loud * 0.75);
			const angle = angleAt(flow * 1.2);
			// The haze it lights, then where it was a moment ago, then the beam itself.
			beam(f, x, y, angle, length, u * (0.05 + bass * 0.05) * o.width, k, lit * 0.5);
			beam(f, x, y, angleAt(flow * 1.2 - 0.09), length * 0.94, u * 0.014 * o.width, k, lit * 0.35);
			beam(f, x, y, angle, length, u * 0.022 * o.width, k, lit);
			beam(f, x, y, angle, length * 1.1, u * 0.009 * o.width, k, lit * 1.2);
		}
		glow(f, 'haze', x, y, u * (0.2 + bass * 0.15 + beat * 0.08), 0.5, 0.6);
	}
};

type Bolt = { lines: { points: Float32Array; width: number }[]; age: number; pos: number; foot: number };
type Storm = { bolts: Bolt[]; next: number };

/** A jagged line between two points, by moving the middle sideways again and again. */
function jagged(x0: number, y0: number, x1: number, y1: number, sway: number, depth: number) {
	const n = 2 ** depth;
	const points = new Float32Array((n + 1) * 2);
	points.set([x0, y0]);
	points.set([x1, y1], n * 2);
	let offset = sway;
	for (let step = n; step > 1; step /= 2) {
		for (let i = step / 2; i < n; i += step) {
			const a = (i - step / 2) * 2;
			const b = (i + step / 2) * 2;
			points[i * 2] = (points[a]! + points[b]!) / 2 + (Math.random() - 0.5) * offset;
			points[i * 2 + 1] = (points[a + 1]! + points[b + 1]!) / 2 + (Math.random() - 0.5) * offset * 0.3;
		}
		offset *= 0.54;
	}
	return points;
}

function strike(w: number, h: number): Bolt {
	const x = w * (0.12 + Math.random() * 0.76);
	const foot = x + (Math.random() - 0.5) * w * 0.24;
	const main = jagged(x, -10, foot, h * 0.92, w * 0.2, 7);
	const lines = [{ points: main, width: 1 }];
	const branches = 3 + Math.floor(Math.random() * 4);
	for (let i = 0; i < branches; i++) {
		const at = Math.floor((0.15 + Math.random() * 0.6) * 128) * 2;
		const length = h * (0.14 + Math.random() * 0.24);
		const side = Math.random() < 0.5 ? -1 : 1;
		const bx = main[at]!;
		const by = main[at + 1]!;
		const reach = side * length * (0.4 + Math.random() * 0.7);
		lines.push({
			points: jagged(bx, by, bx + reach, by + length, length * 0.4, 5),
			width: 0.3 + Math.random() * 0.25
		});
	}
	return { lines, age: 0, pos: Math.random(), foot };
}

// A storm: forked lightning on each beat, that lights the clouds and flickers out.
export const lightning: Look = {
	id: 'lightning',
	label: 'Lightning',
	options: [
		range('interval', 'Bolt every', 2.2, 0.8, 5, 0.1),
		range('thickness', 'Thickness', 1, 0.4, 3, 0.05),
		toggle('branches', 'Branches', true),
		toggle('flash', 'Sky flash', true),
		toggle('idle', 'Bolts without a beat', true)
	],
	cover: true,
	create: (): Storm => ({ bolts: [], next: 0 }),
	draw(f, state: Storm) {
		const { ctx, w, h, u, bands, dt, hit, t, playing, beat, flow, o } = f;
		if (hit || (o.idle && playing && t - state.next > o.interval)) {
			if (state.bolts.length > 4) state.bolts.shift();
			state.bolts.push(strike(w, h));
			state.next = t;
		}
		// The clouds: wide banks that roll along the top one over another, each lit by its part of the sound.
		for (let i = 0; i < 12; i++) {
			const loud = slice(bands, i, 12);
			const x = (((i * 0.37 + flow * 0.012 * (1 + (i % 3))) % 1.5) - 0.25) * w;
			const lit = 0.07 + loud * 0.2 + (o.flash ? beat * 0.16 : 0);
			const wide = w * (0.34 + (i % 4) * 0.08);
			const tall = h * (0.16 + (i % 5) * 0.07);
			ctx.globalAlpha = Math.min(1, lit);
			f.palette.light(ctx, 'haze', (i % 5) / 4, x - wide, -tall, wide * 2, tall * 2);
		}
		ctx.globalAlpha = 1;
		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		for (const bolt of state.bolts) {
			bolt.age += dt * 2.1;
			if (bolt.age >= 1) continue;
			// It comes down quickly, then goes out in flickers.
			const drawn = Math.min(1, bolt.age * 14 + 0.25);
			const flicker = bolt.age > 0.12 ? 0.72 + 0.28 * Math.sin(bolt.age * 58) : 1;
			const alpha = (1 - bolt.age) ** 1.3 * flicker;
			if (o.flash) glow(f, 'haze', bolt.lines[0]!.points[0]!, 0, u * 0.7, bolt.pos, alpha * 0.4);
			for (const { points, width } of bolt.lines) {
				if (width < 1 && (!o.branches || drawn < 1)) continue;
				const n = Math.ceil((points.length / 2) * drawn);
				ctx.beginPath();
				ctx.moveTo(points[0]!, points[1]!);
				for (let i = 1; i < n; i++) ctx.lineTo(points[i * 2]!, points[i * 2 + 1]!);
				ctx.strokeStyle = f.blend(bolt.pos, alpha * 0.16);
				ctx.lineWidth = 15 * width * o.thickness;
				ctx.stroke();
				ctx.strokeStyle = f.blend(bolt.pos, alpha * 0.55, 10);
				ctx.lineWidth = 5.5 * width * o.thickness;
				ctx.stroke();
				ctx.strokeStyle = f.blend(bolt.pos, alpha, 42);
				ctx.lineWidth = 2.2 * width * o.thickness;
				ctx.stroke();
			}
			if (drawn >= 1) glow(f, 'haze', bolt.foot, h * 0.92, u * 0.16, bolt.pos, alpha * 0.8);
		}
		keep(state.bolts, (bolt) => bolt.age < 1);
	}
};

// The size the fire is worked out at.
const FIRE_W = 208;
const FIRE_H = 112;
const NOISE = 128;
type Fire = Layer & { noise: Float32Array; rise: number };

/** Clouds of random values that repeat without a seam, from several sizes of grain. */
function clouds() {
	const out = new Float32Array(NOISE * NOISE);
	for (let grid = 8, weight = 0.5; grid <= 64; grid *= 2, weight /= 2) {
		const grain = Float32Array.from({ length: grid * grid }, () => Math.random());
		for (let y = 0; y < NOISE; y++) {
			for (let x = 0; x < NOISE; x++) {
				const gx = (x / NOISE) * grid;
				const gy = (y / NOISE) * grid;
				const x0 = Math.floor(gx);
				const y0 = Math.floor(gy);
				const kx = gx - x0;
				const ky = gy - y0;
				const sx = kx * kx * (3 - 2 * kx);
				const sy = ky * ky * (3 - 2 * ky);
				const at = (i: number, j: number) => grain[(j % grid) * grid + (i % grid)]!;
				const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
				const low = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
				out[y * NOISE + x]! += (top + (low - top) * sy) * weight;
			}
		}
	}
	return out;
}

// A fire along the bottom that reaches up where the sound is loud, licking and breaking off at the tips.
export const flames: Look = {
	id: 'flames',
	label: 'Flames',
	glow: 0.8,
	options: [
		range('columns', 'Flames', 40, 16, 80, 2),
		range('height', 'Height', 1, 0.5, 1.5, 0.05),
		range('sway', 'Sway', 1, 0, 2.5, 0.05),
		range('layers', 'Layers', 2, 1, 3, 1),
		choice('edge', 'From', 'bottom', [
			['bottom', 'The bottom'],
			['top', 'The top']
		])
	],
	cover: false,
	create: (): Fire => ({ canvas: null, image: null, noise: clouds(), rise: 0 }),
	draw(f, state: Fire) {
		const { ctx, w, h, bands, bass, beat, energy, t, dt, o } = f;
		const layer = layerOf(state, FIRE_W, FIRE_H);
		if (!layer || !state.canvas) return;
		state.image ??= layer.createImageData(FIRE_W, FIRE_H);
		const pixels = new Uint32Array(state.image.data.buffer);
		const ramp = f.palette.ramp();
		const { noise } = state;
		const mask = NOISE - 1;
		state.rise += dt * (42 + energy * 70 + beat * 20);
		// How tall the fire is along the screen: tongues, as many as asked for, over the bands.
		for (let x = 0; x < FIRE_W; x++) {
			const k = x / (FIRE_W - 1);
			const tongue = 0.5 + 0.5 * Math.sin(k * o.columns * Math.PI + Math.sin(t * 1.3 + k * 9) * 1.6);
			XS[x] = (0.13 + level(bands, k) * 0.72 + bass * 0.05 + beat * 0.03) * o.height * (0.66 + tongue * 0.42);
		}
		const grain = o.columns / 26;
		const rough = 0.75 + o.layers * 0.3;
		for (let y = 0; y < FIRE_H; y++) {
			const up = 1 - y / FIRE_H;
			// It leans more the higher it is.
			const lean = Math.sin(t * 1.7 + up * 5) * up * 9 * o.sway;
			const slow = ((y * 0.8 + state.rise * 0.55) & mask) * NOISE;
			const quick = ((y * 1.7 + state.rise * 1.3) & mask) * NOISE;
			for (let x = 0; x < FIRE_W; x++) {
				const at = x + lean;
				const drift = noise[slow + ((at * grain * 0.7) & mask)]! - 0.47;
				const side = clamp(Math.round(at + drift * 26 * o.sway * up), 0, FIRE_W - 1);
				const lick = noise[quick + ((at * grain * 1.5 + 40) & mask)]! - 0.47;
				const part = up / XS[side]!;
				// Whole at the foot, and torn by the noise towards the tips.
				const heat = 1.05 - part + (drift * 1.5 + lick * 1.3) * rough * Math.min(1, part * 1.6);
				pixels[y * FIRE_W + x] = heat <= 0 ? 0 : ramp[Math.min(255, (heat * 232) | 0)]!;
			}
		}
		layer.putImageData(state.image, 0, 0);
		if (o.edge === 'top') {
			ctx.translate(0, h);
			ctx.scale(1, -1);
		}
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(state.canvas, 0, 0, w, h);
		// Sparks that go up with it.
		for (let i = 0; i < 26; i++) {
			const life = (t * (0.16 + (i % 5) * 0.035) + i * 0.377) % 1;
			const k = (i * 0.618 + Math.sin(t * 0.8 + i) * 0.012) % 1;
			const x = k * w + Math.sin(life * 9 + i * 2) * w * 0.012 * o.sway;
			const y = h * (0.95 - life * (0.45 + level(bands, k) * 0.6));
			glow(f, 'dot', x, y, 2 + (i % 4), 0.9, (1 - life) * Math.min(1, life * 6) * (0.3 + level(bands, k)));
		}
	}
};

// Every cell of the comb belongs to one of these steps outwards; all those of a step are lit alike.
const STEPS = 40;
type Comb = { key: string; cells: number[][]; waves: number[] };

function comb(f: Frame, size: number): number[][] {
	const { w, h, o } = f;
	const cells: number[][] = Array.from({ length: STEPS }, () => []);
	const reach = Math.hypot(w / 2, h / 2);
	const down = size * Math.sqrt(3);
	for (let col = 0; col * size * 1.5 < w + size; col++) {
		for (let row = 0; row * down < h + down; row++) {
			const x = col * size * 1.5;
			const y = row * down + (col % 2 ? down / 2 : 0);
			const far =
				o.from === 'left'
					? x / w
					: o.from === 'bottom'
						? (h - y) / h
						: Math.hypot(x - w / 2, y - h / 2) / reach;
			// Not quite in order, or it would look like rings.
			const loose = clamp(far + (Math.random() - 0.5) * 0.09);
			cells[Math.min(STEPS - 1, Math.floor(loose * STEPS))]!.push(x, y);
		}
	}
	return cells;
}

// A honeycomb that lights up from the middle outwards, the low pitches first, with a wave running through it on the beat.
export const hive: Look = {
	id: 'hive',
	label: 'Hive',
	options: [
		range('cells', 'Cells across', 11, 6, 20, 1),
		choice('from', 'Spreads from', 'center', [
			['center', 'The middle'],
			['left', 'The left'],
			['bottom', 'The bottom']
		]),
		toggle('fill', 'Fill', true),
		toggle('outline', 'Outline', true)
	],
	cover: true,
	create: (): Comb => ({ key: '', cells: [], waves: [] }),
	draw(f, state: Comb) {
		const { ctx, w, h, u, bands, hit, dt, o } = f;
		const size = Math.max(16, u / o.cells);
		const key = `${w},${h},${size},${o.from}`;
		if (state.key !== key) {
			state.key = key;
			state.cells = comb(f, size);
		}
		if (hit && state.waves.length < 6) state.waves.push(0);
		for (let i = 0; i < state.waves.length; i++) state.waves[i]! += dt * 1.1;
		keep(state.waves, (at) => at < 1.2);
		// One at a time: small whole shapes are what a graphics card is quickest at.
		const hexagon = (x: number, y: number, r: number) => {
			const half = r * 0.866;
			ctx.beginPath();
			ctx.moveTo(x + r, y);
			ctx.lineTo(x + r * 0.5, y + half);
			ctx.lineTo(x - r * 0.5, y + half);
			ctx.lineTo(x - r, y);
			ctx.lineTo(x - r * 0.5, y - half);
			ctx.lineTo(x + r * 0.5, y - half);
			ctx.closePath();
		};
		ctx.lineJoin = 'round';
		for (let step = 0; step < STEPS; step++) {
			const list = state.cells[step]!;
			if (list.length === 0) continue;
			const k = step / (STEPS - 1);
			let lit = level(bands, k * 0.85) ** 1.8;
			for (const at of state.waves) lit += Math.exp(-(((at - k) / 0.06) ** 2)) * 0.45 * (1.1 - at);
			lit = clamp(lit);
			const cells = (r: number, paint: 'fill' | 'stroke') => {
				for (let i = 0; i < list.length; i += 2) {
					hexagon(list[i]!, list[i + 1]!, r);
					ctx[paint]();
				}
			};
			if (o.fill) {
				// Dark cells keep a trace of colour; lit ones have a brighter heart.
				ctx.fillStyle = f.blend(k, 0.05 + lit * 0.62, lit * 8 - 6);
				cells(size * (0.9 - lit * 0.05), 'fill');
				if (lit > 0.12) {
					ctx.fillStyle = f.blend(k, lit * 0.75, 12 + lit * 14);
					cells(size * (0.3 + lit * 0.32), 'fill');
				}
			}
			if (o.outline) {
				ctx.strokeStyle = f.blend(k, 0.14 + lit * 0.86, lit * 18);
				ctx.lineWidth = 1 + lit * 1.4;
				cells(size * 0.92, 'stroke');
			}
		}
	}
};
