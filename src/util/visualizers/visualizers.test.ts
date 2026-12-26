import { beforeAll, describe, expect, test } from 'bun:test';
import { Engine, type Scene } from './engine';
import { LOOKS, optionsOf, resolveOptions } from './index';
import { PALETTES, Palette, toneOf } from './palette';
import { Quality } from './quality';

const problems: string[] = [];

/** A canvas that draws nothing, and notes any number given to it that isn't one, or a radius under zero. */
function fakeCanvas(): HTMLCanvasElement {
	const canvas = { width: 300, height: 150, style: {} } as unknown as HTMLCanvasElement;
	const gradient = { addColorStop: (stop: number) => check('addColorStop', [stop]) };
	const check = (name: string, args: unknown[]) => {
		for (const arg of args) if (typeof arg === 'number' && !Number.isFinite(arg)) problems.push(`${name}: ${arg}`);
		if (name === 'arc' && (args[2] as number) < 0) problems.push('arc: radius under zero');
		if (name === 'addColorStop' && ((args[0] as number) < 0 || (args[0] as number) > 1))
			problems.push('stop outside');
	};
	const ctx = new Proxy({ canvas } as Record<string, unknown>, {
		get(target, name: string) {
			if (name in target) return target[name];
			return (...args: unknown[]) => {
				check(name, args);
				if (name.startsWith('create') && name.endsWith('Gradient')) return gradient;
				if (name === 'createImageData')
					return { data: new Uint8ClampedArray((args[0] as number) * (args[1] as number) * 4) };
				if (name === 'getTransform') return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
			};
		}
	});
	(canvas as unknown as { getContext: () => unknown }).getContext = () => ctx;
	return canvas;
}

beforeAll(() => {
	const scope = globalThis as Record<string, unknown>;
	scope['document'] ??= { createElement: fakeCanvas };
	scope['Path2D'] ??= class {
		moveTo() {}
		lineTo() {}
		arc() {}
		roundRect() {}
		quadraticCurveTo() {}
		closePath() {}
	};
});

const tones = ['rgb(190,60,130)', 'rgb(60,110,200)', 'rgb(60,190,170)'].map(toneOf);
const scene = (style: string, options = {}): Scene => ({
	playing: true,
	style,
	song: 'a',
	options: { [style]: options },
	tones,
	reduced: false
});
const engine = (w = 900, h = 500) => {
	const made = new Engine(fakeCanvas(), fakeCanvas(), fakeCanvas());
	made.resize(w, h, 1);
	return made;
};

describe('looks', () => {
	for (const look of LOOKS) {
		test(`${look.id} draws whatever its options and the size of the screen`, () => {
			problems.length = 0;
			const ends = (pick: (opt: Extract<ReturnType<typeof optionsOf>[number], { type: 'range' }>) => number) =>
				Object.fromEntries(optionsOf(look).map((o) => [o.id, o.type === 'range' ? pick(o) : o.value]));
			const chosen: Record<string, unknown>[] = [{}, ends((o) => o.min), ends((o) => o.max)];
			for (const opt of look.options ?? []) {
				if (opt.type === 'toggle') chosen.push({ [opt.id]: !opt.value });
				if (opt.type === 'choice') for (const { value } of opt.choices) chosen.push({ [opt.id]: value });
			}
			if (look.rotatable) chosen.push({ orientation: 'vertical' });
			for (const [w, h] of [
				[900, 500],
				[320, 700],
				[64, 64],
				[40, 30]
			] as const) {
				for (const options of chosen) {
					const running = engine(w, h);
					const playing = scene(look.id, options);
					for (let i = 0; i < 80; i++) running.frame(1 / 60, playing);
					running.resize(h, w, 2);
					for (let i = 0; i < 10; i++) running.frame(0.1, { ...playing, playing: false });
				}
			}
			expect(problems).toEqual([]);
		});
	}

	test('a choice that no longer exists falls back, and a number is kept within its range', () => {
		const look = LOOKS.find(({ id }) => id === 'bars')!;
		const values = resolveOptions(look, { layout: 'gone', count: 999, caps: 'yes' });
		expect(values['layout']).toBe('bottom');
		expect(values['count']).toBe(96);
		expect(values['caps']).toBe(true);
	});
});

describe('palette', () => {
	test('gives the three colours as they are, and only colours in between', () => {
		const palette = new Palette(PALETTES['neon']!);
		expect(palette.blend(0)).toBe(palette.color(0));
		expect(palette.blend(0.5)).toBe(palette.color(1));
		expect(palette.blend(1)).toBe(palette.color(2));
		expect(palette.color(0, 0.5)).toMatch(/^rgba\(\d+,\d+,\d+,0\.5\)$/);
		expect(palette.blend(-3, 9)).toBe(palette.blend(0));
	});

	test('keeps a grey cover grey', () => {
		const palette = new Palette(['rgb(40,40,40)', 'rgb(120,120,120)', 'rgb(200,200,200)'].map(toneOf));
		const [r, g, b] = palette.color(1).match(/\d+/g)!.map(Number);
		expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThan(4);
	});
});

describe('quality', () => {
	const run = (quality: Quality, frames: number, seconds: (scale: number) => number) => {
		for (let i = 0; i < frames; i++) quality.frame(seconds(quality.scale));
	};

	test('stays whole while the frames come on time', () => {
		const quality = new Quality();
		run(quality, 2000, () => 1 / 60);
		expect(quality.scale).toBe(1);
	});

	test('draws fewer pixels until it keeps up', () => {
		const quality = new Quality();
		run(quality, 2000, (scale) => 0.03 * scale * scale);
		expect(quality.scale).toBe(0.8);
		expect(quality.glow).toBe(true);
	});

	test('goes back to all of them where fewer make no difference', () => {
		const quality = new Quality();
		run(quality, 2000, () => 1 / 30);
		expect(quality.scale).toBe(1);
	});
});

test('glows on canvases another engine has already used', () => {
	const canvases = [fakeCanvas(), fakeCanvas(), fakeCanvas()] as const;
	for (let i = 0; i < 2; i++) {
		canvases[2].width = 1;
		const running = new Engine(...canvases);
		running.resize(900, 500, 1);
		expect(canvases[2].width).toBe(225);
	}
});

test('Auto goes on to the next look, but not while paused', () => {
	const running = engine();
	const auto = { ...scene('auto'), options: {} };
	const first = running.covers;
	for (let i = 0; i < 300; i++) running.frame(0.1, { ...auto, playing: false });
	expect(running.covers).not.toEqual({ middle: false, small: false });
	for (let i = 0; i < 205; i++) running.frame(0.1, auto);
	// From the ring, which has the cover in the middle, to the equalizer, which doesn't.
	expect(first.middle).toBe(false);
	expect(running.covers).toEqual({ middle: false, small: true });
});
