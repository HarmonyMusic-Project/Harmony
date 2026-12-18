import { useSetAtom } from 'jotai';
import { useEffect, useRef } from 'react';
import { mixTintAtom } from '../../atoms/MixTransitionAtom';
import type { Media } from '../../types/content/Media';
import { getImageUrl } from '../../util/api';
import { mixLive } from '../../util/mixLive';

/** Each cover is cut into this many tiles across and down. */
const TILES = 10;

/** A cover's picture, to draw from. Only drawn, never read back, so it needs no CORS. */
function loadPicture(media: Media) {
	const img = new Image();
	img.referrerPolicy = 'no-referrer';
	img.src = getImageUrl(media.thumbnail ?? '');
	return img;
}

const ready = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;

/** The square of a picture the cover shows: its middle, as `object-fit: cover` crops it. A picture that isn't square is not squashed. */
const squareOf = (img: HTMLImageElement) => {
	const side = Math.min(img.naturalWidth, img.naturalHeight);
	return { x: (img.naturalWidth - side) / 2, y: (img.naturalHeight - side) / 2, side };
};

/** The longest the dissolve and the rebuild take, however long the songs overlap (s). */
const LONGEST = 6.5;

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const smooth = (e: number) => e * e * (3 - 2 * e);
const inOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
/** How much of the mix a tile spends lifting off before it comes away. */
const LIFT = 0.06;
/** How long the shine takes to cross the coming cover (ms), and how long after the last piece lands it ends. */
const SHINE_MS = 700;
const SHINE_AFTER_MS = 250;

type Box = { x: number; y: number; w: number; h: number };

/** A tile that has come away from the going cover, on its way to its place on the coming one. */
type Flake = {
	/** Which tile of the going cover it is, and which tile of the coming one it becomes. */
	from: number;
	into: number;
	/** Where it left, on screen. */
	x0: number;
	y0: number;
	born: number;
	life: number;
	/** How far it rises on its way (px, up or down) and how much it turns. */
	lift: number;
	spin: number;
};

/**
 * While a song is mixed into the next, the going cover dissolves into the coming one, and the coming one is built out of it.
 * The going cover is cut into tiles that come away one by one, the ones nearest the other cover first, and fly across as
 * pieces of its own picture; each lands in its own place on the coming cover and turns into that part of the new picture,
 * so the coming cover is empty at the start and whole when the last has landed. It all follows the mix's real progress
 * (`mixLive`), not a timer of its own. Drawn on a canvas laid over the row of covers; the covers' real positions are read
 * each frame, so it follows them as they slide.
 */
export default function CoverBridge({
	from,
	to,
	seconds,
	ending = false,
	width,
	onReady,
	onDone
}: {
	from: Media;
	to: Media;
	seconds: number;
	/** The mix is over: everything left comes away and lands, rather than being cut off. */
	ending?: boolean;
	/** How wide the canvas is: both covers and the space between them. */
	width: number;
	/** Called when both pictures are loaded and drawn here, so the page's own copies of the covers can be hidden. */
	onReady?: () => void;
	/** Called once, when the going cover has dissolved and the coming one is built: the bar can settle, though the mix goes on. */
	onDone?: () => void;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const readyRef = useRef(onReady);
	readyRef.current = onReady;
	const doneRef = useRef(onDone);
	doneRef.current = onDone;
	const setTint = useSetAtom(mixTintAtom);
	const endingRef = useRef(ending);
	endingRef.current = ending;

	useEffect(() => {
		const canvas = canvasRef.current;
		const row = canvas?.parentElement;
		if (!canvas || !row) return;
		const context = canvas.getContext('2d');
		if (!context) return;

		const oldPicture = loadPicture(from);
		const newPicture = loadPicture(to);

		// Each tile of the going cover has a fixed place in the order they come away: near the coming cover first, in a sweep,
		// with a little scatter.
		const order: number[] = [];
		const gone: boolean[] = [];
		// When each tile of the coming cover was built (0: not yet).
		const built: number[] = [];
		for (let j = 0; j < TILES; j++) {
			for (let i = 0; i < TILES; i++) {
				const u = (i + 0.5) / TILES;
				const v = (j + 0.5) / TILES;
				order.push(clamp((1 - u) * 0.7 + v * 0.06 + Math.random() * 0.24) * 0.85);
				gone.push(false);
				built.push(0);
			}
		}

		const flakes: Flake[] = [];
		const startedAt = performance.now();
		const total = Math.max(2, seconds) * 1000;
		// The background glides to the coming song's colours over as long as this takes (a little more, for the settling at the
		// end), starting now.
		setTint(Math.round(Math.min(LONGEST * 1000, total) + 350));
		let frame = 0;
		let announced = false;
		let finished = false;
		// When the last piece lands, for the shine to end with it.
		let shineEnd = 0;
		// Where the going cover is, kept as it was during the mix: afterwards its place closes up, but its tiles still come
		// away from where it was.
		let going: Box | null = null;

		const draw = (now: number) => {
			frame = requestAnimationFrame(draw);

			const bounds = canvas.getBoundingClientRect();
			const dpr = window.devicePixelRatio || 1;
			const w = Math.round(bounds.width * dpr);
			const h = Math.round(bounds.height * dpr);
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
			}
			context.setTransform(dpr, 0, 0, dpr, 0, 0);
			context.clearRect(0, 0, bounds.width, bounds.height);

			const covers = [...row.children].filter((el) => el !== canvas).slice(0, 2);
			if (covers.length < 2) return;
			const boxes = covers.map((el) => {
				const r = el.getBoundingClientRect();
				return { x: r.left - bounds.left, y: r.top - bounds.top, w: r.width, h: r.height };
			});
			const [a, b] = boxes;
			if (!a || !b) return;
			if (!endingRef.current || !going) going = { x: a.x, y: a.y, w: a.w, h: a.h };
			const g = going;

			// How far the mix is, as the mix says (by its own clock if it has said nothing yet).
			const own = clamp((now - startedAt) / total);
			const mixProgress = mixLive.progress > 0 || own < 0.05 ? clamp(mixLive.progress) : own;
			// However long the songs overlap, this takes no longer than LONGEST: it is done by then, and the bar settles.
			const progress = endingRef.current
				? 1
				: clamp((mixProgress * total) / 1000 / Math.min(LONGEST, total / 1000));
			const drawable = ready(oldPicture) && ready(newPicture);

			const gapRight = b.x;
			const middleY = (a.y + a.h / 2 + b.y + b.h / 2) / 2;
			const tile = g.w / TILES;
			const tileH = g.h / TILES;
			const newTile = b.w / TILES;
			const newTileH = b.h / TILES;
			const rounded = typeof context.roundRect === 'function';

			if (drawable) {
				if (!announced) {
					announced = true;
					readyRef.current?.();
				}

				// The coming cover as far as it has been built: each tile there once its piece has landed.
				context.save();
				context.beginPath();
				if (rounded) context.roundRect(b.x, b.y, b.w, b.h, 5);
				else context.rect(b.x, b.y, b.w, b.h);
				context.clip();
				const newSquare = squareOf(newPicture);
				const newCut = newSquare.side / TILES;
				const newCutH = newCut;
				for (let j = 0; j < TILES; j++) {
					for (let i = 0; i < TILES; i++) {
						const at = built[j * TILES + i] ?? 0;
						if (!at) continue;
						// Whole at once: the piece that built it is already the same picture, so there is nothing to fade in.
						context.globalAlpha = 1;
						context.drawImage(
							newPicture,
							newSquare.x + i * newCut,
							newSquare.y + j * newCutH,
							newCut,
							newCutH,
							b.x + i * newTile,
							b.y + j * newTileH,
							newTile + 0.6,
							newTileH + 0.6
						);
					}
				}
				context.restore();

				// The tiles still on the going cover: each comes away when the mix has gone that far.
				context.save();
				if (rounded) {
					context.beginPath();
					context.roundRect(g.x, g.y, g.w, g.h, 5);
					context.clip();
				}
				const oldSquare = squareOf(oldPicture);
				const cut = oldSquare.side / TILES;
				const cutH = cut;
				for (let j = 0; j < TILES; j++) {
					for (let i = 0; i < TILES; i++) {
						const index = j * TILES + i;
						if (gone[index]) continue;
						if (progress >= (order[index] ?? 1)) {
							gone[index] = true;
							flakes.push({
								from: index,
								// It lands on the mirror of its place, so what leaves first lands nearest and the coming cover builds
								// outward from the side facing the going one.
								into: j * TILES + (TILES - 1 - i),
								x0: g.x + (i + 0.5) * tile,
								y0: g.y + (j + 0.5) * tileH,
								born: now,
								life: 800 + Math.random() * 450,
								lift: (Math.random() - 0.5) * 12,
								spin: (Math.random() - 0.5) * 2.4
							});
							continue;
						}
						// A tile about to go lifts first: it eases towards the coming cover and loosens.
						const warm = clamp((progress - ((order[index] ?? 1) - LIFT)) / LIFT);
						const lifted = smooth(warm);
						const grow = 1 + 0.14 * lifted;
						const tw = (tile + 0.6) * grow;
						const th = (tileH + 0.6) * grow;
						context.globalAlpha = 0.9 * (1 - 0.35 * lifted);
						context.drawImage(
							oldPicture,
							oldSquare.x + i * cut,
							oldSquare.y + j * cutH,
							cut,
							cutH,
							g.x + i * tile + lifted * tile * 0.4 - (tw - tile) / 2,
							g.y + j * tileH + Math.sin(index * 7.3) * lifted * 1.2 - (th - tileH) / 2,
							tw,
							th
						);
					}
				}
				context.restore();

				// The tiles that have come away, flying across to their places: each turns from a piece of the old picture into
				// a piece of the new as it goes, and builds that part of the coming cover as it lands.
				for (let i = flakes.length - 1; i >= 0; i--) {
					const f = flakes[i];
					if (!f) continue;
					const k = (now - f.born) / f.life;
					const target = f.into;
					const ti = target % TILES;
					const tj = Math.floor(target / TILES);
					if (k >= 1) {
						if (!built[target]) built[target] = now;
						flakes.splice(i, 1);
						continue;
					}
					const e = inOut(k);
					const x1 = b.x + (ti + 0.5) * newTile;
					const y1 = b.y + (tj + 0.5) * newTileH;
					const x = f.x0 + (x1 - f.x0) * e;
					const base = f.y0 + (y1 - f.y0) * e;
					// It narrows in to the pinch of the stream, and out again, rising a little on its way.
					const y =
						middleY + (base - middleY) * (1 - 0.7 * Math.sin(Math.PI * e)) + Math.sin(Math.PI * e) * f.lift;
					const side = newTile * (1 - 0.4 * Math.sin(Math.PI * e));
					const fi = f.from % TILES;
					const fj = Math.floor(f.from / TILES);
					const turn = smooth(clamp((k - 0.3) / 0.6));
					context.save();
					context.translate(x, y);
					// It turns to face the way it lands only to be square on arrival.
					context.rotate(f.spin * Math.sin(Math.PI * e));
					// The old picture stays solid and the new one comes in over it: fading one out as the other fades in would let the
					// piece go see-through half way.
					context.globalAlpha = Math.min(1, k * 10);
					context.drawImage(
						oldPicture,
						oldSquare.x + fi * cut,
						oldSquare.y + fj * cutH,
						cut,
						cutH,
						-side / 2,
						-side / 2,
						side,
						side
					);
					context.globalAlpha = Math.min(1, k * 10) * turn;
					context.drawImage(
						newPicture,
						newSquare.x + ti * newCut,
						newSquare.y + tj * newCutH,
						newCut,
						newCutH,
						-side / 2,
						-side / 2,
						side,
						side
					);
					context.restore();
				}
				// The shine: a soft diagonal highlight crosses the coming cover, at an easy pace, timed to end a little after the last
				// piece lands. Once every tile has come away the moment of the last landing is known, so it starts that long before.
				if (!shineEnd && gone.every(Boolean) && flakes.length > 0) {
					shineEnd = Math.max(...flakes.map((f) => f.born + f.life)) + SHINE_AFTER_MS;
				}
				const t = shineEnd ? (now - (shineEnd - SHINE_MS)) / SHINE_MS : 0;
				if (t > 0 && t < 1) {
					const band = b.w * 0.7;
					const x = b.x - band + (b.w + band * 1.6) * smooth(t);
					context.save();
					context.beginPath();
					if (rounded) context.roundRect(b.x, b.y, b.w, b.h, 5);
					else context.rect(b.x, b.y, b.w, b.h);
					context.clip();
					// Skewed, so the band lies on the diagonal.
					context.translate(x, b.y);
					context.transform(1, 0, -0.55, 1, 0, 0);
					const shine = context.createLinearGradient(0, 0, band, 0);
					shine.addColorStop(0, 'rgba(255,255,255,0)');
					shine.addColorStop(0.5, 'rgba(255,255,255,0.5)');
					shine.addColorStop(1, 'rgba(255,255,255,0)');
					context.fillStyle = shine;
					context.fillRect(0, 0, band, b.h);
					context.restore();
				}
			}
			if (
				!finished &&
				!endingRef.current &&
				drawable &&
				progress >= 1 &&
				flakes.length === 0 &&
				gone.every(Boolean)
			) {
				finished = true;
				doneRef.current?.();
			}
		};

		frame = requestAnimationFrame(draw);
		return () => {
			cancelAnimationFrame(frame);
			setTint(null);
		};
	}, [from, to, seconds, setTint]);

	return (
		<canvas
			ref={canvasRef}
			aria-hidden
			style={{
				position: 'absolute',
				top: -18,
				left: 0,
				width,
				height: 'calc(100% + 36px)',
				pointerEvents: 'none',
				zIndex: 2
			}}
		/>
	);
}
