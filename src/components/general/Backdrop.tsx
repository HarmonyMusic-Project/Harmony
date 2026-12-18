'use client';

import { memo, useEffect, useRef } from 'react';

export type Palette = { a: string; b: string; c: string };

type Blob = { cx: number; cy: number; rx: number; ry: number; rotate?: number; color: keyof Palette; blur: number };

// The five blurred shapes of the background, on a WIDTH_UNITS × HEIGHT_UNITS area.
const WIDTH_UNITS = 4852;
const HEIGHT_UNITS = 5922;
const BLOBS: Blob[] = [
	{ cx: 2248.53, cy: 1988.87, rx: 856.255, ry: 628.819, rotate: 0.675332, color: 'a', blur: 679.646 },
	{ cx: 2101.68, cy: 3142.41, rx: 407.424, ry: 299.205, rotate: 0.675332, color: 'b', blur: 679.646 },
	{ cx: 2248.14, cy: 3829.76, rx: 945.841, ry: 655.858, rotate: 28.4873, color: 'b', blur: 679.646 },
	{ cx: 3520.14, cy: 3724.23, rx: 424.779, ry: 645.664, color: 'c', blur: 453.097 },
	{ cx: 3048.92, cy: 3741.22, rx: 424.779, ry: 304.708, color: 'a', blur: 453.097 }
];

// The picture is all blur, so a few thousand pixels stretched over the window look the same as millions.
const CELL = 64;
const WIDTH = Math.round(WIDTH_UNITS / CELL);
const HEIGHT = Math.round(HEIGHT_UNITS / CELL);

/** How much of each pixel one blurred shape covers, from 0 to 1. */
function cover({ cx, cy, rx, ry, rotate = 0, blur }: Blob) {
	const sigma = blur / CELL;
	const reach = Math.ceil(sigma * 3);
	// Worked out with room around the picture, so a shape near an edge blurs as it would in open space.
	const width = WIDTH + reach * 2;
	const height = HEIGHT + reach * 2;
	const cos = Math.cos((rotate * Math.PI) / 180);
	const sin = Math.sin((rotate * Math.PI) / 180);

	const shape = new Float32Array(width * height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const dx = (x - reach + 0.5) * CELL - cx;
			const dy = (y - reach + 0.5) * CELL - cy;
			const u = (dx * cos + dy * sin) / rx;
			const v = (dy * cos - dx * sin) / ry;
			if (u * u + v * v <= 1) shape[y * width + x] = 1;
		}
	}

	// A Gaussian blur, done along the rows and then along the columns.
	const weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
	const total = weights.reduce((sum, weight) => sum + weight, 0);

	const rows = new Float32Array(WIDTH * height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < WIDTH; x++) {
			let sum = 0;
			for (let i = 0; i < weights.length; i++) sum += weights[i]! * shape[y * width + x + i]!;
			rows[y * WIDTH + x] = sum / total;
		}
	}

	const covered = new Float32Array(WIDTH * HEIGHT);
	for (let y = 0; y < HEIGHT; y++) {
		for (let x = 0; x < WIDTH; x++) {
			let sum = 0;
			for (let i = 0; i < weights.length; i++) sum += weights[i]! * rows[(y + i) * WIDTH + x]!;
			covered[y * WIDTH + x] = sum / total;
		}
	}
	return covered;
}

// The shapes never move, so this is worked out once.
let covers: Float32Array[] | undefined;

type Color = [number, number, number];
type Colors = Record<keyof Palette, Color>;

/** `#rrggbb` or `rgb(r, g, b)`, the two forms palettes come in. */
const parse = (color: string): Color => {
	const parts = color.startsWith('#')
		? [color.slice(1, 3), color.slice(3, 5), color.slice(5, 7)].map((hex) => Number.parseInt(hex, 16))
		: (color.match(/\d+/g) ?? []).map(Number);
	return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
};

const toColors = (palette: Palette): Colors => ({ a: parse(palette.a), b: parse(palette.b), c: parse(palette.c) });

const mix = (from: Colors, to: Colors, t: number): Colors => {
	const between = (key: keyof Palette) => from[key].map((value, i) => value + (to[key][i]! - value) * t) as Color;
	return { a: between('a'), b: between('b'), c: between('c') };
};

/** Paints the shapes, one over the other, in these colours. */
function draw(context: CanvasRenderingContext2D, colors: Colors) {
	covers ??= BLOBS.map(cover);
	const image = context.createImageData(WIDTH, HEIGHT);

	for (let pixel = 0; pixel < WIDTH * HEIGHT; pixel++) {
		let red = 0;
		let green = 0;
		let blue = 0;
		let alpha = 0;
		for (let i = 0; i < BLOBS.length; i++) {
			const over = covers[i]![pixel]!;
			const [r, g, b] = colors[BLOBS[i]!.color];
			red = r * over + red * (1 - over);
			green = g * over + green * (1 - over);
			blue = b * over + blue * (1 - over);
			alpha = over + alpha * (1 - over);
		}
		if (alpha === 0) continue;
		image.data[pixel * 4] = red / alpha;
		image.data[pixel * 4 + 1] = green / alpha;
		image.data[pixel * 4 + 2] = blue / alpha;
		image.data[pixel * 4 + 3] = alpha * 255;
	}

	context.putImageData(image, 0, 0);
}

const FADE_MS = 1500;
const easeInOut = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

/**
 * The app's animated colour background: one small canvas whose colours glide from whatever is showing to the new
 * palette. A change that arrives in the middle of another just carries on from there, so there is never a moment
 * with less than a whole background on screen. No browser blur is involved, which some draw very slowly.
 */
export default memo(function Backdrop({ palette, fadeMs }: Readonly<{ palette: Palette; fadeMs?: number }>) {
	const canvas = useRef<HTMLCanvasElement>(null);
	// How long a change of colours takes: its own, unless the caller says (a transition that sets the pace).
	const fade = useRef(FADE_MS);
	fade.current = fadeMs ?? FADE_MS;
	const shown = useRef<Colors | null>(null);

	useEffect(() => {
		const context = canvas.current?.getContext('2d');
		if (!context) return;

		const to = toColors(palette);
		const from = shown.current;
		if (!from) {
			shown.current = to;
			draw(context, to);
			return;
		}

		const duration = fade.current;
		let frame = 0;
		let start: number | undefined;
		let drawn = 0;
		const step = (now: number) => {
			start ??= now;
			const t = Math.min(1, (now - start) / duration);
			shown.current = mix(from, to, easeInOut(t));
			// Colours drifting this slowly look the same at 30 frames a second, at a fraction of the work.
			if (now - drawn >= 30 || t === 1) {
				drawn = now;
				draw(context, shown.current);
			}
			if (t < 1) frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	}, [palette.a, palette.b, palette.c]);

	return (
		<canvas
			ref={canvas}
			width={WIDTH}
			height={HEIGHT}
			aria-hidden
			style={{ width: '100%', height: '100%', objectFit: 'cover' }}
		/>
	);
});
