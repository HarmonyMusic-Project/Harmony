// Runs the visualizer: listens, picks the look, draws it, and keeps it smooth on whatever it is running on.

import { Analyser } from './analyser';
import { Bloom } from './bloom';
import { ease } from './draw';
import { LOOKS, lookById, resolveOptions } from './index';
import { PALETTES, Palette, type Tone } from './palette';
import { Quality } from './quality';
import type { Frame, Look } from './types';

/** Auto moves on to another look this often (seconds). */
export const AUTO_EVERY = 20;
/** How long one look takes to give way to the next. */
const CROSSFADE = 0.5;
/** More pixels than this are not worth drawing: a 4K screen's are too small to tell. */
const MOST_PIXELS = 2560 * 1440;
/** Smaller than this across there is no room for a look, only for its margins: nothing is drawn. */
const LEAST = 64;
/** The cover in the middle: this much of the shorter side, up to this many pixels across. The view sizes it the same. */
export const COVER_SHARE = 0.26;
export const COVER_MOST = 360;

/** What the view tells the engine at each frame. */
export type Scene = {
	playing: boolean;
	/** The look chosen, or 'auto'. */
	style: string;
	/** The song, since a look starts afresh with each. */
	song: string;
	options: Record<string, Record<string, unknown>>;
	/** The cover's colours. */
	tones: Tone[];
	reduced: boolean;
};

export class Engine {
	readonly analyser = new Analyser();
	private readonly ctx: CanvasRenderingContext2D | null;
	private readonly bloom: Bloom;
	private readonly quality = new Quality();
	private w = 0;
	private h = 0;
	private density = 1;

	private look: Look = LOOKS[0]!;
	private state: unknown;
	private shown = '';
	private auto = 0;
	private autoFor = 0;
	private fading = 0;

	private o: any = {};
	private optionsOf: unknown = this;

	private blended: Tone[] | null = null;
	private readonly cover = new Palette([{ h: 0, s: 0, l: 80 }]);
	private readonly chosen = new Map<string, Palette>();
	/** Time as the look sees it: it goes faster or slower with the Speed option, and slows down while paused. */
	private clock = 0;
	private pace = 1;

	/** `ghost` holds the look before, while it fades out; `glow` lies under the look and has its light. */
	constructor(
		private readonly canvas: HTMLCanvasElement,
		private readonly ghost: HTMLCanvasElement,
		private readonly glow: HTMLCanvasElement
	) {
		this.ctx = canvas.getContext('2d');
		this.bloom = new Bloom(glow);
	}

	resize(w: number, h: number, density: number) {
		this.w = w;
		this.h = h;
		this.density = density;
		this.fit();
	}

	private fit() {
		const { w, h } = this;
		const most = Math.sqrt(MOST_PIXELS / Math.max(1, w * h));
		const ratio = Math.min(this.density, 2, most) * this.quality.scale;
		const width = Math.max(1, Math.round(w * ratio));
		const height = Math.max(1, Math.round(h * ratio));
		// Setting them clears it, so only when they change; the canvas may have come from another engine already this size.
		if (this.canvas.width !== width || this.canvas.height !== height) {
			this.canvas.width = width;
			this.canvas.height = height;
		}
		this.bloom.resize(width, height);
	}

	/** Whether the look has the cover in the middle, and whether it has the small one, as chosen or as suits it. */
	get covers() {
		const wanted = this.o.cover;
		return {
			middle: wanted === 'center' || (wanted === 'default' && this.look.cover),
			small: wanted === 'small' || (wanted === 'default' && !this.look.cover)
		};
	}

	private choose(scene: Scene, dt: number) {
		if (scene.style === 'auto') {
			// Only while something plays: a paused song keeps the look it was left on.
			if (scene.playing) this.autoFor += dt;
			if (this.autoFor > AUTO_EVERY) {
				this.autoFor = 0;
				this.auto = (this.auto + 1) % LOOKS.length;
			}
		}
		const look = scene.style === 'auto' ? LOOKS[this.auto]! : lookById(scene.style);
		const saved = scene.options[look.id];
		if (look !== this.look || saved !== this.optionsOf) {
			this.optionsOf = saved;
			this.o = resolveOptions(look, saved);
		}
		// A look that remembers things starts afresh when it is chosen and for each song.
		const key = `${look.id}:${scene.song}`;
		if (key === this.shown) return;
		if (this.shown && this.canvas.width > 1) {
			this.ghost.width = this.canvas.width;
			this.ghost.height = this.canvas.height;
			this.ghost.getContext('2d')?.drawImage(this.canvas, 0, 0);
		}
		this.fading = CROSSFADE;
		this.shown = key;
		this.look = look;
		this.state = look.create?.();
	}

	private crossfade(dt: number) {
		if (this.fading <= 0) return;
		this.fading = Math.max(0, this.fading - dt);
		const left = this.fading / CROSSFADE;
		this.canvas.style.opacity = String(1 - left * left);
		this.glow.style.opacity = this.canvas.style.opacity;
		this.ghost.style.opacity = String(left);
		// Nothing is kept of it once it has gone.
		if (this.fading === 0) this.ghost.width = this.ghost.height = 1;
	}

	/** The colours to draw with: the ones chosen, or the cover's, which glide to a new song's rather than jumping. */
	private colours(tones: Tone[], dt: number): Palette {
		if (!this.blended) {
			this.blended = tones.map((tone) => ({ ...tone }));
			this.cover.set(this.blended);
		} else {
			const k = 1 - Math.exp(-dt * 3);
			let moving = false;
			this.blended.forEach((tone, i) => {
				const to = tones[i]!;
				let dh = to.h - tone.h;
				if (dh > 180) dh -= 360;
				if (dh < -180) dh += 360;
				const off = Math.abs(dh) + Math.abs(to.s - tone.s) + Math.abs(to.l - tone.l);
				if (off === 0) return;
				moving = true;
				if (off < 0.5) Object.assign(tone, to);
				else {
					tone.h = (tone.h + dh * k + 360) % 360;
					tone.s += (to.s - tone.s) * k;
					tone.l += (to.l - tone.l) * k;
				}
			});
			if (moving) this.cover.set(this.blended);
		}
		const id = this.o.colors as string;
		if (id === 'cover' || !PALETTES[id]) return this.cover;
		let palette = this.chosen.get(id);
		if (!palette) {
			palette = new Palette(PALETTES[id]!);
			this.chosen.set(id, palette);
		}
		return palette;
	}

	/** Draws the next frame, `dt` seconds after the last. */
	frame(dt: number, scene: Scene) {
		const { ctx, w, h, analyser } = this;
		if (!ctx || w < LEAST || h < LEAST) return;
		if (this.quality.frame(dt)) this.fit();
		this.choose(scene, dt);
		const { o, look } = this;
		// Paused, it winds down to a drift rather than going on as if nothing had happened.
		this.pace = ease(this.pace, scene.playing ? 1 : 0.25, 2.5, dt);
		const step = dt * o.speed * this.pace;
		this.clock += step;
		const hit = analyser.step(this.clock, dt, scene.playing, scene.reduced, o.sensitivity);
		const palette = this.colours(scene.tones, dt);
		const sideways = !!look.rotatable && o.orientation === 'vertical';
		const u = Math.min(w, h);
		const data: Frame = {
			ctx,
			// Turned on its side: the look draws as if across, on a canvas that has been turned.
			w: sideways ? h : w,
			h: sideways ? w : h,
			u,
			core: Math.min(u * COVER_SHARE, COVER_MOST) / 2,
			t: this.clock,
			dt: step,
			flow: analyser.flow * o.speed,
			bands: analyser.bands,
			peaks: analyser.peaks,
			wave: analyser.wave,
			bass: analyser.bass,
			mid: analyser.mid,
			treble: analyser.treble,
			energy: analyser.energy,
			beat: scene.reduced ? 0 : analyser.beat,
			hit,
			playing: scene.playing,
			o,
			palette,
			color: palette.color,
			blend: palette.blend
		};
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
		ctx.setTransform(this.canvas.width / w, 0, 0, this.canvas.height / h, 0, 0);
		ctx.save();
		if (sideways) {
			ctx.translate(w, 0);
			ctx.rotate(Math.PI / 2);
		}
		look.draw(data, this.state);
		ctx.restore();
		this.bloom.spill(this.canvas, this.quality.glow ? o.glow * (look.glow ?? 1) : 0);
		this.crossfade(dt);
	}
}
