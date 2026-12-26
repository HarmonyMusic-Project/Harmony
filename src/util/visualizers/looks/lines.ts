// The looks that go across the screen: bars, waves and what has just been heard.

import { BANDS, WAVE } from '../analyser';
import {
	TAU,
	XS,
	YS,
	across,
	choice,
	clamp,
	curve,
	ease,
	fadeDown,
	glow,
	level,
	range,
	slice,
	smooth,
	toggle
} from '../draw';
import type { Look } from '../types';

// The classic equalizer, from the bottom, with floating caps and a reflection in a polished floor.
export const bars: Look = {
	id: 'bars',
	label: 'Equalizer',
	options: [
		range('count', 'Bars', 64, 16, 96, 4),
		range('gap', 'Gap', 0.32, 0.05, 0.7, 0.01),
		choice('layout', 'Layout', 'bottom', [
			['bottom', 'From the bottom'],
			['middle', 'Raised'],
			['top', 'From the top']
		]),
		toggle('reflection', 'Reflection', true),
		toggle('caps', 'Caps', true),
		toggle('rounded', 'Rounded', true)
	],
	rotatable: true,
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, peaks, o } = f;
		const margin = Math.max(24, w * 0.06);
		const count = o.count;
		const step = (w - margin * 2) / count;
		const width = step * (1 - o.gap);
		const floor = h * (o.layout === 'middle' ? 0.6 : 0.74);
		if (o.layout === 'top') {
			ctx.translate(0, h);
			ctx.scale(1, -1);
		}
		const tall = floor - h * 0.12;
		const round = o.rounded ? Math.min(width / 2, 7) : 0;
		const left = (i: number) => margin + i * step + (step - width) / 2;
		const reach = h * 0.2;
		// The reflection first: the bars again, shorter and upside down, faded away from the floor.
		if (o.reflection) {
			ctx.beginPath();
			for (let i = 0; i < count; i++) {
				const height = Math.min(reach, 3 + slice(bands, i, count) * tall * 0.4);
				ctx.roundRect(left(i), floor + 5, width, height, round);
			}
			ctx.fillStyle = across(f, margin, w - margin, 0.4);
			ctx.fill();
			fadeDown(f, floor + 4, floor + 6 + reach, 0.9, 0);
		}
		ctx.beginPath();
		for (let i = 0; i < count; i++) {
			const height = Math.max(width * 0.6, 3, slice(bands, i, count) * tall);
			ctx.roundRect(left(i), floor - height, width, height, [round, round, round / 3, round / 3]);
		}
		ctx.fillStyle = across(f, margin, w - margin);
		ctx.fill();
		// Deeper at the foot and lighter towards the top, on the bars alone.
		const shade = ctx.createLinearGradient(0, floor, 0, floor - tall);
		shade.addColorStop(0, 'rgba(8,6,24,0.5)');
		shade.addColorStop(0.35, 'rgba(8,6,24,0)');
		shade.addColorStop(0.55, 'rgba(255,255,255,0)');
		shade.addColorStop(1, 'rgba(255,255,255,0.55)');
		ctx.globalCompositeOperation = 'source-atop';
		ctx.fillStyle = shade;
		ctx.fillRect(0, floor - tall * 1.1, w, tall * 1.1);
		ctx.globalCompositeOperation = 'source-over';
		if (o.caps) {
			const thick = Math.max(2, Math.min(4, width * 0.3));
			ctx.beginPath();
			for (let i = 0; i < count; i++)
				ctx.roundRect(left(i), floor - slice(peaks, i, count) * tall - thick * 2.5, width, thick, thick / 2);
			ctx.fillStyle = across(f, margin, w - margin, 0.95, 24);
			ctx.fill();
		}
	}
};

// Bars that grow both ways from a line across the middle, brightest at their heart.
export const mirror: Look = {
	id: 'mirror',
	label: 'Mirror',
	options: [
		range('count', 'Bars', 64, 16, 96, 4),
		range('gap', 'Gap', 0.4, 0.05, 0.75, 0.01),
		range('height', 'Height', 1, 0.4, 1.4, 0.05),
		toggle('center', 'Bass in the middle', false),
		toggle('line', 'Centre line', true)
	],
	rotatable: true,
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, peaks, o } = f;
		const margin = Math.max(24, w * 0.06);
		const count = o.count;
		const step = (w - margin * 2) / count;
		const width = step * (1 - o.gap);
		const middle = h * 0.47;
		const reach = h * 0.38 * o.height;
		const at = (list: Float32Array, i: number) =>
			o.center ? level(list, Math.abs(i - (count - 1) / 2) / ((count - 1) / 2)) : slice(list, i, count);
		// Behind, where each has just been.
		const layer = (list: Float32Array, grow: number) => {
			ctx.beginPath();
			for (let i = 0; i < count; i++) {
				const half = Math.max(width / 2, at(list, i) * reach) + grow;
				ctx.roundRect(margin + i * step + (step - width) / 2, middle - half, width, half * 2, width / 2);
			}
		};
		layer(peaks, 3);
		ctx.fillStyle = across(f, margin, w - margin, 0.2);
		ctx.fill();
		layer(bands, 0);
		ctx.fillStyle = across(f, margin, w - margin);
		ctx.fill();
		const shade = ctx.createLinearGradient(0, middle - reach, 0, middle + reach);
		shade.addColorStop(0, 'rgba(8,6,24,0.45)');
		shade.addColorStop(0.3, 'rgba(8,6,24,0)');
		shade.addColorStop(0.34, 'rgba(255,255,255,0)');
		shade.addColorStop(0.5, 'rgba(255,255,255,0.32)');
		shade.addColorStop(0.66, 'rgba(255,255,255,0)');
		shade.addColorStop(0.7, 'rgba(8,6,24,0)');
		shade.addColorStop(1, 'rgba(8,6,24,0.45)');
		ctx.globalCompositeOperation = 'source-atop';
		ctx.fillStyle = shade;
		ctx.fillRect(0, 0, w, h);
		ctx.globalCompositeOperation = 'source-over';
		if (o.line) {
			ctx.fillStyle = across(f, margin, w - margin, 0.7, 16);
			ctx.fillRect(margin - step, middle - 0.75, w - margin * 2 + step * 2, 1.5);
		}
	}
};

/** The last few shapes of something, a moment apart, for lines that leave an echo of where they were. */
type Echoes = { list: Float32Array[]; head: number; since: number };
const ECHOES = 5;

// The wave as a bright line that stands still, with the last moments of it fading behind and softer ones alongside.
export const scope: Look = {
	id: 'scope',
	label: 'Oscilloscope',
	options: [
		range('layers', 'Lines', 3, 1, 5, 1),
		range('thickness', 'Thickness', 3, 1, 8, 0.5),
		range('height', 'Height', 1, 0.5, 1.8, 0.05),
		toggle('fill', 'Fill', false)
	],
	rotatable: true,
	cover: false,
	create: (): Echoes => ({
		list: Array.from({ length: ECHOES }, () => new Float32Array(WAVE)),
		head: 0,
		since: 0
	}),
	draw(f, state: Echoes) {
		const { ctx, w, h, wave, bass, energy, dt, o } = f;
		const margin = Math.max(24, w * 0.05);
		const amplitude = h * (0.24 + energy * 0.24 + bass * 0.12) * o.height;
		const middle = h * 0.47;
		const points = 128;
		state.since += dt;
		if (state.since > 0.035) {
			state.since = 0;
			state.head = (state.head + 1) % ECHOES;
			state.list[state.head]!.set(wave);
		}
		// `layer` lines wander a little from the main one: calmer, and lagging along it.
		const path = (from: Float32Array, scale: number, shift: number) => {
			for (let i = 0; i < points; i++) {
				const k = i / (points - 1);
				const at = clamp(k + shift) * (WAVE - 1);
				XS[i] = margin + k * (w - margin * 2);
				// Held at both ends, like a string.
				YS[i] = middle + (from[Math.round(at)] ?? 0) * amplitude * scale * Math.sin(k * Math.PI) ** 0.6;
			}
			ctx.beginPath();
			curve(ctx, points);
		};
		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		ctx.globalCompositeOperation = 'lighter';
		for (let age = ECHOES - 1; age > 0; age--) {
			path(state.list[(state.head - age + ECHOES) % ECHOES]!, 1 + age * 0.05, 0);
			ctx.strokeStyle = across(f, margin, w - margin, 0.26 * (1 - age / ECHOES));
			ctx.lineWidth = o.thickness;
			ctx.stroke();
		}
		for (let layer = o.layers - 1; layer > 0; layer--) {
			path(wave, (layer % 2 ? -1 : 1) * (1 - layer * 0.17), layer * 0.02);
			ctx.strokeStyle = across(f, margin, w - margin, 0.5 - layer * 0.07, -4);
			ctx.lineWidth = Math.max(1, o.thickness * 0.6);
			ctx.stroke();
		}
		path(wave, 1, 0);
		if (o.fill) {
			ctx.fillStyle = across(f, margin, w - margin, 0.22);
			ctx.fill();
		}
		ctx.strokeStyle = across(f, margin, w - margin, 0.3);
		ctx.lineWidth = o.thickness * 3.4;
		ctx.stroke();
		ctx.globalCompositeOperation = 'source-over';
		ctx.strokeStyle = across(f, margin, w - margin, 1, 18);
		ctx.lineWidth = o.thickness;
		ctx.stroke();
	}
};

type Cells = { key: string; unlit: Path2D };

// A wall of lights, each column lit to the height of its band; the ones just gone out keep a glow for a moment.
export const matrix: Look = {
	id: 'matrix',
	label: 'Matrix',
	glow: 0.8,
	options: [
		range('columns', 'Columns', 32, 8, 64, 4),
		range('rows', 'Rows', 16, 6, 28, 1),
		range('fill', 'Cell size', 0.62, 0.3, 1, 0.02),
		toggle('round', 'Round', false),
		toggle('caps', 'Caps', true),
		toggle('unlit', 'Unlit cells', true)
	],
	rotatable: true,
	cover: false,
	create: (): Cells => ({ key: '', unlit: new Path2D() }),
	draw(f, state: Cells) {
		const { ctx, w, h, bands, peaks, o } = f;
		const { columns, rows } = o;
		const margin = Math.max(24, w * 0.08);
		const top = h * 0.12;
		const bottom = h * 0.82;
		const cellW = (w - margin * 2) / columns;
		const cellH = (bottom - top) / rows;
		// As wide as there is room for, so the wall is even whatever the shape of the screen.
		const wide = cellW * o.fill;
		const tall = cellH * o.fill;
		const dot = Math.min(wide, tall);
		const cell = (to: CanvasRenderingContext2D | Path2D, c: number, r: number) => {
			const x = margin + (c + 0.5) * cellW;
			const y = bottom - (r + 0.5) * cellH;
			if (o.round) {
				to.moveTo(x + dot / 2, y);
				to.arc(x, y, dot / 2, 0, TAU);
			} else to.roundRect(x - wide / 2, y - tall / 2, wide, tall, Math.min(wide, tall) * 0.22);
		};
		if (o.unlit) {
			// They never change, so they are worked out once.
			const key = `${w},${h},${columns},${rows},${o.fill},${o.round}`;
			if (state.key !== key) {
				state.key = key;
				state.unlit = new Path2D();
				for (let c = 0; c < columns; c++) for (let r = 0; r < rows; r++) cell(state.unlit, c, r);
			}
			ctx.fillStyle = 'rgba(255,255,255,0.055)';
			ctx.fill(state.unlit);
		}
		for (let c = 0; c < columns; c++) {
			XS[c] = Math.round(slice(bands, c, columns) * rows);
			YS[c] = Math.round(slice(peaks, c, columns) * rows);
		}
		// Row by row: all the cells of one are the same colour.
		for (let r = 0; r < rows; r++) {
			const k = r / (rows - 1);
			ctx.beginPath();
			for (let c = 0; c < columns; c++) if (r > XS[c]! - 1 && r < YS[c]! - 1) cell(ctx, c, r);
			ctx.fillStyle = f.blend(k, 0.24);
			ctx.fill();
			ctx.beginPath();
			for (let c = 0; c < columns; c++) if (r < XS[c]! - 1) cell(ctx, c, r);
			ctx.fillStyle = f.blend(k, 0.95, -4);
			ctx.fill();
			// The highest lit one is the brightest, and so is the cap.
			ctx.beginPath();
			for (let c = 0; c < columns; c++)
				if (r === XS[c]! - 1 || (o.caps && r === YS[c]! - 1 && YS[c]! > XS[c]!)) cell(ctx, c, r);
			ctx.fillStyle = f.blend(k, 1, 20);
			ctx.fill();
		}
	}
};

// Two strands twisting round each other in depth: what is behind is thinner and dimmer than what is in front.
export const helix: Look = {
	id: 'helix',
	label: 'Helix',
	options: [
		range('rungs', 'Rungs', 56, 20, 100, 2),
		range('twists', 'Twists', 2, 1, 8, 0.5),
		range('height', 'Height', 1, 0.5, 1.6, 0.05),
		range('thickness', 'Strand thickness', 3, 1, 8, 0.5),
		toggle('strands', 'Strands', true),
		toggle('dots', 'Dots', true)
	],
	rotatable: true,
	cover: false,
	draw(f) {
		const { ctx, w, h, bands, bass, flow, o } = f;
		const margin = Math.max(24, w * 0.06);
		const middle = h * 0.47;
		const span = w - margin * 2;
		const phase = (k: number) => k * TAU * o.twists + flow * 1.7;
		const swing = (k: number) =>
			h * (0.17 + bass * 0.06 + level(bands, k) * 0.13) * o.height * (0.55 + 0.45 * Math.sin(k * Math.PI));
		const x = (k: number) => margin + k * span;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		const steps = 160;
		// The half of each strand that is behind, or in front.
		const strands = (front: boolean) => {
			ctx.beginPath();
			for (const sign of [1, -1]) {
				let drawing = false;
				for (let i = 0; i <= steps; i++) {
					const k = i / steps;
					if (Math.cos(phase(k)) * sign > 0 !== front) {
						drawing = false;
						continue;
					}
					const y = middle + Math.sin(phase(k)) * swing(k) * sign;
					if (drawing) ctx.lineTo(x(k), y);
					else ctx.moveTo(x(k), y);
					drawing = true;
				}
			}
			ctx.strokeStyle = across(f, margin, w - margin, front ? 1 : 0.4, front ? 12 : -8);
			ctx.lineWidth = o.thickness * (front ? 1.25 : 0.8);
			ctx.stroke();
		};
		if (o.strands) strands(false);
		const { rungs } = o;
		for (let i = 0; i < rungs; i++) {
			const k = i / (rungs - 1);
			const loud = slice(bands, i, rungs);
			const y = Math.sin(phase(k)) * swing(k);
			ctx.beginPath();
			ctx.moveTo(x(k), middle - y);
			ctx.lineTo(x(k), middle + y);
			ctx.strokeStyle = f.blend(k, 0.12 + loud * 0.75);
			ctx.lineWidth = 1.5 + loud * 3;
			ctx.stroke();
		}
		if (o.dots) {
			for (const front of [false, true]) {
				for (let i = 0; i < rungs; i++) {
					const k = i / (rungs - 1);
					const depth = Math.cos(phase(k));
					const loud = slice(bands, i, rungs);
					for (const sign of [1, -1]) {
						if (depth * sign > 0 !== front) continue;
						const near = (depth * sign + 1) / 2;
						const y = middle + Math.sin(phase(k)) * swing(k) * sign;
						glow(f, 'dot', x(k), y, (3.5 + near * 6 + loud * 9) * 1.3, k, 0.35 + near * 0.65);
					}
				}
				if (!front && o.strands) strands(true);
			}
		} else if (o.strands) strands(true);
	}
};

// Room for the longest that fits on the screen, each column a moment and each row a pitch.
const COLUMNS = 1024;
const ROWS = 128;
/** Moments kept for each second. */
const MOMENTS = 40;
type Strip = { picture: HTMLCanvasElement | null; column: ImageData | null; head: number; since: number };

// The last few seconds of the sound as a picture that glides past, low pitches at the bottom, loud parts white-hot.
export const spectrogram: Look = {
	id: 'spectrogram',
	label: 'Spectrogram',
	glow: 0.7,
	options: [
		range('scroll', 'Scroll speed', 3, 1, 6, 1),
		range('contrast', 'Contrast', 2.6, 1, 4, 0.1),
		toggle('frame', 'Frame', true)
	],
	cover: false,
	create: (): Strip => ({ picture: null, column: null, head: 0, since: 0 }),
	draw(f, state: Strip) {
		const { ctx, w, h, bands, dt, o } = f;
		const margin = Math.max(20, w * 0.04);
		const area = { x: margin, y: h * 0.12, w: w - margin * 2, h: h * 0.7 };
		if (!state.picture) {
			state.picture = document.createElement('canvas');
			state.picture.width = COLUMNS;
			state.picture.height = ROWS;
		}
		const picture = state.picture.getContext('2d');
		if (!picture) return;
		state.column ??= picture.createImageData(1, ROWS);
		// Written round and round the same picture, a column at a time, so nothing has to be moved along.
		state.since = Math.min(state.since + dt * MOMENTS, 4);
		while (state.since >= 1) {
			state.since--;
			const ramp = f.palette.ramp();
			const pixels = new Uint32Array(state.column.data.buffer);
			for (let i = 0; i < ROWS; i++) {
				// Raised to a power so the quiet parts stay dark and the loud ones stand out.
				const loud = clamp(level(bands, 1 - i / (ROWS - 1)) * 1.12) ** o.contrast;
				pixels[i] = ramp[Math.round(loud * 255)]!;
			}
			picture.putImageData(state.column, state.head, 0);
			state.head = (state.head + 1) % COLUMNS;
		}
		const shown = Math.min(COLUMNS - 2, (area.w * MOMENTS) / (o.scroll * 30));
		const scale = area.w / shown;
		ctx.save();
		ctx.beginPath();
		ctx.roundRect(area.x, area.y, area.w, area.h, 10);
		ctx.clip();
		ctx.fillStyle = 'rgba(0,0,0,0.22)';
		ctx.fillRect(area.x, area.y, area.w, area.h);
		// The part since the picture went round, against the right side, and before it what came earlier.
		const right = area.x + area.w - state.since * scale + scale;
		const recent = Math.min(state.head, shown + 2);
		if (recent > 0)
			ctx.drawImage(
				state.picture,
				state.head - recent,
				0,
				recent,
				ROWS,
				right - recent * scale,
				area.y,
				recent * scale,
				area.h
			);
		const earlier = shown + 2 - recent;
		if (earlier > 0)
			ctx.drawImage(
				state.picture,
				COLUMNS - earlier,
				0,
				earlier,
				ROWS,
				right - (shown + 2) * scale,
				area.y,
				earlier * scale + 0.5,
				area.h
			);
		ctx.restore();
		// The present, lit where the sound is.
		for (let i = 0; i < 32; i++) {
			const k = i / 31;
			const loud = level(bands, k);
			glow(f, 'dot', area.x + area.w, area.y + area.h * (1 - k), 3 + loud * 12, loud, loud * loud);
		}
		if (o.frame) {
			ctx.strokeStyle = 'rgba(255,255,255,0.14)';
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.roundRect(area.x + 0.5, area.y + 0.5, area.w - 1, area.h - 1, 10);
			ctx.stroke();
		}
	}
};

const KEPT = 170;
type Past = { levels: Float32Array; since: number; now: number };

// How loud the song has been for the last few seconds, gliding past, the newest on the right.
export const loudness: Look = {
	id: 'loudness',
	label: 'Loudness',
	options: [
		range('bars', 'Bars', 110, 40, 160, 5),
		range('gap', 'Gap', 0.38, 0.05, 0.7, 0.01),
		range('height', 'Height', 1, 0.5, 1.6, 0.05),
		range('scroll', 'Slowness', 3, 1, 8, 1),
		toggle('mirror', 'Mirrored', true),
		toggle('marker', 'Present marker', true)
	],
	rotatable: true,
	cover: false,
	create: (): Past => ({ levels: new Float32Array(KEPT), since: 0, now: 0 }),
	draw(f, state: Past) {
		const { ctx, w, h, bass, mid, treble, beat, dt, o } = f;
		const loud = clamp(bass * 0.55 + mid * 0.55 + treble * 0.3 + beat * 0.12 - 0.12) ** 1.35;
		state.now = Math.max(loud, ease(state.now, loud, 9, dt));
		state.since += (dt * 60) / o.scroll;
		while (state.since >= 1) {
			state.since = Math.min(state.since - 1, 4);
			state.levels.copyWithin(0, 1);
			state.levels[KEPT - 1] = state.now;
			state.now = loud;
		}
		const count = o.bars;
		const margin = Math.max(24, w * 0.06);
		const step = (w - margin * 2) / count;
		const width = step * (1 - o.gap);
		const middle = h * 0.47;
		const reach = h * 0.36 * o.height;
		const last = w - margin;
		ctx.beginPath();
		// One more than fits, which comes in at the right as the oldest goes out at the left.
		for (let i = 0; i <= count; i++) {
			const x = last - (i + state.since) * step + (step - width) / 2;
			// The one being heard grows until it is let go of.
			const tall = i === 0 ? state.now : state.levels[KEPT - i]!;
			const edge = i === count ? 1 - Math.min(1, state.since) : 1;
			const half = Math.max(width / 2, tall * reach) * edge;
			ctx.roundRect(x, o.mirror ? middle - half : h * 0.76 - half * 2, width, half * 2, width / 2);
		}
		ctx.fillStyle = across(f, margin, last);
		ctx.fill();
		// The past fades into the dark.
		const past = ctx.createLinearGradient(margin, 0, last, 0);
		past.addColorStop(0, 'rgba(0,0,0,0.95)');
		past.addColorStop(0.45, 'rgba(0,0,0,0.35)');
		past.addColorStop(0.9, 'rgba(0,0,0,0)');
		ctx.globalCompositeOperation = 'destination-out';
		ctx.fillStyle = past;
		ctx.fillRect(0, 0, last, h);
		ctx.globalCompositeOperation = 'source-over';
		if (o.marker) {
			const y = o.mirror ? middle : h * 0.76 - reach;
			ctx.fillStyle = f.blend(1, 0.9, 26);
			ctx.beginPath();
			ctx.roundRect(last + step * 0.6 + 4, y - reach * 0.7, 2, reach * 1.4, 1);
			ctx.fill();
			glow(f, 'dot', last + step * 0.6 + 5, y, 8 + state.now * 18, 1);
		}
	}
};
