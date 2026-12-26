// What the looks share: reading the bands at any point, and drawing smooth lines and soft lights cheaply.

import { BANDS } from './analyser';
import type { Light } from './palette';
import type { Frame, Opt } from './types';

export const TAU = Math.PI * 2;

export const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
export const mix = (from: number, to: number, k: number) => from + (to - from) * k;
/** 0 to 1 with a soft start and end. */
export const smooth = (k: number) => k * k * (3 - 2 * k);

/** The level at any point along a list, from 0 to 1, curving from one entry to the next. */
export function level(list: Float32Array, position: number) {
	const x = clamp(position) * (list.length - 1);
	const i = Math.floor(x);
	const from = list[i] ?? 0;
	return from + ((list[i + 1] ?? from) - from) * smooth(x - i);
}

/** The average of the bands in the `i`th of `n` slices, so a look can have as many bars as it likes. */
export function slice(bands: Float32Array, i: number, n: number) {
	if (n >= BANDS) return n === BANDS ? (bands[i] ?? 0) : level(bands, i / Math.max(1, n - 1));
	const from = (i * BANDS) / n;
	const to = ((i + 1) * BANDS) / n;
	let sum = 0;
	for (let k = Math.floor(from); k < to && k < BANDS; k++)
		sum += bands[k]! * (Math.min(to, k + 1) - Math.max(from, k));
	return sum / (to - from);
}

/** Where a point round a circle falls in the bands so both halves are the same and it joins up: 0 at the start and the end. */
export const folded = (k: number) => 1 - Math.abs(1 - 2 * (k - Math.floor(k)));

// Points are gathered here on their way to a line, rather than in new lists each frame.
export const XS = new Float32Array(1024);
export const YS = new Float32Array(1024);

/** A smooth line through the first `n` points gathered. */
export function curve(ctx: CanvasPath, n: number, start: 'move' | 'line' = 'move') {
	if (n < 2) return;
	if (start === 'move') ctx.moveTo(XS[0]!, YS[0]!);
	else ctx.lineTo(XS[0]!, YS[0]!);
	for (let i = 1; i < n - 1; i++)
		ctx.quadraticCurveTo(XS[i]!, YS[i]!, (XS[i]! + XS[i + 1]!) / 2, (YS[i]! + YS[i + 1]!) / 2);
	ctx.lineTo(XS[n - 1]!, YS[n - 1]!);
}

/** The same, but closed, with no corner where it joins. */
export function loop(ctx: CanvasPath, n: number) {
	if (n < 3) return;
	ctx.moveTo((XS[n - 1]! + XS[0]!) / 2, (YS[n - 1]! + YS[0]!) / 2);
	for (let i = 0; i < n; i++) {
		const j = (i + 1) % n;
		ctx.quadraticCurveTo(XS[i]!, YS[i]!, (XS[i]! + XS[j]!) / 2, (YS[i]! + YS[j]!) / 2);
	}
	ctx.closePath();
}

/** A closed shape round a point, `radius` far out at each part of the turn. */
export function blob(ctx: CanvasPath, cx: number, cy: number, n: number, turn: number, radius: (k: number) => number) {
	for (let i = 0; i < n; i++) {
		const k = i / n;
		const angle = turn + k * TAU - Math.PI / 2;
		const r = radius(k);
		XS[i] = cx + Math.cos(angle) * r;
		YS[i] = cy + Math.sin(angle) * r;
	}
	loop(ctx, n);
}

/** A horizontal gradient across the three colours. */
export function across(f: Frame, x0: number, x1: number, alpha = 1, lift = 0) {
	const gradient = f.ctx.createLinearGradient(x0, 0, x1, 0);
	for (let i = 0; i <= 6; i++) gradient.addColorStop(i / 6, f.blend(i / 6, alpha, lift));
	return gradient;
}

/** Fades what is already drawn in the area, from `from` to `to` of itself, from one height to another. */
export function fadeDown(f: Frame, y0: number, y1: number, from: number, to: number) {
	const { ctx } = f;
	const gradient = ctx.createLinearGradient(0, y0, 0, y1);
	gradient.addColorStop(0, `rgba(0,0,0,${1 - from})`);
	gradient.addColorStop(1, `rgba(0,0,0,${1 - to})`);
	ctx.globalCompositeOperation = 'destination-out';
	ctx.fillStyle = gradient;
	ctx.fillRect(0, Math.min(y0, y1), f.w, Math.abs(y1 - y0));
	ctx.globalCompositeOperation = 'source-over';
}

/** A light `r` across from its middle. */
export function glow(f: Frame, kind: Light, x: number, y: number, r: number, pos: number, alpha = 1) {
	if (alpha < 0.01) return;
	f.ctx.globalAlpha = Math.min(1, alpha);
	f.palette.light(f.ctx, kind, pos, x - r, y - r, r * 2, r * 2);
	f.ctx.globalAlpha = 1;
}

/** A beam from a point, fading along its length. */
export function beam(
	f: Frame,
	x: number,
	y: number,
	angle: number,
	length: number,
	width: number,
	pos: number,
	alpha = 1
) {
	if (alpha < 0.01) return;
	const { ctx } = f;
	ctx.save();
	ctx.translate(x, y);
	ctx.rotate(angle);
	ctx.globalAlpha = Math.min(1, alpha);
	f.palette.light(ctx, 'beam', pos, 0, -width / 2, length, width);
	ctx.restore();
}

/**
 * Draws tails by the hundred: each bright at its head and thinning out to nothing. They are pictures rather than lines, all
 * from the same sheet, which a graphics card draws in one go; a line made of hundreds of separate pieces it does not.
 */
export function tails(
	f: Frame,
	each: (
		tail: (x: number, y: number, toX: number, toY: number, width: number, pos: number, alpha: number) => void
	) => void
) {
	const { ctx } = f;
	const base = ctx.getTransform();
	each((x, y, toX, toY, width, pos, alpha) => {
		const dx = toX - x;
		const dy = toY - y;
		const length = Math.hypot(dx, dy);
		if (length < 0.5 || alpha < 0.02) return;
		const cos = dx / length;
		const sin = dy / length;
		ctx.setTransform(
			base.a * cos + base.c * sin,
			base.b * cos + base.d * sin,
			base.c * cos - base.a * sin,
			base.d * cos - base.b * sin,
			base.a * x + base.c * y + base.e,
			base.b * x + base.d * y + base.f
		);
		ctx.globalAlpha = Math.min(1, alpha);
		// Most of the picture's height is the softness round it.
		f.palette.light(ctx, 'beam', pos, 0, -width * 2, length, width * 4);
	});
	ctx.setTransform(base);
	ctx.globalAlpha = 1;
}

/** Takes out of a list what is over, without making a new one. */
export function keep<T>(list: T[], alive: (item: T) => boolean) {
	let n = 0;
	for (const item of list) if (alive(item)) list[n++] = item;
	list.length = n;
}

/** Something that remembers, moving towards what it is given at the same speed on any screen. */
export const ease = (was: number, goal: number, rate: number, dt: number) =>
	was + (goal - was) * (1 - Math.exp(-rate * dt));

// ---- Making options ----

export const choice = (id: string, label: string, value: string, choices: [string, string][]): Opt => ({
	id,
	label,
	type: 'choice',
	value,
	choices: choices.map(([v, l]) => ({ value: v, label: l }))
});
export const range = (id: string, label: string, value: number, min: number, max: number, step: number): Opt => ({
	id,
	label,
	type: 'range',
	value,
	min,
	max,
	step
});
export const toggle = (id: string, label: string, value: boolean): Opt => ({ id, label, type: 'toggle', value });
