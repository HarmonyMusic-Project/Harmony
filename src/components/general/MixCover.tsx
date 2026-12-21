import { useEffect, useRef, useState } from 'react';
import { mixLive } from '../../util/mixLive';
import FadingCover from './FadingCover';

/** The cover is cut into this many tiles across and down. */
const TILES = 12;
/** The longest it takes (s), as in the player bar, however long the songs overlap. */
const LONGEST = 6.5;
/** How much of the whole one tile's flight takes. */
const FLIGHT = 0.3;
/** How far past the cover's edges the tiles have room to fly, as a part of its size. */
const ROOM = 0.3;
const SHINE_MS = 800;
/** How long what is left takes when the mix ends before it is done (ms). */
const FINISH_MS = 700;

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const smooth = (k: number) => k * k * (3 - 2 * k);

type Run = { key: string; from: string; to: string; seconds: number };

const loadPicture = (src: string) => {
	const image = new Image();
	image.referrerPolicy = 'no-referrer';
	image.src = src;
	return image;
};

/** The square of a picture the cover shows: its middle, as `object-fit: cover` crops it. */
const squareOf = (image: HTMLImageElement) => {
	const side = Math.min(image.naturalWidth, image.naturalHeight);
	return { x: (image.naturalWidth - side) / 2, y: (image.naturalHeight - side) / 2, side };
};

/**
 * The going cover bursting into the coming one: from the middle outwards its tiles come away, fly out turning over, and land
 * back in their places as the new picture, which a shine then crosses. It follows how far the mix really is.
 */
function Burst({
	run,
	ending,
	onReady,
	onDone
}: Readonly<{ run: Run; ending: boolean; onReady: () => void; onDone: () => void }>) {
	const ref = useRef<HTMLCanvasElement>(null);
	const live = useRef({ ending, onReady, onDone });
	live.current = { ending, onReady, onDone };

	useEffect(() => {
		const canvas = ref.current;
		const context = canvas?.getContext('2d');
		if (!canvas || !context) return;

		const before = loadPicture(run.from);
		const after = loadPicture(run.to);
		const middle = (TILES - 1) / 2;
		const tiles = Array.from({ length: TILES * TILES }, (_, i) => {
			const column = i % TILES;
			const row = Math.floor(i / TILES);
			const dx = (column - middle) / middle;
			const dy = (row - middle) / middle;
			const far = Math.hypot(dx, dy) / Math.SQRT2;
			// Mostly straight out from the middle, each a little its own way.
			const angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.1;
			return {
				column,
				row,
				start: clamp(far * 0.8 + Math.random() * 0.2) * (1 - FLIGHT),
				reach: 0.08 + Math.random() * 0.16,
				x: Math.cos(angle),
				y: Math.sin(angle),
				spin: (Math.random() - 0.5) * 1.8
			};
		});

		const startedAt = performance.now();
		const total = Math.max(2, run.seconds) * 1000;
		const length = Math.min(LONGEST * 1000, total);
		let frame = 0;
		let told = false;
		let reached = 0;
		let last = startedAt;
		let landedAt = 0;

		const draw = (now: number) => {
			frame = requestAnimationFrame(draw);
			const passed = now - last;
			last = now;
			const failed = (image: HTMLImageElement) => image.complete && image.naturalWidth === 0;
			if (failed(before) || failed(after)) {
				cancelAnimationFrame(frame);
				live.current.onDone();
				return;
			}
			if (!before.complete || !after.complete) return;

			const own = clamp((now - startedAt) / total);
			// Just started, it can still say what the mix before this one left there.
			const said = own < 0.05 && mixLive.progress > 0.9 ? 0 : mixLive.progress;
			// Only ever forwards. Once the mix is over what is left hurries to its end rather than being cut off.
			reached = live.current.ending
				? clamp(reached + passed / FINISH_MS)
				: Math.max(reached, clamp(((said > 0 ? said : own) * total) / length));

			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const side = Math.round(canvas.clientWidth * dpr);
			if (!side) return;
			if (canvas.width !== side) canvas.width = canvas.height = side;
			context.setTransform(1, 0, 0, 1, 0, 0);
			context.clearRect(0, 0, side, side);

			const size = side / (1 + ROOM * 2);
			const edge = (side - size) / 2;
			// Whole pixels, or a hairline of the background shows between tiles that are at rest.
			const at = (n: number) => Math.round(edge + (n * size) / TILES);
			const a = squareOf(before);
			const b = squareOf(after);
			const paint = (
				image: HTMLImageElement,
				crop: typeof a,
				column: number,
				row: number,
				x: number,
				y: number,
				w: number,
				h: number
			) =>
				context.drawImage(
					image,
					crop.x + (column * crop.side) / TILES,
					crop.y + (row * crop.side) / TILES,
					crop.side / TILES,
					crop.side / TILES,
					x,
					y,
					w,
					h
				);
			const outline = () => {
				context.beginPath();
				context.roundRect(edge, edge, size, size, 14 * dpr);
			};

			context.save();
			outline();
			context.clip();
			const flying: { tile: (typeof tiles)[number]; k: number }[] = [];
			for (const tile of tiles) {
				const k = (reached - tile.start) / FLIGHT;
				if (k > 0 && k < 1) {
					flying.push({ tile, k });
					continue;
				}
				const x = at(tile.column);
				const y = at(tile.row);
				const landed = k >= 1;
				paint(
					landed ? after : before,
					landed ? b : a,
					tile.column,
					tile.row,
					x,
					y,
					at(tile.column + 1) - x,
					at(tile.row + 1) - y
				);
			}
			context.restore();

			// The highest last, so they pass over the others.
			flying.sort((one, other) => Math.sin(one.k * Math.PI) - Math.sin(other.k * Math.PI));
			const step = size / TILES;
			for (const { tile, k } of flying) {
				const eased = smooth(k);
				const height = Math.sin(eased * Math.PI);
				const face = Math.cos(eased * Math.PI);
				const x = edge + (tile.column + 0.5) * step + tile.x * tile.reach * size * height;
				const y = edge + (tile.row + 0.5) * step + tile.y * tile.reach * size * height;
				const grown = 1 + height * 0.45;
				context.save();
				context.translate(x, y);
				context.rotate(tile.spin * height);
				context.scale(Math.max(0.03, Math.abs(face)) * grown, grown);
				const landing = face < 0;
				paint(
					landing ? after : before,
					landing ? b : a,
					tile.column,
					tile.row,
					-step / 2,
					-step / 2,
					step,
					step
				);
				// Edge on it catches less light.
				context.fillStyle = `rgba(0, 0, 0, ${0.45 * (1 - Math.abs(face))})`;
				context.fillRect(-step / 2, -step / 2, step, step);
				context.restore();
			}

			// The page's own picture gives way once this has been drawn in its place.
			if (!told) {
				told = true;
				live.current.onReady();
			}
			if (reached < 1) return;

			landedAt ||= now;
			const shine = (now - landedAt) / SHINE_MS;
			if (shine >= 1) {
				cancelAnimationFrame(frame);
				live.current.onDone();
				return;
			}
			context.save();
			outline();
			context.clip();
			const x = edge + size * (-0.6 + 2.2 * smooth(shine));
			const band = context.createLinearGradient(x - size * 0.3, edge, x + size * 0.3, edge + size * 0.25);
			band.addColorStop(0, 'rgba(255, 255, 255, 0)');
			band.addColorStop(0.5, 'rgba(255, 255, 255, 0.38)');
			band.addColorStop(1, 'rgba(255, 255, 255, 0)');
			context.fillStyle = band;
			context.fillRect(edge, edge, size, size);
			context.restore();
		};
		frame = requestAnimationFrame(draw);
		return () => cancelAnimationFrame(frame);
	}, [run]);

	const room = `-${ROOM * 100}%`;
	const span = `${(1 + ROOM * 2) * 100}%`;
	return (
		<canvas
			ref={ref}
			aria-hidden
			style={{
				position: 'absolute',
				top: room,
				left: room,
				width: span,
				height: span,
				maxWidth: 'none',
				pointerEvents: 'none'
			}}
		/>
	);
}

/**
 * The full screen player's cover. A plain change of song fades from one to the next; a mix bursts the one into the other
 * (or, for whoever asked their system for less motion, dissolves it slowly).
 */
export default function MixCover({
	src,
	mix
}: Readonly<{ src: string | null; mix: { from: string | null; to: string | null; seconds: number } | null }>) {
	const [run, setRun] = useState<Run | null>(null);
	const [drawn, setDrawn] = useState(false);
	const key = mix?.from && mix.to && mix.from !== mix.to ? `${mix.from} ${mix.to}` : null;

	useEffect(() => {
		if (!key || !mix?.from || !mix.to) return;
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		setDrawn(false);
		setRun({ key, from: mix.from, to: mix.to, seconds: mix.seconds });
	}, [key]);

	// It outlives the mix, to finish; but not a change to yet another song.
	const active = run && (key ? run.key === key : src === run.to) ? run : null;
	const stop = () => {
		setRun(null);
		setDrawn(false);
	};
	useEffect(() => {
		if (run && !active) stop();
	}, [run, active]);

	return (
		<>
			<div style={{ position: 'absolute', inset: 0, opacity: active && drawn ? 0 : 1 }}>
				<FadingCover
					src={active && !drawn ? active.from : src}
					seconds={mix && !active ? Math.min(mix.seconds, LONGEST) : undefined}
				/>
			</div>
			{active && (
				<Burst key={active.key} run={active} ending={!key} onReady={() => setDrawn(true)} onDone={stop} />
			)}
		</>
	);
}
