// The looks of the visualizer. Each one draws a frame of the same analysis of the sound (see `Analyser`), so a new one only
// has to say how to draw it. Where the browser doesn't let the page hear the audio, the analysis is made up from the clock,
// so every look still moves.

import { readSpectrum, readWaveform } from './audioLevels';

/** How many pitch bands the analysis has, low to high. */
export const BANDS = 64;
/** How many points of the wave's shape. */
export const WAVE = 256;
// The bins the bands cover (about 21 Hz a bin): from the low end of the bass to where the highs stop mattering.
const FIRST_BIN = 2;
const LAST_BIN = 600;

const RANGES = Array.from({ length: BANDS }, (_, i) => {
	const from = Math.floor(FIRST_BIN * (LAST_BIN / FIRST_BIN) ** (i / BANDS));
	const to = Math.max(from + 1, Math.floor(FIRST_BIN * (LAST_BIN / FIRST_BIN) ** ((i + 1) / BANDS)));
	return [from, to] as const;
});

/** A colour as hue (0 to 360), saturation and lightness (0 to 100). */
export type Tone = { h: number; s: number; l: number };

/** Reads 'rgb(r, g, b)' or '#rrggbb' and brightens it enough to glow over the dark background: covers are often dark. */
export function toneOf(color: string): Tone {
	let r = 255;
	let g = 0;
	let b = 103;
	const rgb = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(color);
	const hex = /^#([0-9a-f]{6})/i.exec(color);
	if (rgb) [r, g, b] = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
	else if (hex) [r, g, b] = [parseInt(hex[1]!.slice(0, 2), 16), parseInt(hex[1]!.slice(2, 4), 16), parseInt(hex[1]!.slice(4, 6), 16)];
	const max = Math.max(r, g, b) / 255;
	const min = Math.min(r, g, b) / 255;
	const l = (max + min) / 2;
	const d = max - min;
	let h = 0;
	if (d > 0) {
		if (max === r / 255) h = ((g - b) / 255 / d) % 6;
		else if (max === g / 255) h = (b - r) / 255 / d + 2;
		else h = (r - g) / 255 / d + 4;
		h *= 60;
	}
	const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
	return {
		h: (h + 360) % 360,
		s: clamp(sat * 100, 55, 100),
		l: clamp(l * 100, 52, 70)
	};
}

/** What a look is given for each frame. */
export type Frame = {
	ctx: CanvasRenderingContext2D;
	w: number;
	h: number;
	/** Seconds since the visualizer opened. */
	t: number;
	/** Seconds since the last frame. */
	dt: number;
	/** How loud each pitch band is, 0 to 1, low to high, smoothed: quick up, slow down. */
	bands: Float32Array;
	/** The same bands' recent highest, falling slowly (for the caps on bars). */
	peaks: Float32Array;
	/** The shape of the sound, -1 to 1. */
	wave: Float32Array;
	bass: number;
	mid: number;
	treble: number;
	/** 1 at the moment of a beat, fading to 0. */
	beat: number;
	/** True on the frame a beat lands. */
	hit: boolean;
	playing: boolean;
	/** One of the cover's three colours (0, 1 or 2), as a CSS colour. `lift` makes it lighter or darker, in lightness points. */
	color: (index: number, alpha?: number, lift?: number) => string;
	/** The options for this look, with what the person chose (or the default) for each. */
	o: any;
	/** A colour along the three, from 0 to 1, blended; for gradients across a shape. */
	blend: (position: number, alpha?: number, lift?: number) => string;
};

/** One thing that can be changed about a look. */
export type Opt =
	| { id: string; label: string; type: 'range'; min: number; max: number; step: number; value: number }
	| { id: string; label: string; type: 'toggle'; value: boolean }
	| { id: string; label: string; type: 'choice'; choices: { value: string; label: string }[]; value: string };

export type Look = {
	id: string;
	label: string;
	/** Whether the cover sits in the middle (and swells with the bass). */
	cover: boolean;
	/** How much of the last frame stays on the next, 0 to 1: a look with a trail doesn't clear the screen between frames. */
	trail?: number;
	/** What can be changed about it, besides the ones every look has. */
	options?: Opt[];
	/** Whether it can be turned on its side (then the options offer it). */
	rotatable?: boolean;
	/** Made again for each song and each time the look is chosen, for the ones that remember things between frames. */
	create?: () => unknown;
	draw: (frame: Frame, state: any) => void;
};

const at = (list: Float32Array, i: number) => list[i] ?? 0;
function clamp(value: number, low = 0, high = 1) {
	return Math.max(low, Math.min(high, value));
}
const hsla = (tone: Tone, alpha = 1, lift = 0) =>
	`hsla(${Math.round(tone.h)}, ${Math.round(tone.s)}%, ${Math.round(clamp(tone.l + lift, 8, 96))}%, ${alpha})`;

/** The colours for a frame, from the three tones. */
export function makeColors(tones: Tone[]): Pick<Frame, 'color' | 'blend'> {
	const pick = (index: number) => tones[((index % tones.length) + tones.length) % tones.length]!;
	return {
		color: (index, alpha = 1, lift = 0) => hsla(pick(index), alpha, lift),
		blend: (position, alpha = 1, lift = 0) => {
			const scaled = clamp(position) * (tones.length - 1);
			const from = pick(Math.floor(scaled));
			const to = pick(Math.min(tones.length - 1, Math.floor(scaled) + 1));
			const k = scaled - Math.floor(scaled);
			// The short way round the colour wheel.
			let dh = to.h - from.h;
			if (dh > 180) dh -= 360;
			if (dh < -180) dh += 360;
			return hsla({ h: (from.h + dh * k + 360) % 360, s: from.s + (to.s - from.s) * k, l: from.l + (to.l - from.l) * k }, alpha, lift);
		}
	};
}

/** Listens, and turns what it hears into the numbers every look draws from. */
export class Analyser {
	bands = new Float32Array(BANDS);
	peaks = new Float32Array(BANDS);
	wave = new Float32Array(WAVE);
	bass = 0;
	mid = 0;
	treble = 0;
	beat = 0;
	private average = 0;
	private cooldown = 0;
	private target = new Float32Array(BANDS);
	// Each band's recent loudest, falling slowly, so every pitch range uses its whole height whatever the song's mix.
	private ceiling = new Float32Array(BANDS).fill(0.3);

	step(t: number, dt: number, playing: boolean, reduced: boolean, sensitivity = 1) {
		const spectrum = playing ? readSpectrum() : null;
		let heard = false;
		if (spectrum) {
			for (let i = 0; i < BANDS; i++) {
				const [from, to] = RANGES[i]!;
				let peak = 0;
				for (let bin = from; bin < to; bin++) peak = Math.max(peak, spectrum[bin] ?? 0);
				// The highs are quieter in music; lifted a little, so the right side isn't always flat.
				const raw = Math.min(1, (peak / 255) * sensitivity);
				this.ceiling[i] = Math.max(raw, this.ceiling[i]! * 0.9993, 0.18);
				// Partly measured against its own range's usual loudness, partly plain, so a quiet passage still looks quiet.
				this.target[i] = clamp((0.65 * (raw / this.ceiling[i]!) + 0.35 * raw) ** 1.4);
				if (peak > 0) heard = true;
			}
		}
		if (!heard) {
			for (let i = 0; i < BANDS; i++) {
				this.target[i] = playing
					? clamp(0.2 + 0.15 * Math.sin(t * 2.1 + i * 0.5) + 0.1 * Math.sin(t * 3.7 - i * 0.23) + 0.12 * Math.max(0, Math.sin(t * 2.2)) * (1 - i / BANDS))
					: 0;
			}
		}
		// The same speed whatever the screen's: about 60 frames a second is what the numbers are made for.
		const frames = Math.min(4, dt * 60);
		for (let i = 0; i < BANDS; i++) {
			const goal = reduced ? this.target[i]! * 0.5 : this.target[i]!;
			const was = this.bands[i]!;
			const rate = goal > was ? 0.5 : 0.12;
			this.bands[i] = was + (goal - was) * (1 - (1 - rate) ** frames);
			this.peaks[i] = Math.max(this.bands[i]!, this.peaks[i]! - 0.012 * frames);
		}

		const mean = (from: number, to: number) => {
			let sum = 0;
			for (let i = from; i < to; i++) sum += this.bands[i]!;
			return sum / (to - from);
		};
		this.bass = mean(0, 6);
		this.mid = mean(6, 28);
		this.treble = mean(28, BANDS);

		const samples = playing ? readWaveform() : null;
		for (let i = 0; i < WAVE; i++) {
			if (samples) {
				const index = Math.floor((i / WAVE) * (samples.length - 1));
				this.wave[i] = ((samples[index] ?? 128) - 128) / 128;
			} else {
				this.wave[i] = playing
					? 0.3 * Math.sin(t * 6 + i * 0.12) * (0.5 + this.bass) + 0.15 * Math.sin(t * 11 + i * 0.31)
					: 0;
			}
		}

		// A beat: the bass jumps above what it has recently been.
		this.cooldown -= dt;
		this.beat *= 0.9 ** frames;
		this.average += (this.bass - this.average) * (1 - 0.98 ** frames);
		let hit = false;
		if (playing && this.cooldown <= 0 && this.bass > this.average * 1.22 + 0.06) {
			this.beat = 1;
			this.cooldown = 0.22;
			hit = true;
		}
		return hit;
	}
}

/** A quadratic curve through the points, which reads as smooth where straight lines read as spiky. */
function smoothThrough(ctx: CanvasRenderingContext2D, points: { x: number; y: number }[]) {
	if (points.length < 2) return;
	ctx.moveTo(points[0]!.x, points[0]!.y);
	for (let i = 1; i < points.length - 1; i++) {
		const point = points[i]!;
		const next = points[i + 1]!;
		ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
	}
	const last = points[points.length - 1]!;
	ctx.lineTo(last.x, last.y);
}

function roundBar(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
	const radius = Math.min(width / 2, Math.abs(height) / 2);
	ctx.beginPath();
	ctx.roundRect(x, y, width, height, radius);
	ctx.fill();
}

/** A horizontal gradient across the three colours. */
function across(ctx: CanvasRenderingContext2D, f: Frame, x0: number, x1: number, alpha = 1, lift = 0) {
	const gradient = ctx.createLinearGradient(x0, 0, x1, 0);
	for (const stop of [0, 0.5, 1]) gradient.addColorStop(stop, f.blend(stop, alpha, lift));
	return gradient;
}

// ---- Making options ----

const choice = (id: string, label: string, value: string, choices: [string, string][]): Opt => ({
	id,
	label,
	type: 'choice',
	value,
	choices: choices.map(([v, l]) => ({ value: v, label: l }))
});
const range = (id: string, label: string, value: number, min: number, max: number, step: number): Opt => ({ id, label, type: 'range', value, min, max, step });
const toggle = (id: string, label: string, value: boolean): Opt => ({ id, label, type: 'toggle', value });

// A ring of bars round the cover, in the cover's colours, turning slowly, with a glow that follows the beat.
const ring: Look = {
	id: 'ring',
	label: 'Ring',
	options: [
		range('bars', 'Bars', 32, 12, 64, 4),
		range('length', 'Length', 1, 0.4, 1.6, 0.05),
		range('size', 'Ring size', 1, 0.7, 1.4, 0.05),
		toggle('spin', 'Spin', true),
		choice('sides', 'Sides', 'both', [['both', 'Both'], ['one', 'One side']]),
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, bands, t, beat } = f;
		const cx = w / 2;
		const cy = h / 2;
		const base = Math.min(w, h) * 0.5;
		const inner = base * 0.52 * f.o.size;
		const reach = base * 0.42 * f.o.length;
		const glow = ctx.createRadialGradient(cx, cy, inner * 0.8, cx, cy, inner + reach * 1.2);
		glow.addColorStop(0, f.color(0, 0.0));
		glow.addColorStop(0.4, f.color(0, 0.1 + beat * 0.22));
		glow.addColorStop(1, f.color(1, 0));
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, w, h);
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineCap = 'round';
		ctx.lineWidth = Math.max(3, (Math.PI * inner) / (f.o.bars * 0.75));
		// Every other band: the ring has room for about half of them.
		const count = f.o.bars;
		const spin = f.o.spin ? t * 0.08 : 0;
		for (let i = 0; i < count; i++) {
			const level = slice(bands, i, count);
			const length = 3 + level * reach;
			const angle = -Math.PI / 2 + ((i + 0.5) / count) * Math.PI + spin;
			ctx.strokeStyle = f.blend(i / count, 0.55 + Math.min(1, level) * 0.45);
			ctx.beginPath();
			for (const side of f.o.sides === 'one' ? [1] : [1, -1]) {
				const cos = Math.cos(angle) * side;
				const sin = Math.sin(angle) * (side === 1 ? 1 : 1);
				ctx.moveTo(cx + cos * inner, cy + sin * inner);
				ctx.lineTo(cx + cos * (inner + length), cy + sin * (inner + length));
			}
			ctx.stroke();
		}
	}
};

// The classic equalizer, from the bottom, in a gradient of the cover's colours, with caps and a faint reflection.
const bars: Look = {
	id: 'bars',
	label: 'Equalizer',
	options: [
		range('count', 'Bars', 64, 16, 96, 4),
		range('gap', 'Gap', 0.32, 0.05, 0.7, 0.01),
		choice('layout', 'Layout', 'bottom', [['bottom', 'From the bottom'], ['middle', 'Raised'], ['top', 'From the top']]),
		toggle('reflection', 'Reflection', true),
		toggle('caps', 'Caps', true),
		toggle('rounded', 'Rounded', true),
	],
	rotatable: true,
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, peaks } = f;
		const margin = Math.max(24, w * 0.06);
		const area = w - margin * 2;
		const count = f.o.count;
		const step = area / count;
		const width = step * (1 - f.o.gap);
		const floor = h * (f.o.layout === 'middle' ? 0.6 : 0.74);
		if (f.o.layout === 'top') {
			ctx.translate(0, h);
			ctx.scale(1, -1);
		}
		const top = h * 0.1;
		const range = floor - top;
		ctx.globalCompositeOperation = 'lighter';
		for (let i = 0; i < count; i++) {
			const x = margin + i * step + (step - width) / 2;
			const height = 4 + slice(bands, i, count) * range;
			const gradient = ctx.createLinearGradient(0, floor, 0, floor - height);
			gradient.addColorStop(0, f.blend(i / count, 0.85, -6));
			gradient.addColorStop(1, f.blend(i / count, 1, 14));
			ctx.fillStyle = gradient;
			if (f.o.rounded) roundBar(ctx, x, floor - height, width, height);
			else ctx.fillRect(x, floor - height, width, height);
			// The reflection, shorter and fading downward.
			const reflection = ctx.createLinearGradient(0, floor + 4, 0, floor + 4 + height * 0.35);
			reflection.addColorStop(0, f.blend(i / count, 0.28));
			reflection.addColorStop(1, f.blend(i / count, 0));
			ctx.fillStyle = reflection;
			if (f.o.reflection) ctx.fillRect(x, floor + 4, width, height * 0.35);
			ctx.fillStyle = 'rgba(255,255,255,0.85)';
			if (f.o.caps) ctx.fillRect(x, floor - 4 - slice(peaks, i, count) * range - 5, width, 3);
		}
	}
};

// Bars that grow both ways from a line across the middle, the colours running across.
const mirror: Look = {
	id: 'mirror',
	label: 'Mirror',
	options: [
		range('count', 'Bars', 64, 16, 96, 4),
		range('gap', 'Gap', 0.4, 0.05, 0.75, 0.01),
		range('height', 'Height', 1, 0.4, 1.4, 0.05),
		toggle('center', 'Bass in the middle', false),
		toggle('line', 'Centre line', true),
	],
	rotatable: true,
	cover: false,
	draw(f) {
		const { ctx, w, h, bands } = f;
		const margin = Math.max(24, w * 0.06);
		const count = f.o.count;
		const step = (w - margin * 2) / count;
		const width = step * (1 - f.o.gap);
		const middle = h / 2;
		const reach = h * 0.4 * f.o.height;
		ctx.globalCompositeOperation = 'lighter';
		ctx.fillStyle = across(ctx, f, margin, w - margin, 0.9);
		for (let i = 0; i < count; i++) {
			const k = f.o.center ? Math.min(count - 1, Math.round(Math.abs(i - (count - 1) / 2) * 2)) : i;
			const half = 2 + slice(bands, k, count) * reach;
			roundBar(ctx, margin + i * step + (step - width) / 2, middle - half, width, half * 2);
		}
		// The line they grow from.
		ctx.fillStyle = across(ctx, f, margin, w - margin, 0.4);
		if (f.o.line) ctx.fillRect(margin, middle - 1, w - margin * 2, 2);
	}
};

// Several waves at once, each a little behind the last and a different colour, leaving a trail.
const scope: Look = {
	id: 'scope',
	label: 'Oscilloscope',
	options: [
		range('layers', 'Lines', 3, 1, 5, 1),
		range('thickness', 'Thickness', 3, 1, 8, 0.5),
		range('height', 'Height', 1, 0.5, 1.8, 0.05),
		toggle('fill', 'Fill', false),
	],
	rotatable: true,
	cover: false,
	trail: 0.8,
	draw(f) {
		const { ctx, w, h, wave, bass } = f;
		const margin = Math.max(24, w * 0.05);
		const amplitude = h * (0.18 + bass * 0.25) * f.o.height;
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		for (let layer = 0; layer < f.o.layers; layer++) {
			ctx.beginPath();
			const points = Array.from({ length: wave.length }, (_, i) => ({
				x: margin + (i / (wave.length - 1)) * (w - margin * 2),
				y: h / 2 + at(wave, i) * amplitude * (1 - layer * 0.28) + (layer - 1) * h * 0.04
			}));
			smoothThrough(ctx, points);
			ctx.strokeStyle = across(ctx, f, margin, w - margin, layer === 0 ? 1 : 0.55, layer === 0 ? 14 : 0);
			ctx.lineWidth = layer === 0 ? f.o.thickness : f.o.thickness * 2;
			ctx.stroke();
			if (f.o.fill && layer === 0) {
				ctx.fillStyle = across(ctx, f, margin, w - margin, 0.16);
				ctx.fill();
			}
		}
	}
};

// Three layers of hills, one of each colour of the cover.
const mountain: Look = {
	id: 'mountain',
	label: 'Mountains',
	options: [
		range('layers', 'Layers', 3, 1, 3, 1),
		range('height', 'Height', 1, 0.4, 1.4, 0.05),
		choice('edge', 'From', 'bottom', [['bottom', 'The bottom'], ['top', 'The top']]),
	],
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, t } = f;
		const floor = h * 0.92;
		const reach = h * 0.62 * f.o.height;
		if (f.o.edge === 'top') {
			ctx.translate(0, h);
			ctx.scale(1, -1);
		}
		ctx.globalCompositeOperation = 'lighter';
		const layer = (colorIndex: number, shift: number, lift: number, alpha: number, offset: number) => {
			const points = Array.from({ length: BANDS }, (_, i) => {
				const level = at(bands, Math.min(BANDS - 1, Math.max(0, i + shift)));
				return { x: (i / (BANDS - 1)) * w, y: floor - lift - level * reach + Math.sin(t * 0.8 + i * 0.3 + offset) * 3 };
			});
			ctx.beginPath();
			ctx.moveTo(0, h);
			ctx.lineTo(0, points[0]!.y);
			smoothThrough(ctx, points);
			ctx.lineTo(w, h);
			ctx.closePath();
			const gradient = ctx.createLinearGradient(0, floor - reach, 0, h);
			gradient.addColorStop(0, f.color(colorIndex, alpha, 8));
			gradient.addColorStop(1, f.color(colorIndex, alpha * 0.15, -10));
			ctx.fillStyle = gradient;
			ctx.fill();
		};
		if (f.o.layers >= 3) layer(2, 12, h * 0.1, 0.5, 4);
		if (f.o.layers >= 2) layer(1, 6, h * 0.05, 0.6, 2);
		layer(0, 0, 0, 0.75, 0);
	}
};

// The wave bent into a circle round the cover, with a ring of the bands outside it.
const orbit: Look = {
	id: 'orbit',
	label: 'Orbit',
	options: [
		range('size', 'Size', 1, 0.6, 1.5, 0.05),
		range('swing', 'Wave height', 1, 0.4, 2.2, 0.05),
		toggle('outer', 'Outer ring', true),
		toggle('wave', 'Wave rings', true),
		toggle('spin', 'Spin', true),
	],
	cover: true,
	trail: 0.7,
	draw(f) {
		const { ctx, w, h, wave, bands, bass, t } = f;
		const cx = w / 2;
		const cy = h / 2;
		const base = Math.min(w, h) * 0.5;
		const radius = base * 0.56 * f.o.size;
		const swing = base * (0.12 + bass * 0.12) * f.o.swing;
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineJoin = 'round';
		const turn = f.o.spin ? t * 0.15 : 0;
		const ringPath = (shape: (i: number) => number, count: number, round: number) => {
			ctx.beginPath();
			for (let i = 0; i <= count; i++) {
				const angle = -Math.PI / 2 + (i / count) * Math.PI * 2 + turn;
				const r = round + shape(i % count);
				const x = cx + Math.cos(angle) * r;
				const y = cy + Math.sin(angle) * r;
				if (i === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			}
			ctx.closePath();
		};
		const half = BANDS / 2;
		ringPath(
			(i) => {
				const index = i < half ? i : BANDS - 1 - i;
				return at(bands, Math.min(BANDS - 1, index * 2)) * base * 0.3;
			},
			BANDS,
			radius * 1.25
		);
		ctx.strokeStyle = f.color(1, 0.8, 6);
		ctx.lineWidth = 2;
		if (f.o.outer) ctx.stroke();
		ringPath((i) => at(wave, Math.floor((i / 128) * (wave.length - 1))) * swing, 128, radius);
		ctx.strokeStyle = f.color(0, 1, 12);
		ctx.lineWidth = 3;
		if (f.o.wave) ctx.stroke();
		ringPath((i) => -at(wave, Math.floor((i / 128) * (wave.length - 1))) * swing * 0.6, 128, radius * 0.92);
		ctx.strokeStyle = f.color(2, 0.7);
		ctx.lineWidth = 2;
		if (f.o.wave) ctx.stroke();
	}
};

// Rings that go out from the cover on each beat, from one colour to the next as they fade.
const pulse: Look = {
	id: 'pulse',
	label: 'Pulse',
	options: [
		range('travel', 'Travel speed', 1, 0.4, 2.5, 0.05),
		range('thickness', 'Thickness', 1, 0.4, 2.5, 0.05),
		toggle('glow', 'Glow', true),
		toggle('idle', 'Rings without a beat', true),
	],
	cover: true,
	create: () => ({ rings: [] as { age: number; strength: number }[], next: 0 }),
	draw(f, state: { rings: { age: number; strength: number }[]; next: number }) {
		const { ctx, w, h, dt, hit, beat, bass, t, playing } = f;
		const cx = w / 2;
		const cy = h / 2;
		const reach = Math.hypot(w, h) / 2;
		// Without a beat to find, they go out on their own so the screen isn't empty.
		if (hit || (f.o.idle && playing && beat < 0.05 && t - state.next > 1.4)) {
			state.rings.push({ age: 0, strength: 0.5 + bass * 0.5 });
			state.next = t;
		}
		state.rings = state.rings.filter((ring) => ring.age < 1);
		const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(w, h) * 0.45);
		glow.addColorStop(0, f.color(0, 0.22 + beat * 0.35));
		glow.addColorStop(1, f.color(0, 0));
		ctx.fillStyle = glow;
		if (f.o.glow) ctx.fillRect(0, 0, w, h);
		ctx.globalCompositeOperation = 'lighter';
		for (const ring of state.rings) {
			ring.age += dt * 0.45 * f.o.travel;
			const eased = 1 - (1 - ring.age) ** 3;
			const radius = Math.min(w, h) * 0.17 + eased * reach;
			ctx.beginPath();
			ctx.arc(cx, cy, radius, 0, Math.PI * 2);
			ctx.strokeStyle = f.blend(ring.age, (1 - ring.age) * 0.9 * ring.strength, 8);
			ctx.lineWidth = (2 + (1 - ring.age) * 9 * ring.strength) * f.o.thickness;
			ctx.stroke();
		}
	}
};

type Spark = { x: number; y: number; vx: number; vy: number; life: number; size: number; color: number };

// Sparks thrown out from the cover in its colours, more of them and faster on a beat, leaving short trails.
const sparks: Look = {
	id: 'sparks',
	label: 'Sparks',
	options: [
		range('amount', 'Amount', 1, 0.3, 2.5, 0.05),
		range('size', 'Size', 1, 0.5, 2.5, 0.05),
		range('gravity', 'Gravity', 0, 0, 1.5, 0.05),
		toggle('burst', 'Burst on the beat', true),
	],
	cover: true,
	trail: 0.84,
	create: () => ({ list: [] as Spark[] }),
	draw(f, state: { list: Spark[] }) {
		const { ctx, w, h, dt, hit, beat, bass, treble, playing } = f;
		const cx = w / 2;
		const cy = h / 2;
		const base = Math.min(w, h);
		const make = (count: number, speed: number) => {
			for (let i = 0; i < count && state.list.length < 360; i++) {
				const angle = Math.random() * Math.PI * 2;
				const v = speed * (0.5 + Math.random());
				state.list.push({
					x: cx + Math.cos(angle) * base * 0.15,
					y: cy + Math.sin(angle) * base * 0.15,
					vx: Math.cos(angle) * v,
					vy: Math.sin(angle) * v,
					life: 1,
					size: (1.5 + Math.random() * 3) * f.o.size,
					color: Math.random() * 3
				});
			}
		};
		if (playing) make(Math.round((1 + treble * 7) * f.o.amount), base * (0.25 + bass * 0.4));
		if (hit && f.o.burst) make(Math.round(40 * f.o.amount), base * 0.9);
		const frames = Math.min(4, dt * 60);
		for (const spark of state.list) {
			spark.x += spark.vx * dt;
			spark.vy += base * f.o.gravity * dt;
			spark.y += spark.vy * dt;
			spark.vx *= 0.985 ** frames;
			spark.vy *= 0.985 ** frames;
			spark.life -= dt * 0.5;
		}
		state.list = state.list.filter((spark) => spark.life > 0 && spark.x > -20 && spark.x < w + 20 && spark.y > -20 && spark.y < h + 20);
		ctx.globalCompositeOperation = 'lighter';
		for (const spark of state.list) {
			ctx.fillStyle = f.blend(spark.color / 3, spark.life * 0.95, 10);
			ctx.beginPath();
			ctx.arc(spark.x, spark.y, spark.size * (0.5 + spark.life * 0.5 + beat * 0.3), 0, Math.PI * 2);
			ctx.fill();
		}
	}
};

// A grid of lights, each column filled to the height of its band, like the display on an old stereo.
const matrix: Look = {
	id: 'matrix',
	label: 'Matrix',
	options: [
		range('columns', 'Columns', 32, 8, 64, 4),
		range('rows', 'Rows', 16, 6, 28, 1),
		range('fill', 'Cell size', 0.62, 0.3, 1, 0.02),
		toggle('round', 'Round', false),
		toggle('caps', 'Caps', true),
		toggle('unlit', 'Unlit cells', true),
	],
	rotatable: true,
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, peaks } = f;
		const columns = f.o.columns;
		const margin = Math.max(24, w * 0.08);
		const top = h * 0.14;
		const bottom = h * 0.82;
		const rows = f.o.rows;
		const cellW = (w - margin * 2) / columns;
		const cellH = (bottom - top) / rows;
		const size = Math.min(cellW, cellH) * f.o.fill;
		for (let c = 0; c < columns; c++) {
			const level = slice(bands, c, columns);
			const cap = slice(peaks, c, columns);
			const lit = Math.round(level * rows);
			const capRow = Math.round(cap * rows);
			for (let r = 0; r < rows; r++) {
				const x = margin + c * cellW + (cellW - size) / 2;
				const y = bottom - (r + 1) * cellH + (cellH - size) / 2;
				if (r < lit) ctx.fillStyle = f.blend(r / rows, 0.95);
				else if (f.o.caps && r === capRow - 1 && capRow > lit) ctx.fillStyle = 'rgba(255,255,255,0.8)';
				else ctx.fillStyle = f.o.unlit ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0)';
				if (f.o.round) {
					ctx.beginPath();
					ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
					ctx.fill();
				} else ctx.fillRect(x, y, size, size);
			}
		}
	}
};

// Ribbons of light that flow across, each carried by a part of the sound, blurring into one another.
const aurora: Look = {
	id: 'aurora',
	label: 'Aurora',
	options: [
		range('ribbons', 'Ribbons', 5, 2, 8, 1),
		range('height', 'Height', 1, 0.5, 2, 0.05),
		range('wave', 'Waviness', 1, 0, 2.2, 0.05),
	],
	rotatable: true,
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, bass, t } = f;
		ctx.globalCompositeOperation = 'lighter';
		const ribbons = f.o.ribbons;
		for (let r = 0; r < ribbons; r++) {
			const part = r / (ribbons - 1);
			const level = slice(bands, r, ribbons);
			const baseline = h * (0.3 + part * 0.35);
			const height = h * (0.1 + level * 0.28 + bass * 0.08) * f.o.height;
			const points = Array.from({ length: 40 }, (_, i) => {
				const x = (i / 39) * w;
				const y = baseline + Math.sin(x / w * 6 + t * (0.5 + r * 0.17) + r) * h * 0.08 * f.o.wave + Math.sin(x / w * 11 - t * 0.7 + r * 2) * h * 0.04 * f.o.wave * (1 + level * 2);
				return { x, y };
			});
			ctx.beginPath();
			smoothThrough(ctx, points);
			for (let i = points.length - 1; i >= 0; i--) ctx.lineTo(points[i]!.x, points[i]!.y + height);
			ctx.closePath();
			const gradient = ctx.createLinearGradient(0, baseline - height, 0, baseline + height * 1.4);
			gradient.addColorStop(0, f.color(r, 0));
			gradient.addColorStop(0.4, f.color(r, 0.24 + level * 0.3, 6));
			gradient.addColorStop(1, f.color(r + 1, 0));
			ctx.fillStyle = gradient;
			ctx.fill();
		}
	}
};

// Petals round the middle, the same six times over, opening and closing with the sound and slowly turning.
const bloom: Look = {
	id: 'bloom',
	label: 'Bloom',
	options: [
		range('petals', 'Petals', 6, 3, 14, 1),
		range('layers', 'Layers', 2, 1, 3, 1),
		range('size', 'Size', 1, 0.6, 1.5, 0.05),
		toggle('spin', 'Spin', true),
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, bands, bass, beat, t } = f;
		const cx = w / 2;
		const cy = h / 2;
		const base = Math.min(w, h) * 0.5 * f.o.size;
		const petals = f.o.petals;
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineJoin = 'round';
		for (let p = 0; p < petals; p++) {
			const turn = (p / petals) * Math.PI * 2 + (f.o.spin ? t * 0.12 : 0) + beat * 0.15;
			ctx.save();
			ctx.translate(cx, cy);
			ctx.rotate(turn);
			// One petal: its edge follows the bands out and back, so each is the sound's shape.
			for (let layer = 0; layer < f.o.layers; layer++) {
				const scale = 1 - layer * 0.38;
				ctx.beginPath();
				const steps = 24;
				const point = (i: number, side: number) => {
					const along = i / steps;
					const level = at(bands, Math.floor(along * 30) + layer * 4);
					const length = base * 0.3 + along * base * (0.2 + level * 0.7) * scale;
					const width = Math.sin(along * Math.PI) * base * (0.1 + level * 0.12 + bass * 0.05) * scale;
					return { x: length, y: side * width };
				};
				for (let i = 0; i <= steps; i++) {
					const q = point(i, 1);
					if (i === 0) ctx.moveTo(q.x, q.y);
					else ctx.lineTo(q.x, q.y);
				}
				for (let i = steps; i >= 0; i--) {
					const q = point(i, -1);
					ctx.lineTo(q.x, q.y);
				}
				ctx.closePath();
				const gradient = ctx.createLinearGradient(base * 0.3, 0, base * 1.2, 0);
				gradient.addColorStop(0, f.color(layer === 0 ? 0 : 2, 0.05));
				gradient.addColorStop(1, f.color(layer === 0 ? 1 : 0, 0.34 + beat * 0.3, 4));
				ctx.fillStyle = gradient;
				ctx.fill();
				ctx.strokeStyle = f.color(layer === 0 ? 1 : 2, 0.7, 12);
				ctx.lineWidth = 1.5;
				ctx.stroke();
			}
			ctx.restore();
		}
	}
};

// Shapes rushing towards you down a tunnel, faster and brighter with the bass.
const tunnel: Look = {
	id: 'tunnel',
	label: 'Tunnel',
	options: [
		range('sides', 'Sides', 6, 3, 8, 1),
		range('rings', 'Rings', 16, 8, 28, 1),
		range('thickness', 'Thickness', 1, 0.4, 3, 0.05),
		toggle('spin', 'Spin', true),
	],
	cover: true,
	create: () => ({ offset: 0 }),
	draw(f, state: { offset: number }) {
		const { ctx, w, h, dt, bass, beat, t } = f;
		const cx = w / 2;
		const cy = h / 2;
		const reach = Math.hypot(w, h) / 2;
		state.offset = (state.offset + dt * (0.1 + bass * 0.55 + beat * 0.25)) % 1;
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineJoin = 'round';
		const rings = f.o.rings;
		for (let i = 0; i < rings; i++) {
			const z = (i / rings + state.offset) % 1;
			const radius = z * z * reach * 1.05;
			const sides = f.o.sides;
			const turn = (f.o.spin ? t * 0.2 : 0) + z * (0.6 + bass * 1.4);
			ctx.beginPath();
			for (let k = 0; k <= sides; k++) {
				const angle = turn + (k / sides) * Math.PI * 2;
				const x = cx + Math.cos(angle) * radius;
				const y = cy + Math.sin(angle) * radius;
				if (k === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			}
			ctx.strokeStyle = f.blend(z, Math.min(1, z * 1.6) * (0.5 + beat * 0.4), 6);
			ctx.lineWidth = (1 + z * (3 + bass * 5)) * f.o.thickness;
			ctx.stroke();
		}
	}
};

type Star = { a: number; r: number; speed: number; color: number };

// A field of stars flying past, in the colours of the cover, streaking on the bass.
const warp: Look = {
	id: 'warp',
	label: 'Warp',
	options: [
		range('stars', 'Stars', 260, 80, 500, 20),
		range('streak', 'Streak length', 1, 0.3, 2.2, 0.05),
		range('size', 'Size', 1, 0.5, 2.5, 0.05),
	],
	cover: true,
	trail: 0.55,
	create: () => ({ stars: [] as Star[] }),
	draw(f, state: { stars: Star[] }) {
		const { ctx, w, h, dt, bass, beat, treble } = f;
		const cx = w / 2;
		const cy = h / 2;
		const reach = Math.hypot(w, h) / 2;
		if (state.stars.length > f.o.stars) state.stars.length = f.o.stars;
		while (state.stars.length < f.o.stars) {
			state.stars.push({ a: Math.random() * Math.PI * 2, r: Math.random() * reach * 0.5, speed: 0.3 + Math.random() * 0.9, color: Math.random() });
		}
		const boost = 0.25 + bass * 2.2 + beat * 1.5;
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineCap = 'round';
		for (const star of state.stars) {
			const before = star.r;
			star.r += (8 + star.r * 1.4) * star.speed * boost * dt;
			if (star.r > reach) {
				star.r = 2 + Math.random() * 20;
				star.a = Math.random() * Math.PI * 2;
				continue;
			}
			const from = before * (1 - Math.min(0.9, (0.1 + boost * 0.08) * f.o.streak));
			ctx.strokeStyle = f.blend(star.color, Math.min(1, 0.25 + star.r / reach), 12);
			ctx.lineWidth = (1 + (star.r / reach) * (2 + treble * 3)) * f.o.size;
			ctx.beginPath();
			ctx.moveTo(cx + Math.cos(star.a) * from, cy + Math.sin(star.a) * from);
			ctx.lineTo(cx + Math.cos(star.a) * star.r, cy + Math.sin(star.a) * star.r);
			ctx.stroke();
		}
	}
};

// Two strands twisting round each other, with a rung between them for each slice of the sound.
const helix: Look = {
	id: 'helix',
	label: 'Helix',
	options: [
		range('rungs', 'Rungs', 56, 20, 100, 2),
		range('twists', 'Twists', 2, 1, 8, 0.5),
		range('height', 'Height', 1, 0.5, 1.6, 0.05),
		range('thickness', 'Strand thickness', 3, 1, 8, 0.5),
		toggle('strands', 'Strands', true),
		toggle('dots', 'Dots', true),
	],
	rotatable: true,
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, bass, t } = f;
		const margin = Math.max(24, w * 0.06);
		const rungs = f.o.rungs;
		const amplitude = h * (0.2 + bass * 0.12) * f.o.height;
		const mid = h / 2;
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineCap = 'round';
		const phase = (x: number) => (x / w) * Math.PI * 2 * f.o.twists + t * 1.6;
		const strand = (sign: number) => {
			ctx.beginPath();
			for (let i = 0; i <= 120; i++) {
				const x = margin + (i / 120) * (w - margin * 2);
				const y = mid + Math.sin(phase(x)) * amplitude * sign;
				if (i === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			}
			ctx.strokeStyle = across(ctx, f, margin, w - margin, 0.8, 8);
			ctx.lineWidth = f.o.thickness;
			ctx.stroke();
		};
		for (let i = 0; i < rungs; i++) {
			const x = margin + (i / (rungs - 1)) * (w - margin * 2);
			const depth = Math.cos(phase(x));
			const level = slice(bands, i, rungs);
			const y1 = mid + Math.sin(phase(x)) * amplitude;
			const y2 = mid - Math.sin(phase(x)) * amplitude;
			ctx.strokeStyle = f.blend(i / rungs, 0.15 + level * 0.7);
			ctx.lineWidth = 2 + level * 3;
			ctx.beginPath();
			ctx.moveTo(x, y1);
			ctx.lineTo(x, y2);
			ctx.stroke();
			for (const y of f.o.dots ? [y1, y2] : []) {
				ctx.fillStyle = f.blend(i / rungs, 0.9, 14);
				ctx.beginPath();
				ctx.arc(x, y, 2.5 + (depth + 1) * 2 + level * 3, 0, Math.PI * 2);
				ctx.fill();
			}
		}
		if (f.o.strands) {
			strand(1);
			strand(-1);
		}
	}
};

// The last few seconds of the sound as a picture that scrolls past, low pitches at the bottom, loud parts bright.
const spectrogram: Look = {
	id: 'spectrogram',
	label: 'Spectrogram',
	options: [
		range('scroll', 'Scroll speed', 3, 1, 6, 1),
		range('contrast', 'Contrast', 2.6, 1, 4, 0.1),
		toggle('frame', 'Frame', true),
	],
	cover: false,
	create: () => ({ strip: null as HTMLCanvasElement | null, skip: 0 }),
	draw(f, state: { strip: HTMLCanvasElement | null; skip: number }) {
		const { ctx, w, h, bands } = f;
		const margin = Math.max(20, w * 0.04);
		const area = { x: margin, y: h * 0.12, w: w - margin * 2, h: h * 0.7 };
		const step = f.o.scroll;
		if (!state.strip || state.strip.width !== Math.round(area.w) || state.strip.height !== Math.round(area.h)) {
			state.strip = document.createElement('canvas');
			state.strip.width = Math.max(1, Math.round(area.w));
			state.strip.height = Math.max(1, Math.round(area.h));
		}
		const strip = state.strip;
		const sctx = strip.getContext('2d');
		if (!sctx) return;
		// A new column every few frames; the picture slides left to make room.
		if (state.skip++ % 2 === 0) {
			sctx.globalCompositeOperation = 'copy';
			sctx.drawImage(strip, -step, 0);
			sctx.globalCompositeOperation = 'source-over';
			const row = strip.height / BANDS;
			for (let i = 0; i < BANDS; i++) {
				// Raised to a power so the quiet parts stay dark and the loud ones stand out.
				const level = at(bands, i) ** f.o.contrast;
				sctx.fillStyle = level < 0.03 ? 'rgba(0,0,0,0)' : f.blend(level, 0.1 + level * 0.9, level * 12);
				sctx.clearRect(strip.width - step, strip.height - (i + 1) * row, step, row + 1);
				sctx.fillRect(strip.width - step, strip.height - (i + 1) * row, step, row + 1);
			}
		}
		ctx.drawImage(strip, area.x, area.y);
		ctx.strokeStyle = 'rgba(255,255,255,0.12)';
		if (f.o.frame) ctx.strokeRect(area.x + 0.5, area.y + 0.5, area.w - 1, area.h - 1);
	}
};

// An old-style sunset over a grid that runs away to the horizon, with the sound as the mountains on it.
const synthwave: Look = {
	id: 'synthwave',
	label: 'Synthwave',
	options: [
		range('horizon', 'Horizon', 0.52, 0.35, 0.7, 0.01),
		range('lines', 'Floor lines', 12, 6, 20, 1),
		toggle('sun', 'Sun', true),
		toggle('mountains', 'Mountains', true),
		toggle('grid', 'Floor grid', true),
	],
	cover: false,
	create: () => ({ offset: 0 }),
	draw(f, state: { offset: number }) {
		const { ctx, w, h, bands, bass, beat, dt } = f;
		const horizon = h * f.o.horizon;
		const cx = w / 2;
		state.offset = (state.offset + dt * (0.35 + bass * 1.2)) % 1;
		// The sun, with the dark stripes cut across its lower half.
		const radius = f.o.sun ? Math.min(w, h) * (0.2 + bass * 0.03 + beat * 0.02) : 0;
		const sun = ctx.createLinearGradient(0, horizon - radius, 0, horizon);
		sun.addColorStop(0, f.color(1, 0.95, 10));
		sun.addColorStop(1, f.color(0, 0.95, 4));
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, 0, w, horizon);
		ctx.clip();
		ctx.fillStyle = sun;
		ctx.beginPath();
		ctx.arc(cx, horizon - radius * 0.35, radius, 0, Math.PI * 2);
		ctx.fill();
		ctx.globalCompositeOperation = 'destination-out';
		for (let i = 0; i < 6; i++) {
			const y = horizon - radius * 0.7 + i * radius * 0.17;
			ctx.fillRect(0, y, w, 1 + i * 1.4);
		}
		ctx.restore();
		// The mountains: the bands, mirrored, standing on the horizon.
		ctx.beginPath();
		ctx.moveTo(0, horizon);
		const count = 48;
		for (let i = 0; i <= count; i++) {
			const x = (i / count) * w;
			const side = Math.abs(i / count - 0.5) * 2;
			const level = at(bands, Math.min(BANDS - 1, Math.floor(side * 40)));
			ctx.lineTo(x, horizon - (f.o.mountains ? level * h * 0.28 * (0.25 + side * 0.9) : 0));
		}
		ctx.lineTo(w, horizon);
		ctx.closePath();
		ctx.fillStyle = f.color(2, 0.55, -18);
		ctx.fill();
		ctx.strokeStyle = f.color(2, 1, 12);
		ctx.lineWidth = 2;
		ctx.stroke();
		// The floor: lines to a point on the horizon, and lines across that move towards you.
		ctx.globalCompositeOperation = 'lighter';
		ctx.strokeStyle = f.color(1, 0.55, 6);
		ctx.lineWidth = 1.5;
		for (let i = -14; i <= 14 && f.o.grid; i++) {
			ctx.beginPath();
			ctx.moveTo(cx + i * 12, horizon);
			ctx.lineTo(cx + i * w * 0.16, h);
			ctx.stroke();
		}
		for (let i = 0; i < f.o.lines && f.o.grid; i++) {
			const z = (i / f.o.lines + state.offset / f.o.lines) % 1;
			const y = horizon + (z * z) * (h - horizon);
			ctx.strokeStyle = f.color(0, 0.15 + z * 0.55 + beat * 0.2, 6);
			ctx.beginPath();
			ctx.moveTo(0, y);
			ctx.lineTo(w, y);
			ctx.stroke();
		}
	}
};

// Soft blobs of colour that drift about and swell with the part of the sound that is theirs, running into one another.
const blobs: Look = {
	id: 'blobs',
	label: 'Blobs',
	options: [
		range('count', 'Blobs', 7, 3, 12, 1),
		range('size', 'Size', 1, 0.5, 2, 0.05),
		range('drift', 'Drift', 1, 0.2, 2.5, 0.05),
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, bands, t, beat } = f;
		const base = Math.min(w, h);
		ctx.globalCompositeOperation = 'lighter';
		const count = f.o.count;
		for (let i = 0; i < count; i++) {
			const level = slice(bands, i, count);
			const x = w / 2 + Math.sin(t * f.o.drift * (0.3 + i * 0.07) + i * 1.9) * w * 0.32;
			const y = h / 2 + Math.cos(t * f.o.drift * (0.4 + i * 0.05) + i * 2.4) * h * 0.28;
			const radius = base * (0.12 + level * 0.2 + beat * 0.03) * f.o.size;
			const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
			gradient.addColorStop(0, f.color(i, 0.75 + level * 0.25, 6));
			gradient.addColorStop(0.55, f.color(i, 0.3, 0));
			gradient.addColorStop(1, f.color(i, 0));
			ctx.fillStyle = gradient;
			ctx.beginPath();
			ctx.arc(x, y, radius, 0, Math.PI * 2);
			ctx.fill();
		}
	}
};

// Rays from the middle, each as long as its slice of the sound is loud, turning slowly.
const sunburst: Look = {
	id: 'sunburst',
	label: 'Sunburst',
	options: [
		range('rays', 'Rays', 64, 16, 128, 8),
		range('length', 'Length', 1, 0.5, 1.6, 0.05),
		toggle('spin', 'Spin', true),
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, bands, t, beat } = f;
		const cx = w / 2;
		const cy = h / 2;
		const reach = Math.hypot(w, h) / 2;
		const rays = f.o.rays;
		ctx.globalCompositeOperation = 'lighter';
		for (let i = 0; i < rays; i++) {
			const half = i < rays / 2 ? i : rays - 1 - i;
			const level = slice(bands, half, rays / 2);
			const angle = (i / rays) * Math.PI * 2 + (f.o.spin ? t * 0.07 : 0);
			const length = Math.min(w, h) * 0.22 + level * reach * 0.7 * f.o.length;
			const spread = (Math.PI / rays) * 0.55;
			const gradient = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.2, cx, cy, length);
			gradient.addColorStop(0, f.blend(i / rays, 0.5 + beat * 0.3, 6));
			gradient.addColorStop(1, f.blend(i / rays, 0));
			ctx.fillStyle = gradient;
			ctx.beginPath();
			ctx.moveTo(cx, cy);
			ctx.arc(cx, cy, length, angle - spread, angle + spread);
			ctx.closePath();
			ctx.fill();
		}
	}
};

// Beams of light fanning up from the bottom, sweeping, each lit by a part of the sound.
const lasers: Look = {
	id: 'lasers',
	label: 'Lasers',
	options: [
		range('beams', 'Beams', 18, 6, 40, 2),
		range('spread', 'Spread', 1.05, 0.4, 1.6, 0.05),
		range('width', 'Width', 1, 0.4, 3, 0.05),
		toggle('sweep', 'Sweep', true),
		choice('origin', 'From', 'bottom', [['bottom', 'The bottom'], ['top', 'The top'], ['center', 'The middle']]),
	],
	cover: true,
	trail: 0.7,
	draw(f) {
		const { ctx, w, h, bands, bass, t } = f;
		const beams = f.o.beams;
		const source = { x: w / 2, y: f.o.origin === 'top' ? h * 0.02 : f.o.origin === 'center' ? h / 2 : h * 0.98 };
		const down = f.o.origin === 'top' ? 1 : -1;
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineCap = 'round';
		const sweep = f.o.sweep ? Math.sin(t * 0.7) * 0.25 : 0;
		for (let i = 0; i < beams; i++) {
			const level = slice(bands, i, beams);
			const spread = ((i / (beams - 1)) - 0.5) * 2;
			const angle =
				f.o.origin === 'center'
					? (i / beams) * Math.PI * 2 + sweep
					: down * (Math.PI / 2) + spread * f.o.spread + sweep * (i % 2 ? 1 : -1);
			const length = Math.hypot(w, h) * (0.35 + level * 0.65);
			const x = source.x + Math.cos(angle) * length;
			const y = source.y + Math.sin(angle) * length;
			ctx.strokeStyle = f.blend(i / (beams - 1), 0.12 + level * 0.3);
			ctx.lineWidth = (10 + bass * 10) * f.o.width;
			ctx.beginPath();
			ctx.moveTo(source.x, source.y);
			ctx.lineTo(x, y);
			ctx.stroke();
			ctx.strokeStyle = f.blend(i / (beams - 1), 0.5 + level * 0.5, 14);
			ctx.lineWidth = 2 * f.o.width;
			ctx.stroke();
		}
	}
};

type Drop = { y: number; speed: number; length: number };

// Streaks of light falling down the screen, a column to each slice of the sound; the louder it is, the faster and brighter.
const rain: Look = {
	id: 'rain',
	label: 'Rain',
	options: [
		range('columns', 'Columns', 48, 16, 96, 4),
		range('length', 'Streak length', 1, 0.4, 2.2, 0.05),
		range('thickness', 'Thickness', 1, 0.4, 3, 0.05),
		toggle('heads', 'Bright tips', true),
	],
	cover: true,
	trail: 0.6,
	create: () => ({ drops: [] as Drop[] }),
	draw(f, state: { drops: Drop[] }) {
		const { ctx, w, h, bands, dt, beat } = f;
		const columns = f.o.columns;
		while (state.drops.length < columns) {
			state.drops.push({ y: Math.random() * h, speed: 0.4 + Math.random() * 0.8, length: 50 + Math.random() * 110 });
		}
		const margin = Math.max(16, w * 0.03);
		const step = (w - margin * 2) / columns;
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineCap = 'round';
		for (let c = 0; c < columns; c++) {
			const drop = state.drops[c]!;
			const level = slice(bands, c, columns);
			drop.y += drop.speed * h * (0.25 + level * 1.1 + beat * 0.4) * dt;
			if (drop.y - drop.length * f.o.length > h) {
				drop.y = -10;
				drop.speed = 0.4 + Math.random() * 0.8;
				drop.length = 50 + Math.random() * 110;
			}
			const x = margin + c * step + step / 2;
			const gradient = ctx.createLinearGradient(0, drop.y - drop.length * f.o.length, 0, drop.y);
			gradient.addColorStop(0, f.blend(c / columns, 0));
			gradient.addColorStop(1, f.blend(c / columns, 0.4 + level * 0.6, 14));
			ctx.strokeStyle = gradient;
			ctx.lineWidth = (2 + level * 3) * f.o.thickness;
			ctx.beginPath();
			ctx.moveTo(x, drop.y - drop.length * f.o.length);
			ctx.lineTo(x, drop.y);
			ctx.stroke();
			ctx.fillStyle = 'rgba(255,255,255,0.85)';
			ctx.beginPath();
			ctx.arc(x, drop.y, f.o.heads ? 1.5 + level * 2 : 0, 0, Math.PI * 2);
			ctx.fill();
		}
	}
};

type Ember = { x: number; y: number; vx: number; vy: number; life: number; color: number; size: number };

// Bursts of light that open in the sky on the beat and fall as sparks.
const fireworks: Look = {
	id: 'fireworks',
	label: 'Fireworks',
	options: [
		range('size', 'Burst size', 46, 20, 120, 2),
		range('interval', 'Bursts every', 1.6, 0.6, 4, 0.1),
		range('gravity', 'Gravity', 0.22, 0, 1, 0.02),
		toggle('idle', 'Bursts without a beat', true),
	],
	cover: true,
	trail: 0.82,
	create: () => ({ list: [] as Ember[], next: 0 }),
	draw(f, state: { list: Ember[]; next: number }) {
		const { ctx, w, h, dt, hit, t, playing, bass } = f;
		const base = Math.min(w, h);
		const burst = () => {
			const x = w * (0.15 + Math.random() * 0.7);
			const y = h * (0.15 + Math.random() * 0.4);
			const color = Math.random();
			const count = Math.round(f.o.size + bass * 30);
			for (let i = 0; i < count && state.list.length < 700; i++) {
				const angle = (i / count) * Math.PI * 2 + Math.random() * 0.2;
				const speed = base * (0.22 + Math.random() * 0.3);
				state.list.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color: (color + Math.random() * 0.25) % 1, size: 1.5 + Math.random() * 2 });
			}
		};
		if (hit || (f.o.idle && playing && t - state.next > f.o.interval)) {
			burst();
			state.next = t;
		}
		const frames = Math.min(4, dt * 60);
		for (const ember of state.list) {
			ember.vy += base * f.o.gravity * dt;
			ember.vx *= 0.985 ** frames;
			ember.vy *= 0.99 ** frames;
			ember.x += ember.vx * dt;
			ember.y += ember.vy * dt;
			ember.life -= dt * 0.55;
		}
		state.list = state.list.filter((ember) => ember.life > 0);
		ctx.globalCompositeOperation = 'lighter';
		for (const ember of state.list) {
			ctx.fillStyle = f.blend(ember.color, ember.life, 12);
			ctx.beginPath();
			ctx.arc(ember.x, ember.y, ember.size * (0.4 + ember.life * 0.8), 0, Math.PI * 2);
			ctx.fill();
		}
	}
};

// Drops thrown up from the bottom and falling back in arcs, higher with the bass.
const fountain: Look = {
	id: 'fountain',
	label: 'Fountain',
	options: [
		range('amount', 'Amount', 1, 0.3, 2.5, 0.05),
		range('height', 'Height', 1, 0.5, 1.6, 0.05),
		range('spread', 'Spread', 1, 0.3, 2.5, 0.05),
		range('size', 'Drop size', 1, 0.5, 2.5, 0.05),
		choice('origin', 'From', 'center', [['center', 'The middle'], ['sides', 'Both sides']]),
	],
	cover: true,
	trail: 0.78,
	create: () => ({ list: [] as Ember[] }),
	draw(f, state: { list: Ember[] }) {
		const { ctx, w, h, dt, bass, treble, beat, playing } = f;
		const base = Math.min(w, h);
		const make = (count: number) => {
			for (let i = 0; i < count && state.list.length < 520; i++) {
				const spread = (Math.random() - 0.5) * 2;
				state.list.push({
					x: (f.o.origin === 'sides' ? (Math.random() < 0.5 ? w * 0.25 : w * 0.75) : w / 2) + spread * base * 0.04,
					y: h * 0.93,
					vx: spread * base * (0.18 + treble * 0.35) * f.o.spread,
					vy: -base * (0.75 + bass * 0.9 + beat * 0.4) * f.o.height * (0.65 + Math.random() * 0.5),
					life: 1,
					color: Math.random(),
					size: (2 + Math.random() * 3) * f.o.size
				});
			}
		};
		if (playing) make(Math.round((2 + bass * 9 + beat * 14) * f.o.amount));
		for (const drop of state.list) {
			drop.vy += base * 1.15 * dt;
			drop.x += drop.vx * dt;
			drop.y += drop.vy * dt;
			drop.life -= dt * 0.35;
		}
		state.list = state.list.filter((drop) => drop.life > 0 && drop.y < h);
		ctx.globalCompositeOperation = 'lighter';
		for (const drop of state.list) {
			ctx.fillStyle = f.blend(drop.color, 0.3 + drop.life * 0.7, 10);
			ctx.beginPath();
			ctx.arc(drop.x, drop.y, drop.size, 0, Math.PI * 2);
			ctx.fill();
		}
	}
};

// A radar: a sweep going round, and the sound as a shape on it, the low pitches at the top.
const radar: Look = {
	id: 'radar',
	label: 'Radar',
	options: [
		range('size', 'Size', 1, 0.6, 1.4, 0.05),
		toggle('grid', 'Grid', true),
		toggle('sweep', 'Sweep', true),
		toggle('fill', 'Fill', true),
	],
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, t, beat } = f;
		const cx = w / 2;
		const cy = h / 2 - h * 0.02;
		const radius = Math.min(w, h) * 0.4 * f.o.size;
		ctx.lineWidth = 1;
		for (let i = 1; i <= 4 && f.o.grid; i++) {
			ctx.strokeStyle = `rgba(255,255,255,${0.07 + (i === 4 ? 0.06 : 0)})`;
			ctx.beginPath();
			ctx.arc(cx, cy, (radius * i) / 4, 0, Math.PI * 2);
			ctx.stroke();
		}
		for (let i = 0; i < 12 && f.o.grid; i++) {
			const angle = (i / 12) * Math.PI * 2;
			ctx.strokeStyle = 'rgba(255,255,255,0.06)';
			ctx.beginPath();
			ctx.moveTo(cx, cy);
			ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
			ctx.stroke();
		}
		ctx.globalCompositeOperation = 'lighter';
		// The sweep: a wedge fading out behind the line.
		const sweep = t * 1.3;
		for (let i = 0; i < 18 && f.o.sweep; i++) {
			ctx.fillStyle = f.color(1, 0.22 * (1 - i / 18), 6);
			ctx.beginPath();
			ctx.moveTo(cx, cy);
			ctx.arc(cx, cy, radius, sweep - (i + 1) * 0.04, sweep - i * 0.04);
			ctx.closePath();
			ctx.fill();
		}
		ctx.strokeStyle = f.color(1, 1, 18);
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.moveTo(cx, cy);
		ctx.lineTo(cx + Math.cos(sweep) * radius, cy + Math.sin(sweep) * radius);
		if (f.o.sweep) ctx.stroke();
		// The sound: a closed shape, mirrored so it has no seam.
		const count = BANDS * 2;
		ctx.beginPath();
		for (let i = 0; i <= count; i++) {
			const index = i < BANDS ? i : count - 1 - i;
			const angle = -Math.PI / 2 + (i / count) * Math.PI * 2;
			const r = radius * (0.18 + at(bands, Math.max(0, Math.min(BANDS - 1, index))) * (0.8 + beat * 0.1));
			const x = cx + Math.cos(angle) * r;
			const y = cy + Math.sin(angle) * r;
			if (i === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.closePath();
		ctx.fillStyle = f.color(0, 0.22, 2);
		if (f.o.fill) ctx.fill();
		ctx.strokeStyle = f.color(0, 0.95, 12);
		ctx.lineWidth = 2;
		ctx.stroke();
	}
};

type Bolt = { points: { x: number; y: number }[]; age: number; branch: { x: number; y: number }[] };

/** A jagged line between two points, by moving the middle sideways again and again. */
function jag(from: { x: number; y: number }, to: { x: number; y: number }, offset: number, depth = 6): { x: number; y: number }[] {
	if (depth === 0) return [from, to];
	const mid = { x: (from.x + to.x) / 2 + (Math.random() - 0.5) * offset, y: (from.y + to.y) / 2 + (Math.random() - 0.5) * offset * 0.3 };
	return [...jag(from, mid, offset / 2, depth - 1).slice(0, -1), ...jag(mid, to, offset / 2, depth - 1)];
}

// A bolt of lightning across the screen on each beat, with the sky flashing behind it.
const lightning: Look = {
	id: 'lightning',
	label: 'Lightning',
	options: [
		range('interval', 'Bolt every', 2.2, 0.8, 5, 0.1),
		range('thickness', 'Thickness', 1, 0.4, 3, 0.05),
		toggle('branches', 'Branches', true),
		toggle('flash', 'Sky flash', true),
		toggle('idle', 'Bolts without a beat', true),
	],
	cover: true,
	create: () => ({ bolts: [] as Bolt[], next: 0 }),
	draw(f, state: { bolts: Bolt[]; next: number }) {
		const { ctx, w, h, dt, hit, t, playing, beat, bass } = f;
		if (hit || (f.o.idle && playing && t - state.next > f.o.interval)) {
			const x = w * (0.2 + Math.random() * 0.6);
			const end = { x: x + (Math.random() - 0.5) * w * 0.3, y: h * 0.86 };
			const points = jag({ x, y: 0 }, end, w * 0.22);
			const split = points[Math.floor(points.length * (0.3 + Math.random() * 0.3))]!;
			const branch = jag(split, { x: split.x + (Math.random() - 0.5) * w * 0.35, y: h * 0.75 }, w * 0.14, 5);
			state.bolts.push({ points, branch, age: 0 });
			state.next = t;
		}
		const sky = ctx.createRadialGradient(w / 2, 0, 0, w / 2, 0, h);
		sky.addColorStop(0, f.color(1, 0.12 + beat * 0.3 + bass * 0.1));
		sky.addColorStop(1, f.color(1, 0));
		ctx.fillStyle = sky;
		if (f.o.flash) ctx.fillRect(0, 0, w, h);
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineJoin = 'round';
		state.bolts = state.bolts.filter((bolt) => bolt.age < 1);
		for (const bolt of state.bolts) {
			bolt.age += dt * 2.6;
			const alpha = Math.max(0, 1 - bolt.age);
			for (const [line, width] of [[bolt.points, 1], [bolt.branch, 0.6]] as const) {
				if (!f.o.branches && width < 1) continue;
				ctx.beginPath();
				line.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)));
				ctx.strokeStyle = f.color(0, alpha * 0.3);
				ctx.lineWidth = 14 * width * f.o.thickness;
				ctx.stroke();
				ctx.strokeStyle = f.color(1, alpha, 25);
				ctx.lineWidth = 2.5 * width * f.o.thickness;
				ctx.stroke();
			}
		}
	}
};

// How loud the song has been for the last few seconds, as bars mirrored round a line, the newest on the right.
const loudness: Look = {
	id: 'loudness',
	label: 'Loudness',
	options: [
		range('bars', 'Bars', 110, 40, 160, 5),
		range('gap', 'Gap', 0.38, 0.05, 0.7, 0.01),
		range('height', 'Height', 1, 0.5, 1.6, 0.05),
		range('scroll', 'Slowness', 3, 1, 8, 1),
		toggle('mirror', 'Mirrored', true),
		toggle('marker', 'Present marker', true),
	],
	rotatable: true,
	cover: false,
	create: () => ({ history: new Float32Array(160), skip: 0 }),
	draw(f, state: { history: Float32Array; skip: number }) {
		const { ctx, w, h, bass, mid, treble } = f;
		if (state.skip++ % f.o.scroll === 0) {
			state.history.copyWithin(0, 1);
			state.history[state.history.length - 1] = clamp(bass * 0.5 + mid * 0.8 + treble * 0.4);
		}
		const count = f.o.bars;
		const offset = state.history.length - count;
		const margin = Math.max(24, w * 0.06);
		const step = (w - margin * 2) / count;
		const width = step * (1 - f.o.gap);
		ctx.globalCompositeOperation = 'lighter';
		for (let i = 0; i < count; i++) {
			const level = state.history[offset + i] ?? 0;
			const half = 3 + level * h * 0.36 * f.o.height;
			ctx.fillStyle = f.blend(i / count, 0.35 + (i / count) * 0.6, 4);
			roundBar(ctx, margin + i * step + (step - width) / 2, f.o.mirror ? h / 2 - half : h * 0.75 - half * 2, width, half * 2);
		}
		// The present, marked at the right edge.
		ctx.fillStyle = 'rgba(255,255,255,0.7)';
		if (f.o.marker) ctx.fillRect(w - margin + 4, h * 0.25, 2, h * 0.5);
	}
};

// A star whose points are the sound, turning slowly with a smaller one turning the other way inside it.
const star: Look = {
	id: 'star',
	label: 'Star',
	options: [
		range('points', 'Points', 28, 8, 64, 2),
		range('size', 'Size', 1, 0.6, 1.5, 0.05),
		range('inner', 'Depth', 0.2, 0.05, 0.5, 0.01),
		range('layers', 'Layers', 2, 1, 2, 1),
		toggle('spin', 'Spin', true),
	],
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, t, beat } = f;
		const cx = w / 2;
		const cy = h / 2;
		const base = Math.min(w, h) * 0.5 * f.o.size;
		const points = f.o.points;
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineJoin = 'round';
		const draw = (scale: number, turn: number, colorIndex: number, alpha: number) => {
			ctx.beginPath();
			for (let i = 0; i < points * 2; i++) {
				const spike = i % 2 === 0;
				const index = Math.min(BANDS - 1, Math.floor(((i >> 1) < points / 2 ? i >> 1 : points - 1 - (i >> 1)) * (56 / (points / 2))));
				const level = at(bands, index);
				const r = base * scale * (spike ? 0.28 + level * 0.62 + beat * 0.05 : f.o.inner);
				const angle = turn + (i / (points * 2)) * Math.PI * 2;
				const x = cx + Math.cos(angle) * r;
				const y = cy + Math.sin(angle) * r;
				if (i === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			}
			ctx.closePath();
			const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, base * scale);
			gradient.addColorStop(0, f.color(colorIndex + 1, alpha * 0.9, 8));
			gradient.addColorStop(1, f.color(colorIndex, alpha * 0.15));
			ctx.fillStyle = gradient;
			ctx.fill();
			ctx.strokeStyle = f.color(colorIndex, 0.9, 14);
			ctx.lineWidth = 1.8;
			ctx.stroke();
		};
		const spin = f.o.spin ? t : 0;
		draw(1, spin * 0.18, 0, 0.7);
		if (f.o.layers >= 2) draw(0.55, -spin * 0.27, 2, 0.8);
	}
};

// Flames along the bottom, each as tall as its slice of the sound is loud, flickering.
const flames: Look = {
	id: 'flames',
	label: 'Flames',
	options: [
		range('columns', 'Flames', 40, 16, 80, 2),
		range('height', 'Height', 1, 0.5, 1.5, 0.05),
		range('sway', 'Sway', 1, 0, 2.5, 0.05),
		range('layers', 'Layers', 2, 1, 3, 1),
		choice('edge', 'From', 'bottom', [['bottom', 'The bottom'], ['top', 'The top']]),
	],
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, t, beat } = f;
		const count = f.o.columns;
		const floor = h * 0.95;
		if (f.o.edge === 'top') {
			ctx.translate(0, h);
			ctx.scale(1, -1);
		}
		const step = w / count;
		ctx.globalCompositeOperation = 'lighter';
		for (let layer = 0; layer < f.o.layers; layer++) {
			for (let i = 0; i < count; i++) {
				const level = slice(bands, i, count);
				const flicker = Math.sin(t * 9 + i * 1.7 + layer * 2) * 0.08 + Math.sin(t * 5.3 + i * 0.9) * 0.06;
				const height = h * (0.08 + level * 0.62 + flicker + beat * 0.05) * f.o.height * (1 - layer * 0.3);
				const x = i * step + step / 2;
				const sway = Math.sin(t * 3 + i) * step * 0.4 * f.o.sway;
				const gradient = ctx.createLinearGradient(0, floor, 0, floor - height);
				gradient.addColorStop(0, f.color(layer ? 1 : 0, 0.75, 0));
				gradient.addColorStop(0.6, f.color(layer ? 2 : 1, 0.35, 8));
				gradient.addColorStop(1, f.color(2, 0, 14));
				ctx.fillStyle = gradient;
				ctx.beginPath();
				ctx.moveTo(x - step * 0.95, floor);
				ctx.quadraticCurveTo(x - step * 0.4, floor - height * 0.45, x + sway, floor - height);
				ctx.quadraticCurveTo(x + step * 0.4, floor - height * 0.45, x + step * 0.95, floor);
				ctx.closePath();
				ctx.fill();
			}
		}
	}
};

type Node = { x: number; y: number; vx: number; vy: number };

// Points drifting about, joined when they come close, pushed apart by each beat and glowing with the sound.
const network: Look = {
	id: 'network',
	label: 'Network',
	options: [
		range('nodes', 'Points', 52, 20, 120, 2),
		range('distance', 'Link distance', 1, 0.5, 2, 0.05),
		range('size', 'Dot size', 1, 0.5, 2.5, 0.05),
		toggle('lines', 'Links', true),
	],
	cover: true,
	create: () => ({ nodes: [] as Node[] }),
	draw(f, state: { nodes: Node[] }) {
		const { ctx, w, h, bands, dt, hit, treble, mid } = f;
		const base = Math.min(w, h);
		if (state.nodes.length > f.o.nodes) state.nodes.length = f.o.nodes;
		while (state.nodes.length < f.o.nodes) {
			state.nodes.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * base * 0.1, vy: (Math.random() - 0.5) * base * 0.1 });
		}
		const reach = base * (0.16 + treble * 0.16) * f.o.distance;
		for (const node of state.nodes) {
			if (hit) {
				const dx = node.x - w / 2;
				const dy = node.y - h / 2;
				const d = Math.hypot(dx, dy) || 1;
				node.vx += (dx / d) * base * 0.35;
				node.vy += (dy / d) * base * 0.35;
			}
			node.vx *= 0.985;
			node.vy *= 0.985;
			// Never quite still.
			node.vx += (Math.random() - 0.5) * base * 0.02 * dt * 60;
			node.vy += (Math.random() - 0.5) * base * 0.02 * dt * 60;
			node.x += node.vx * dt;
			node.y += node.vy * dt;
			if (node.x < 0 || node.x > w) node.vx *= -1;
			if (node.y < 0 || node.y > h) node.vy *= -1;
			node.x = clamp(node.x, 0, w);
			node.y = clamp(node.y, 0, h);
		}
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineWidth = 1.2;
		for (let i = 0; i < state.nodes.length; i++) {
			const a = state.nodes[i]!;
			for (let j = i + 1; j < state.nodes.length; j++) {
				const b = state.nodes[j]!;
				const d = Math.hypot(a.x - b.x, a.y - b.y);
				if (f.o.lines && d < reach) {
					ctx.strokeStyle = f.blend(i / state.nodes.length, (1 - d / reach) * (0.3 + mid * 0.7));
					ctx.beginPath();
					ctx.moveTo(a.x, a.y);
					ctx.lineTo(b.x, b.y);
					ctx.stroke();
				}
			}
		}
		state.nodes.forEach((node, i) => {
			const level = at(bands, (i * 5) % BANDS);
			ctx.fillStyle = f.blend(i / state.nodes.length, 0.7 + level * 0.3, 12);
			ctx.beginPath();
			ctx.arc(node.x, node.y, (2 + level * 7) * f.o.size, 0, Math.PI * 2);
			ctx.fill();
		});
	}
};

// A honeycomb that lights up from the middle outwards: the low pitches in the middle, the high ones at the edge.
const hive: Look = {
	id: 'hive',
	label: 'Hive',
	options: [
		range('cells', 'Cells across', 11, 6, 20, 1),
		choice('from', 'Spreads from', 'center', [['center', 'The middle'], ['left', 'The left'], ['bottom', 'The bottom']]),
		toggle('fill', 'Fill', true),
		toggle('outline', 'Outline', true),
	],
	cover: true,
	draw(f) {
		const { ctx, w, h, bands, beat } = f;
		const size = Math.max(16, Math.min(w, h) / f.o.cells);
		const colStep = size * 1.5;
		const rowStep = size * Math.sqrt(3);
		const reach = Math.hypot(w / 2, h / 2);
		ctx.globalCompositeOperation = 'lighter';
		ctx.lineWidth = 1;
		for (let col = -1; col * colStep < w + size; col++) {
			for (let row = -1; row * rowStep < h + rowStep; row++) {
				const x = col * colStep;
				const y = row * rowStep + (col % 2 ? rowStep / 2 : 0);
				const distance =
					f.o.from === 'left'
						? clamp(x / w)
						: f.o.from === 'bottom'
							? clamp((h - y) / h)
							: Math.hypot(x - w / 2, y - h / 2) / reach;
				const level = at(bands, Math.min(BANDS - 1, Math.floor(distance * 44)));
				ctx.beginPath();
				for (let k = 0; k < 6; k++) {
					const angle = (k / 6) * Math.PI * 2;
					const r = size * (0.9 - level * 0.18);
					const px = x + Math.cos(angle) * r;
					const py = y + Math.sin(angle) * r;
					if (k === 0) ctx.moveTo(px, py);
					else ctx.lineTo(px, py);
				}
				ctx.closePath();
				ctx.fillStyle = f.blend(distance, level ** 3 * (0.9 + beat * 0.3), 8);
				if (f.o.fill) ctx.fill();
				ctx.strokeStyle = f.blend(distance, 0.06 + level ** 2 * 0.6);
				if (f.o.outline) ctx.stroke();
			}
		}
	}
};

export const LOOKS: Look[] = [
	ring,
	bars,
	mirror,
	scope,
	mountain,
	aurora,
	orbit,
	bloom,
	pulse,
	sparks,
	matrix,
	tunnel,
	warp,
	helix,
	spectrogram,
	synthwave,
	blobs,
	sunburst,
	lasers,
	rain,
	fireworks,
	fountain,
	radar,
	lightning,
	loudness,
	star,
	flames,
	network,
	hive
];
export const lookById = (id: string) => LOOKS.find((look) => look.id === id) ?? LOOKS[0]!;

// ---- Options ----

/** What every look has. */
export const GLOBAL_OPTIONS: Opt[] = [
	choice('colors', 'Colours', 'cover', [
		['cover', 'Cover'],
		['rainbow', 'Rainbow'],
		['fire', 'Fire'],
		['ocean', 'Ocean'],
		['neon', 'Neon'],
		['white', 'White']
	]),
	choice('cover', 'Cover', 'default', [
		['default', 'Auto'],
		['center', 'Middle'],
		['small', 'Small'],
		['off', 'Hidden']
	]),
	range('sensitivity', 'Sensitivity', 1, 0.5, 2.5, 0.1),
	range('speed', 'Speed', 1, 0.25, 2.5, 0.05)
];

/** Only the looks that can be turned on their side have this one. */
export const ORIENTATION_OPTION: Opt = choice('orientation', 'Direction', 'horizontal', [
	['horizontal', 'Across'],
	['vertical', 'Up and down']
]);

/** The colours used in place of the cover's. */
export const PALETTES: Record<string, Tone[]> = {
	rainbow: [
		{ h: 350, s: 90, l: 62 },
		{ h: 120, s: 80, l: 58 },
		{ h: 235, s: 90, l: 66 }
	],
	fire: [
		{ h: 6, s: 95, l: 55 },
		{ h: 24, s: 100, l: 58 },
		{ h: 48, s: 100, l: 62 }
	],
	ocean: [
		{ h: 205, s: 90, l: 55 },
		{ h: 176, s: 85, l: 56 },
		{ h: 262, s: 80, l: 66 }
	],
	neon: [
		{ h: 320, s: 100, l: 62 },
		{ h: 188, s: 100, l: 60 },
		{ h: 268, s: 100, l: 68 }
	],
	white: [
		{ h: 0, s: 0, l: 96 },
		{ h: 0, s: 0, l: 82 },
		{ h: 0, s: 0, l: 68 }
	]
};

/** Every option a look has, the shared ones first. */
export const optionsOf = (look: Look): Opt[] => [...GLOBAL_OPTIONS, ...(look.rotatable ? [ORIENTATION_OPTION] : []), ...(look.options ?? [])];

/** The look's options with what was chosen laid over the defaults (a choice that no longer exists falls back to the default). */
export function resolveOptions(look: Look, saved: Record<string, unknown> | undefined): Record<string, any> {
	const out: Record<string, any> = {};
	for (const opt of optionsOf(look)) {
		const chosen = saved?.[opt.id];
		if (opt.type === 'range') out[opt.id] = typeof chosen === 'number' ? clamp(chosen, opt.min, opt.max) : opt.value;
		else if (opt.type === 'toggle') out[opt.id] = typeof chosen === 'boolean' ? chosen : opt.value;
		else out[opt.id] = typeof chosen === 'string' && opt.choices.some((c) => c.value === chosen) ? chosen : opt.value;
	}
	return out;
}

/** The average of the bands that fall in the `i`th of `n` slices, so a look can have as many bars as it likes. */
export function slice(bands: Float32Array, i: number, n: number) {
	const from = Math.floor((i * BANDS) / n);
	const to = Math.max(from + 1, Math.floor(((i + 1) * BANDS) / n));
	let sum = 0;
	for (let k = from; k < to && k < BANDS; k++) sum += bands[k] ?? 0;
	return sum / (to - from);
}
