import type { Palette } from './palette';

/** What a look is given for each frame. */
export type Frame = {
	ctx: CanvasRenderingContext2D;
	w: number;
	h: number;
	/** The shorter side, which round things are sized from. */
	u: number;
	/** How far the cover in the middle reaches, for what is drawn round it. */
	core: number;
	/** Seconds since the visualizer opened. */
	t: number;
	/** Seconds since the last frame. */
	dt: number;
	/** Seconds that go by faster the louder it is, for what turns or travels. */
	flow: number;
	/** How loud each pitch band is, 0 to 1, low to high, smoothed: quick up, slow down. */
	bands: Float32Array;
	/** The same bands' recent highest, falling slowly (for the caps on bars). */
	peaks: Float32Array;
	/** The shape of the sound, -1 to 1. */
	wave: Float32Array;
	bass: number;
	mid: number;
	treble: number;
	/** How loud it all is, changing slowly. */
	energy: number;
	/** 1 at the moment of a beat, fading to 0. */
	beat: number;
	/** True on the frame a beat lands. */
	hit: boolean;
	playing: boolean;
	/** The options for this look, with what the person chose (or the default) for each. */
	o: any;
	palette: Palette;
	/** One of the cover's three colours (0, 1 or 2), as a CSS colour. `lift` makes it lighter or darker, in lightness points. */
	color: (index: number, alpha?: number, lift?: number) => string;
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
	/** How strongly it glows, 1 unless said: less for the looks that are large areas of light already. */
	glow?: number;
	/** What can be changed about it, besides the ones every look has. */
	options?: Opt[];
	/** Whether it can be turned on its side (then the options offer it). */
	rotatable?: boolean;
	/** Made again for each song and each time the look is chosen, for the ones that remember things between frames. */
	create?: () => unknown;
	draw: (frame: Frame, state: any) => void;
};
