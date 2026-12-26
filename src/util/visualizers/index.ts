// The looks of the visualizer. Each one draws a frame of the same analysis of the sound (see `Analyser`), so a new one only
// has to say how to draw it, and be added to the list below. `Engine` runs them.

import { choice, clamp, range } from './draw';
import { bars, helix, loudness, matrix, mirror, scope, spectrogram } from './looks/lines';
import { fireworks, fountain, network, rain, sparks, warp } from './looks/particles';
import { bloom, orbit, pulse, radar, ring, star, sunburst, tunnel } from './looks/round';
import { aurora, blobs, flames, hive, lasers, lightning, mountain, synthwave } from './looks/scenes';
import type { Look, Opt } from './types';

export { Analyser, BANDS, WAVE } from './analyser';
export { PALETTES, Palette, type Tone, toneOf } from './palette';
export type { Frame, Look, Opt } from './types';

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
	range('speed', 'Speed', 1, 0.25, 2.5, 0.05),
	range('glow', 'Glow', 1, 0, 2, 0.1)
];

/** Only the looks that can be turned on their side have this one. */
export const ORIENTATION_OPTION: Opt = choice('orientation', 'Direction', 'horizontal', [
	['horizontal', 'Across'],
	['vertical', 'Up and down']
]);

/** Every option a look has, the shared ones first. */
export const optionsOf = (look: Look): Opt[] => [
	...GLOBAL_OPTIONS,
	...(look.rotatable ? [ORIENTATION_OPTION] : []),
	...(look.options ?? [])
];

/** The look's options with what was chosen laid over the defaults (a choice that no longer exists falls back to the default). */
export function resolveOptions(look: Look, saved: Record<string, unknown> | undefined): Record<string, any> {
	const out: Record<string, any> = {};
	for (const opt of optionsOf(look)) {
		const chosen = saved?.[opt.id];
		if (opt.type === 'range')
			out[opt.id] = typeof chosen === 'number' ? clamp(chosen, opt.min, opt.max) : opt.value;
		else if (opt.type === 'toggle') out[opt.id] = typeof chosen === 'boolean' ? chosen : opt.value;
		else
			out[opt.id] =
				typeof chosen === 'string' && opt.choices.some((c) => c.value === chosen) ? chosen : opt.value;
	}
	return out;
}
