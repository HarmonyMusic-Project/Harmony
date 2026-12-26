// The looks that go round the middle, most of them round the cover.

import { WAVE } from '../analyser';
import {
	TAU,
	XS,
	YS,
	beam,
	blob,
	choice,
	clamp,
	curve,
	folded,
	glow,
	keep,
	level,
	mix,
	range,
	slice,
	smooth,
	toggle
} from '../draw';
import type { Look } from '../types';

// A ring of bars round the cover, turning slowly, that reach inwards a little too, with their peaks floating outside.
export const ring: Look = {
	id: 'ring',
	label: 'Ring',
	options: [
		range('bars', 'Bars', 32, 12, 64, 4),
		range('length', 'Length', 1, 0.4, 1.6, 0.05),
		range('size', 'Ring size', 1, 0.7, 1.4, 0.05),
		toggle('spin', 'Spin', true),
		choice('sides', 'Sides', 'both', [
			['both', 'Both'],
			['one', 'One side']
		])
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, u, core, bands, peaks, bass, beat, flow, o } = f;
		const cx = w / 2;
		const cy = h / 2;
		const inner = u * 0.23 * o.size;
		const reach = u * 0.2 * o.length;
		const count = o.bars;
		const width = Math.max(2, (Math.PI * inner * 0.56) / count);
		const spin = o.spin ? flow * 0.1 : 0;
		const sides = o.sides === 'one' ? [1] : [1, -1];
		glow(f, 'haze', cx, cy, (inner + reach) * 1.35, 0.2, 0.16 + bass * 0.2 + beat * 0.2);
		ctx.lineCap = 'round';
		const spoke = (angle: number, from: number, to: number) => {
			const cos = Math.cos(angle);
			const sin = Math.sin(angle);
			ctx.moveTo(cx + cos * from, cy + sin * from);
			ctx.lineTo(cx + cos * to, cy + sin * to);
		};
		// How far in they may go before touching the cover.
		const inside = Math.max(0, inner - core - width * 1.5);
		for (let i = 0; i < count; i++) {
			const loud = slice(bands, i, count);
			const k = i / (count - 1);
			const angle = Math.PI / 2 - ((i + 0.5) / count) * Math.PI;
			const turned = (side: number) => (side === 1 ? angle : Math.PI - angle) + spin;
			ctx.beginPath();
			for (const side of sides) spoke(turned(side), inner, inner + loud * reach);
			ctx.lineWidth = width;
			ctx.strokeStyle = f.blend(k, 1, loud * 16 - 4);
			ctx.stroke();
			ctx.beginPath();
			for (const side of sides)
				spoke(turned(side), inner - width * 1.7, inner - width * 1.7 - loud * inside * 0.8);
			ctx.lineWidth = width * 0.6;
			ctx.strokeStyle = f.blend(k, 0.32);
			ctx.stroke();
			const peak = inner + slice(peaks, i, count) * reach + width * 1.5;
			ctx.beginPath();
			for (const side of sides) spoke(turned(side), peak, peak + 0.01);
			ctx.lineWidth = Math.max(1.5, width * 0.42);
			ctx.strokeStyle = f.blend(k, 0.75, 24);
			ctx.stroke();
		}
	}
};

/** The wave as it is at a point of a circle, with its end led into its beginning so the ring has no seam. */
function woven(wave: Float32Array, k: number) {
	const at = k * (WAVE - 1);
	const value = wave[Math.round(at)] ?? 0;
	const lead = 0.16;
	if (k < 1 - lead) return value;
	return mix(value, wave[0] ?? 0, smooth((k - 1 + lead) / lead));
}

// The wave bent into rings round the cover, the bands as a halo outside them, and a few small moons.
export const orbit: Look = {
	id: 'orbit',
	label: 'Orbit',
	options: [
		range('size', 'Size', 1, 0.6, 1.5, 0.05),
		range('swing', 'Wave height', 1, 0.4, 2.2, 0.05),
		toggle('outer', 'Outer ring', true),
		toggle('wave', 'Wave rings', true),
		toggle('spin', 'Spin', true)
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, u, core, wave, bands, bass, beat, flow, o } = f;
		const cx = w / 2;
		const cy = h / 2;
		const radius = u * 0.255 * o.size;
		const swing = u * (0.05 + bass * 0.07) * o.swing;
		const turn = o.spin ? flow * 0.16 : 0;
		const inside = core * 1.06;
		ctx.lineJoin = 'round';
		glow(f, 'haze', cx, cy, radius * 1.9, 0.35, 0.14 + bass * 0.16 + beat * 0.12);
		if (o.outer) {
			const halo = (grow: number) => (k: number) => radius * 1.34 + level(bands, folded(k)) * u * 0.13 * grow;
			for (const [grow, alpha] of [
				[1.35, 0.22],
				[1.17, 0.42],
				[1, 0.95]
			] as const) {
				ctx.beginPath();
				blob(ctx, cx, cy, 96, -turn * 0.7, halo(grow));
				ctx.strokeStyle = f.color(2, alpha, 8);
				ctx.lineWidth = 1.8;
				ctx.stroke();
			}
			ctx.fillStyle = f.color(2, 0.07);
			ctx.fill();
		}
		if (o.wave) {
			for (const [scale, size, index, alpha, width] of [
				[-0.7, 0.94, 1, 0.55, 1.8],
				[0.55, 1.05, 2, 0.45, 1.8],
				[1, 1, 0, 1, 3]
			] as const) {
				ctx.beginPath();
				blob(ctx, cx, cy, 160, turn, (k) => Math.max(inside, radius * size + woven(wave, k) * swing * scale));
				ctx.strokeStyle = f.color(index, alpha, index === 0 ? 14 : 4);
				ctx.lineWidth = width;
				ctx.stroke();
			}
		}
		for (let i = 0; i < 5; i++) {
			const loud = slice(bands, i, 5);
			const angle = flow * (0.55 - i * 0.07) * (i % 2 ? -1 : 1) + i * 2.4;
			const far = radius * (1.34 + i * 0.11) + u * 0.03;
			glow(
				f,
				'dot',
				cx + Math.cos(angle) * far,
				cy + Math.sin(angle) * far,
				u * (0.012 + loud * 0.03),
				i / 4,
				0.95
			);
		}
	}
};

// A flower round the cover: petals shaped by the sound, in layers that turn against each other.
export const bloom: Look = {
	id: 'bloom',
	label: 'Bloom',
	options: [
		range('petals', 'Petals', 6, 3, 14, 1),
		range('layers', 'Layers', 2, 1, 3, 1),
		range('size', 'Size', 1, 0.6, 1.5, 0.05),
		toggle('spin', 'Spin', true)
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, u, core, bands, bass, beat, flow, o } = f;
		const cx = w / 2;
		const cy = h / 2;
		const { petals, layers } = o;
		glow(f, 'haze', cx, cy, u * 0.5 * o.size, 0.5, 0.18 + bass * 0.2 + beat * 0.15);
		ctx.lineJoin = 'round';
		const from = core * 0.8;
		for (let layer = layers - 1; layer >= 0; layer--) {
			const loud = slice(bands, layer, layers);
			// The ones behind are longer, and seen between the ones in front.
			const length = u * (0.17 + layer * 0.05 + loud * 0.2 + bass * 0.05) * o.size;
			const width = Math.min(1.25, (Math.PI / petals) * 1.35) * (from + length * 0.55) * (0.5 + loud * 0.28);
			const steps = 14;
			// One petal, the same all the way round: its edge ripples with the bands along it.
			const petal = new Path2D();
			for (const side of [1, -1]) {
				for (let i = 0; i <= steps; i++) {
					const k = side === 1 ? i / steps : 1 - i / steps;
					const ripple = 0.78 + level(bands, k * 0.8 + layer * 0.07) * 0.5;
					XS[i] = from + k * length;
					YS[i] = side * width * 0.5 * Math.sin(Math.PI * k ** 0.85) ** 0.8 * ripple;
				}
				curve(petal, steps + 1, side === 1 ? 'move' : 'line');
			}
			petal.closePath();
			const a = layer / Math.max(1, layers);
			const paint = ctx.createLinearGradient(from, 0, from + length, 0);
			paint.addColorStop(0, f.blend(a, 0.1, -10));
			paint.addColorStop(0.6, f.blend(a + 0.25, 0.42, 0));
			paint.addColorStop(1, f.blend(a + 0.5, 0.75 + beat * 0.2, 12));
			const line = f.blend(a + 0.5, 0.9, 20);
			const turn = (o.spin ? flow * 0.1 * (layer % 2 ? -1 : 1) : 0) + (layer * Math.PI) / petals;
			for (let p = 0; p < petals; p++) {
				ctx.save();
				ctx.translate(cx, cy);
				ctx.rotate(turn + (p / petals) * TAU);
				ctx.fillStyle = paint;
				ctx.fill(petal);
				ctx.strokeStyle = line;
				ctx.lineWidth = 1.4;
				ctx.stroke(petal);
				// The vein down its middle.
				ctx.globalAlpha = 0.35;
				ctx.beginPath();
				ctx.moveTo(from, 0);
				ctx.lineTo(from + length * 0.72, 0);
				ctx.stroke();
				ctx.restore();
			}
		}
	}
};

const SHAPE = 48;
type Wavefront = { age: number; strength: number; shape: Float32Array; turn: number };
type Fronts = { rings: Wavefront[]; next: number };

// Rings that go out from the cover on each beat, in the shape the sound had at that moment, settling into circles.
export const pulse: Look = {
	id: 'pulse',
	label: 'Pulse',
	options: [
		range('travel', 'Travel speed', 1, 0.4, 2.5, 0.05),
		range('thickness', 'Thickness', 1, 0.4, 2.5, 0.05),
		toggle('glow', 'Glow', true),
		toggle('idle', 'Rings without a beat', true)
	],
	cover: true,
	create: (): Fronts => ({ rings: [], next: 0 }),
	draw(f, state: Fronts) {
		const { ctx, w, h, u, core, dt, hit, beat, bass, bands, t, playing, o } = f;
		const cx = w / 2;
		const cy = h / 2;
		const far = Math.hypot(w, h) / 2;
		// Without a beat to find, they go out on their own so the screen isn't empty.
		if (hit || (o.idle && playing && t - state.next > 0.9)) {
			if (state.rings.length > 16) state.rings.shift();
			state.rings.push({
				age: 0,
				strength: hit ? 0.6 + bass * 0.5 : 0.35,
				shape: Float32Array.from({ length: SHAPE }, (_, i) => level(bands, folded(i / SHAPE))),
				turn: Math.random() * TAU
			});
			state.next = t;
		}
		if (o.glow) glow(f, 'haze', cx, cy, u * (0.42 + bass * 0.12), 0, 0.3 + beat * 0.4 + bass * 0.15);
		for (const ring of state.rings) {
			ring.age += dt * 0.42 * o.travel;
			if (ring.age >= 1) continue;
			const out = 1 - (1 - ring.age) ** 2.4;
			const radius = mix(core * 1.05, far * 1.05, out);
			const uneven = u * 0.24 * (1 - ring.age) ** 5 * Math.min(1, ring.age * 9);
			const fade = (1 - ring.age) ** 1.4 * ring.strength;
			ctx.beginPath();
			// Once it is as good as round it is drawn as a circle, which is far quicker for something this large.
			if (uneven < 3) ctx.arc(cx, cy, radius + uneven * 0.4, 0, TAU);
			else blob(ctx, cx, cy, SHAPE, ring.turn, (k) => radius + ring.shape[Math.round(k * SHAPE)]! * uneven);
			ctx.strokeStyle = f.blend(ring.age * 1.2, Math.min(1, fade * 1.15), 12);
			ctx.lineWidth = (1.4 + 5.5 * fade) * o.thickness;
			ctx.stroke();
		}
		keep(state.rings, (ring) => ring.age < 1);
	}
};

const HOOPS = 64;
type Tube = { travel: number; made: number; loud: Float32Array };

// A tunnel you fly down: each hoop is as bright as the sound was when it appeared far off, so the music comes towards you.
export const tunnel: Look = {
	id: 'tunnel',
	label: 'Tunnel',
	options: [
		range('sides', 'Sides', 6, 3, 8, 1),
		range('rings', 'Rings', 16, 8, 28, 1),
		range('thickness', 'Thickness', 1, 0.4, 3, 0.05),
		toggle('spin', 'Spin', true)
	],
	cover: true,
	create: (): Tube => ({ travel: 0, made: 0, loud: new Float32Array(HOOPS).fill(0.3) }),
	draw(f, state: Tube) {
		const { ctx, w, h, u, dt, bass, beat, energy, flow, o } = f;
		const cx = w / 2;
		const cy = h / 2;
		const far = Math.hypot(w, h) / 2;
		const { rings, sides } = o;
		state.travel += dt * (1.2 + energy * 5 + beat * 3) * (rings / 16);
		while (state.made < Math.floor(state.travel)) {
			state.made++;
			state.loud[state.made % HOOPS] = clamp(bass * 0.8 + beat * 0.5);
		}
		glow(f, 'haze', cx, cy, u * (0.34 + bass * 0.1), 0, 0.35 + beat * 0.3);
		const part = state.travel - Math.floor(state.travel);
		// How far along each hoop is, 0 far away and 1 at the screen, and its size as seen from here.
		const near = (i: number) => (i + part) / rings;
		const size = (k: number) => (far * 1.15 * 0.09) / (1.09 - Math.min(1.02, k));
		const corner = (i: number, side: number) => {
			const k = near(i);
			const angle = (o.spin ? flow * 0.16 : 0) + k * 0.9 + (side / sides) * TAU;
			return [cx + Math.cos(angle) * size(k), cy + Math.sin(angle) * size(k)] as const;
		};
		ctx.lineJoin = 'round';
		for (let i = 0; i < rings; i++) {
			const k = near(i);
			const loud = state.loud[(((state.made - i) % HOOPS) + HOOPS) % HOOPS]!;
			const seen = Math.min(1, k * 2.2) * (1 - smooth(clamp((k - 0.88) / 0.12)));
			ctx.beginPath();
			for (let side = 0; side < sides; side++) {
				const [x, y] = corner(i, side);
				if (side === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			}
			ctx.closePath();
			ctx.strokeStyle = f.blend(k, seen * (0.16 + loud * 0.84), loud * 18 - 4);
			ctx.lineWidth = (0.8 + k * k * 7 + loud * k * 5) * o.thickness;
			ctx.stroke();
			// The edges that run along it, to the next hoop.
			if (i === rings - 1) continue;
			ctx.strokeStyle = f.blend(k, seen * 0.24);
			ctx.lineWidth = (0.6 + k * 1.8) * o.thickness;
			for (let side = 0; side < sides; side++) {
				ctx.beginPath();
				ctx.moveTo(...corner(i, side));
				ctx.lineTo(...corner(i + 1, side));
				ctx.stroke();
			}
		}
	}
};

// Rays from behind the cover, thin points of light as long as their part of the sound is loud, over a fainter set.
export const sunburst: Look = {
	id: 'sunburst',
	label: 'Sunburst',
	options: [
		range('rays', 'Rays', 64, 16, 128, 8),
		range('length', 'Length', 1, 0.5, 1.6, 0.05),
		toggle('spin', 'Spin', true)
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, u, core, bands, bass, beat, flow, o } = f;
		const cx = w / 2;
		const cy = h / 2;
		const { rays } = o;
		const spin = o.spin ? flow * 0.07 : 0;
		const from = core * 0.9;
		const reach = u * 0.62 * o.length;
		glow(f, 'haze', cx, cy, u * (0.42 + bass * 0.16), 0.15, 0.4 + beat * 0.3);
		// Broad soft beams behind.
		ctx.globalCompositeOperation = 'lighter';
		for (let i = 0; i < 12; i++) {
			const loud = level(bands, folded(i / 12));
			beam(
				f,
				cx,
				cy,
				(i / 12) * TAU - spin * 1.6,
				core + reach * (0.5 + loud),
				u * (0.1 + loud * 0.16),
				folded(i / 12),
				0.1 + loud * 0.22
			);
		}
		ctx.globalCompositeOperation = 'source-over';
		const spread = (Math.PI / rays) * 0.85;
		for (let i = 0; i < rays; i++) {
			const k = folded(i / rays);
			const loud = level(bands, k);
			const angle = (i / rays) * TAU + spin + Math.PI / 2;
			// Every other one is shorter.
			const length = from + u * 0.06 + loud ** 1.25 * reach * (i % 2 ? 0.62 : 1);
			const x = Math.cos(angle);
			const y = Math.sin(angle);
			ctx.beginPath();
			ctx.moveTo(cx + Math.cos(angle - spread) * from, cy + Math.sin(angle - spread) * from);
			ctx.lineTo(cx + x * length, cy + y * length);
			ctx.lineTo(cx + Math.cos(angle + spread) * from, cy + Math.sin(angle + spread) * from);
			ctx.closePath();
			ctx.fillStyle = f.blend(k, 0.55 + loud * 0.45, loud * 20 - 2);
			ctx.fill();
		}
	}
};

type Blip = { angle: number; far: number; age: number; pos: number };
type Scan = { blips: Blip[]; from: number };

// A radar: the beam goes round, and lights up the loudest pitches as it passes over them.
export const radar: Look = {
	id: 'radar',
	label: 'Radar',
	options: [
		range('size', 'Size', 1, 0.6, 1.4, 0.05),
		toggle('grid', 'Grid', true),
		toggle('sweep', 'Sweep', true),
		toggle('fill', 'Fill', true)
	],
	cover: false,
	create: (): Scan => ({ blips: [], from: 0 }),
	draw(f, state: Scan) {
		const { ctx, w, h, u, bands, t, dt, beat, playing, o } = f;
		const cx = w / 2;
		const cy = h * 0.46;
		const radius = u * 0.38 * o.size;
		if (o.grid) {
			ctx.lineWidth = 1;
			ctx.beginPath();
			for (let i = 1; i < 4; i++) {
				ctx.moveTo(cx + (radius * i) / 4, cy);
				ctx.arc(cx, cy, (radius * i) / 4, 0, TAU);
			}
			for (let i = 0; i < 12; i++) {
				const angle = (i / 12) * TAU;
				ctx.moveTo(cx + Math.cos(angle) * radius * 0.08, cy + Math.sin(angle) * radius * 0.08);
				ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
			}
			ctx.strokeStyle = f.color(1, 0.16, 10);
			ctx.stroke();
			// The scale round the edge.
			ctx.beginPath();
			for (let i = 0; i < 72; i++) {
				const angle = (i / 72) * TAU;
				const inner = radius * (i % 6 ? 0.975 : 0.94);
				ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
				ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
			}
			ctx.moveTo(cx + radius, cy);
			ctx.arc(cx, cy, radius, 0, TAU);
			ctx.strokeStyle = f.color(1, 0.5, 14);
			ctx.stroke();
		}
		const sweep = t * 1.5;
		if (o.sweep) {
			// The wedge fades out behind the line.
			const wedge = 1.1;
			if (ctx.createConicGradient) {
				const tail = ctx.createConicGradient(sweep - wedge, cx, cy);
				tail.addColorStop(0, f.color(1, 0));
				tail.addColorStop(wedge / TAU, f.color(1, 0.42, 6));
				tail.addColorStop(Math.min(1, wedge / TAU + 0.001), f.color(1, 0));
				ctx.fillStyle = tail;
			} else ctx.fillStyle = f.color(1, 0.14, 6);
			ctx.beginPath();
			ctx.moveTo(cx, cy);
			ctx.arc(cx, cy, radius, sweep - wedge, sweep);
			ctx.closePath();
			ctx.fill();
		}
		// The sound: a closed shape, the same on both sides, the low pitches at the top.
		ctx.lineJoin = 'round';
		ctx.beginPath();
		blob(ctx, cx, cy, 128, 0, (k) => radius * (0.13 + level(bands, folded(k)) * (0.72 + beat * 0.08)));
		if (o.fill) {
			const inside = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
			inside.addColorStop(0, f.color(0, 0.08));
			inside.addColorStop(1, f.color(0, 0.6, 4));
			ctx.fillStyle = inside;
			ctx.fill();
		}
		ctx.strokeStyle = f.color(0, 1, 14);
		ctx.lineWidth = 2;
		ctx.stroke();
		if (!o.sweep) return;
		// What the line has passed over since the last frame, where the sound stands out there.
		const passed = Math.floor(sweep / 0.13);
		if (playing && passed !== state.from) {
			state.from = passed;
			const k = folded((sweep + Math.PI / 2) / TAU);
			const loud = level(bands, k);
			if (loud > 0.3 && state.blips.length < 60)
				state.blips.push({ angle: sweep, far: Math.min(0.97, 0.2 + loud * 0.8), age: 0, pos: k });
		}
		for (const blip of state.blips) {
			blip.age += dt * 0.38;
			const x = cx + Math.cos(blip.angle) * blip.far * radius;
			const y = cy + Math.sin(blip.angle) * blip.far * radius;
			glow(f, 'dot', x, y, u * 0.02 * (1.3 - blip.age * 0.6), blip.pos, (1 - blip.age) ** 1.5);
		}
		keep(state.blips, (blip) => blip.age < 1);
		ctx.beginPath();
		ctx.moveTo(cx, cy);
		ctx.lineTo(cx + Math.cos(sweep) * radius, cy + Math.sin(sweep) * radius);
		ctx.strokeStyle = f.color(1, 1, 24);
		ctx.stroke();
	}
};

// A star whose points are the sound, with fainter ones spreading out from it and a smaller one turning the other way.
export const star: Look = {
	id: 'star',
	label: 'Star',
	options: [
		range('points', 'Points', 28, 8, 64, 2),
		range('size', 'Size', 1, 0.6, 1.5, 0.05),
		range('inner', 'Depth', 0.2, 0.05, 0.5, 0.01),
		range('layers', 'Layers', 2, 1, 2, 1),
		toggle('spin', 'Spin', true)
	],
	cover: false,
	draw(f) {
		const { ctx, w, h, u, bands, bass, flow, beat, o } = f;
		const cx = w / 2;
		const cy = h * 0.47;
		const { points } = o;
		const base = u * 0.44 * o.size;
		const spin = o.spin ? flow : 0;
		ctx.lineJoin = 'round';
		glow(f, 'haze', cx, cy, base * (0.9 + bass * 0.4), 0.3, 0.32 + beat * 0.25);
		const outline = (scale: number, turn: number) => {
			ctx.beginPath();
			for (let i = 0; i < points * 2; i++) {
				const loud = level(bands, folded((i >> 1) / points) * 0.92);
				const r = base * scale * (i % 2 ? o.inner * (0.9 + bass * 0.4) : 0.24 + loud * 0.82 + beat * 0.04);
				const angle = turn + (i / (points * 2)) * TAU + Math.PI / 2;
				if (i === 0) ctx.moveTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
				else ctx.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
			}
			ctx.closePath();
		};
		const body = (scale: number, turn: number, from: number, to: number) => {
			outline(scale, turn);
			const paint = ctx.createRadialGradient(cx, cy, 0, cx, cy, base * scale);
			paint.addColorStop(0, f.blend(from, 1, 26));
			paint.addColorStop(0.3, f.blend(from, 0.85, 4));
			paint.addColorStop(1, f.blend(to, 0.3));
			ctx.fillStyle = paint;
			ctx.fill();
			ctx.strokeStyle = f.blend(to, 0.95, 14);
			ctx.lineWidth = 1.6;
			ctx.stroke();
		};
		for (const [scale, alpha] of [
			[1.3, 0.14],
			[1.15, 0.28]
		] as const) {
			outline(scale, spin * 0.14);
			ctx.strokeStyle = f.color(0, alpha, 4);
			ctx.lineWidth = 1.2;
			ctx.stroke();
		}
		body(1, spin * 0.14, 0.5, 0);
		if (o.layers >= 2) body(0.52, -spin * 0.22, 0.75, 1);
	}
};
