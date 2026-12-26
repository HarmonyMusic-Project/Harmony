// The colours the looks draw with. The three tones of the cover are blended in OKLCH, where the way from one to another
// stays as bright and as vivid as its ends, into a table; every colour asked for is then a look-up rather than a new
// string, and the soft lights (which would each need a gradient) are pictures painted once and drawn many times.

/** A colour as hue (0 to 360), saturation and lightness (0 to 100). */
export type Tone = { h: number; s: number; l: number };

const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));

/** Reads 'rgb(r, g, b)' or '#rrggbb' and brightens it enough to glow over the dark background: covers are often dark. */
export function toneOf(color: string): Tone {
	let r = 255;
	let g = 0;
	let b = 103;
	const rgb = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(color);
	const hex = /^#([0-9a-f]{6})/i.exec(color);
	if (rgb) [r, g, b] = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
	else if (hex)
		[r, g, b] = [
			parseInt(hex[1]!.slice(0, 2), 16),
			parseInt(hex[1]!.slice(2, 4), 16),
			parseInt(hex[1]!.slice(4, 6), 16)
		];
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
	const sat = d === 0 ? 0 : (d / (1 - Math.abs(2 * l - 1))) * 100;
	return {
		h: (h + 360) % 360,
		// A black and white cover stays so: pushing its greys up would turn them all red.
		s: d < 0.05 ? sat : clamp(sat, 55, 100),
		l: clamp(l * 100, 52, 70)
	};
}

/** Lightness, chroma and hue (in radians), in OKLCH. */
type Lch = [number, number, number];

function lchOf({ h, s, l }: Tone): Lch {
	const sat = s / 100;
	const light = l / 100;
	const a = sat * Math.min(light, 1 - light);
	const channel = (n: number) => {
		const k = (n + h / 30) % 12;
		const v = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
		return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	const r = channel(0);
	const g = channel(8);
	const b = channel(4);
	const L = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const M = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const S = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const A = 1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S;
	const B = 0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S;
	return [0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S, Math.hypot(A, B), Math.atan2(B, A)];
}

function rgbOf(lightness: number, chroma: number, hue: number): [number, number, number] {
	const a = chroma * Math.cos(hue);
	const b = chroma * Math.sin(hue);
	const L = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const M = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const S = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
	const out = (v: number) => Math.round(255 * clamp(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
	return [
		out(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
		out(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
		out(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S)
	];
}

/** How many steps there are along the three colours. */
const STEPS = 64;
/** The pictures of lights: a column for each of this many colours, a row for each kind. */
const HUES = 16;
const CELL = 128;
const BEAM = 32;
/** The colours glide to the next song's; while they do, the pictures are painted again only this often. */
const REPAINT_MS = 90;

/** Where each kind of light is in the sheet, and how tall. */
const ROWS = {
	/** A point of light with a white-hot middle. */
	dot: [0, CELL],
	/** A soft cloud of light, with no middle to speak of. */
	haze: [CELL, CELL],
	/** Bright at the left and fading to the right, soft above and below. */
	beam: [CELL * 2, BEAM],
	/** Bright near the bottom and fading upwards, the same all the way across. */
	veil: [CELL * 2 + BEAM, CELL]
} as const;
export type Light = keyof typeof ROWS;

export class Palette {
	private lch: Lch[] = [];
	private rgb = new Map<number, string>();
	private css = new Map<number, string>();
	private sheet: HTMLCanvasElement | null = null;
	private painted = Number.NEGATIVE_INFINITY;
	private stale = true;
	private heat: Uint32Array | null = null;

	constructor(tones: Tone[]) {
		this.set(tones);
	}

	set(tones: Tone[]) {
		const ends = [0, 1, 2].map((i) => lchOf(tones[i % tones.length]!));
		this.lch = Array.from({ length: STEPS + 1 }, (_, i) => {
			const at = (i / STEPS) * 2;
			const from = ends[Math.min(1, Math.floor(at))]!;
			const to = ends[Math.min(1, Math.floor(at)) + 1]!;
			const k = at - Math.min(1, Math.floor(at));
			// The short way round the wheel; a grey has no hue of its own, so it takes the other's.
			const h0 = from[1] < 0.02 ? to[2] : from[2];
			let turn = (to[1] < 0.02 ? h0 : to[2]) - h0;
			if (turn > Math.PI) turn -= Math.PI * 2;
			if (turn < -Math.PI) turn += Math.PI * 2;
			return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, h0 + turn * k];
		});
		this.rgb.clear();
		this.css.clear();
		this.heat = null;
		this.stale = true;
	}

	private channels(step: number, lift: number): [number, number, number] {
		const [l, c, h] = this.lch[step]!;
		// Lighter also means nearer to white, or the brightest colours would stay flat.
		return rgbOf(
			clamp(l + lift * (lift > 0 ? 0.0075 : 0.0095), 0.05, 0.99),
			c * (lift > 0 ? 1 - lift * 0.012 : 1),
			h
		);
	}

	private pick(step: number, alpha: number, lift: number) {
		const level = clamp(Math.round(lift), -60, 60) + 60;
		const base = step * 121 + level;
		const key = base * 101 + Math.round(clamp(alpha) * 100);
		let css = this.css.get(key);
		if (!css) {
			let rgb = this.rgb.get(base);
			if (!rgb) {
				rgb = this.channels(step, level - 60).join(',');
				this.rgb.set(base, rgb);
			}
			css = `rgba(${rgb},${(key % 101) / 100})`;
			this.css.set(key, css);
		}
		return css;
	}

	/** One of the cover's three colours (0, 1 or 2). `lift` makes it lighter or darker, in points of 100. */
	color = (index: number, alpha = 1, lift = 0) => this.pick((((index % 3) + 3) % 3) * (STEPS / 2), alpha, lift);

	/** A colour along the three, from 0 to 1. */
	blend = (position: number, alpha = 1, lift = 0) => this.pick(Math.round(clamp(position) * STEPS), alpha, lift);

	/** From nothing to white-hot through the colours, as 256 pixels, for the looks that are made pixel by pixel. */
	ramp(): Uint32Array {
		if (this.heat) return this.heat;
		const bytes = new Uint8ClampedArray(256 * 4);
		for (let i = 0; i < 256; i++) {
			const v = i / 255;
			const [r, g, b] = this.channels(Math.round(v * STEPS), -14 + v * 26 + Math.max(0, v - 0.8) * 110);
			bytes.set([r, g, b, 255 * Math.min(1, v * 1.7) ** 1.3], i * 4);
		}
		this.heat = new Uint32Array(bytes.buffer);
		return this.heat;
	}

	private paint() {
		this.sheet ??= document.createElement('canvas');
		this.sheet.width = HUES * CELL;
		this.sheet.height = ROWS.veil[0] + CELL;
		const ctx = this.sheet.getContext('2d');
		if (!ctx) return;
		const half = CELL / 2;
		for (let i = 0; i < HUES; i++) {
			const pos = i / (HUES - 1);
			const x = i * CELL;
			const fill = (gradient: CanvasGradient, row: Light, stops: [number, number, number][]) => {
				for (const [stop, alpha, lift] of stops) gradient.addColorStop(stop, this.blend(pos, alpha, lift));
				ctx.fillStyle = gradient;
				ctx.fillRect(x, ROWS[row][0], CELL, ROWS[row][1]);
			};
			const round = (row: Light) => {
				const y = ROWS[row][0] + half;
				return ctx.createRadialGradient(x + half, y, 0, x + half, y, half - 1);
			};
			fill(round('dot'), 'dot', [
				[0, 1, 45],
				[0.2, 1, 24],
				[0.34, 0.62, 8],
				[0.6, 0.16, 0],
				[1, 0, 0]
			]);
			fill(round('haze'), 'haze', [
				[0, 1, 4],
				[0.25, 0.72, 2],
				[0.5, 0.3, 0],
				[0.75, 0.07, 0],
				[1, 0, 0]
			]);
			fill(ctx.createLinearGradient(x, 0, x + CELL, 0), 'beam', [
				[0, 1, 14],
				[0.3, 0.62, 6],
				[0.7, 0.2, 0],
				[1, 0, 0]
			]);
			fill(ctx.createLinearGradient(0, ROWS.veil[0], 0, ROWS.veil[0] + CELL), 'veil', [
				[0, 0, 0],
				[0.35, 0.12, 0],
				[0.75, 0.5, 2],
				[0.93, 1, 14],
				[1, 0, 8]
			]);
		}
		// The beams are soft above and below as well.
		const [top, tall] = ROWS.beam;
		const soft = ctx.createLinearGradient(0, top, 0, top + tall);
		for (const [stop, alpha] of [
			[0, 0],
			[0.3, 0.22],
			[0.5, 1],
			[0.7, 0.22],
			[1, 0]
		] as const)
			soft.addColorStop(stop, `rgba(0,0,0,${alpha})`);
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, top, HUES * CELL, tall);
		ctx.clip();
		ctx.globalCompositeOperation = 'destination-in';
		ctx.fillStyle = soft;
		ctx.fillRect(0, top, HUES * CELL, tall);
		ctx.restore();
	}

	/** Draws one of the lights in the colour at `pos`, filling the rectangle. */
	light(ctx: CanvasRenderingContext2D, kind: Light, pos: number, x: number, y: number, w: number, h: number) {
		if (this.stale && performance.now() - this.painted > REPAINT_MS) {
			this.paint();
			this.stale = false;
			this.painted = performance.now();
		}
		if (!this.sheet || !(w > 0) || !(h > 0)) return;
		const [top, tall] = ROWS[kind];
		// A pixel in from the sides, so the neighbours don't show at the edge.
		ctx.drawImage(
			this.sheet,
			Math.round(clamp(pos) * (HUES - 1)) * CELL + 1,
			top + (kind === 'veil' ? 1 : 0),
			CELL - 2,
			tall - (kind === 'veil' ? 2 : 0),
			x,
			y,
			w,
			h
		);
	}
}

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
