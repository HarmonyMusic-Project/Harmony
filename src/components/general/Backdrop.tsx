'use client';

import { motion } from 'framer-motion';
import { memo, useEffect, useId, useRef, useState } from 'react';

export type Palette = { a: string; b: string; c: string };

type Blob = { cx: number; cy: number; rx: number; ry: number; rotate?: number; color: keyof Palette; filter: number };

// The five blurred shapes of the background and the filter region of each.
const FILTERS = [
	{ x: 33.0073, y: 0.71759, width: 4431.04, height: 3976.3, blur: 679.646 },
	{ x: 334.98, y: 1483.9, width: 3533.41, height: 3317.03, blur: 679.646 },
	{ x: 0.379883, y: 1738.44, width: 4495.52, height: 4182.63, blur: 679.646 },
	{ x: 2189.17, y: 2172.37, width: 2661.95, height: 3103.72, blur: 453.097 },
	{ x: 1717.95, y: 2530.32, width: 2661.95, height: 2421.81, blur: 453.097 }
];

const BLOBS: Blob[] = [
	{ cx: 2248.53, cy: 1988.87, rx: 856.255, ry: 628.819, rotate: 0.675332, color: 'a', filter: 0 },
	{ cx: 2101.68, cy: 3142.41, rx: 407.424, ry: 299.205, rotate: 0.675332, color: 'b', filter: 1 },
	{ cx: 2248.14, cy: 3829.76, rx: 945.841, ry: 655.858, rotate: 28.4873, color: 'b', filter: 2 },
	{ cx: 3520.14, cy: 3724.23, rx: 424.779, ry: 645.664, color: 'c', filter: 3 },
	{ cx: 3048.92, cy: 3741.22, rx: 424.779, ry: 304.708, color: 'a', filter: 4 }
];

/** The blurred shapes in fixed colours. Static, so the browser rasterises the heavy blur once and caches it. */
const Blobs = memo(function Blobs({ palette }: Readonly<{ palette: Palette }>) {
	// Each layer gets its own filter ids: two layers coexist while one fades into the other.
	const uid = useId().replace(/:/g, '');

	return (
		<svg
			preserveAspectRatio='xMidYMid slice'
			width='100%'
			height='100%'
			viewBox='0 0 4852 5922'
			fill='none'
			xmlns='http://www.w3.org/2000/svg'
			style={{ objectFit: 'cover' }}
		>
			{BLOBS.map((blob, i) => (
				<g key={i} filter={`url(#${uid}-${blob.filter})`}>
					<ellipse
						cx={blob.cx}
						cy={blob.cy}
						rx={blob.rx}
						ry={blob.ry}
						transform={blob.rotate ? `rotate(${blob.rotate} ${blob.cx} ${blob.cy})` : undefined}
						fill={palette[blob.color]}
					/>
				</g>
			))}
			<defs>
				{FILTERS.map((f, i) => (
					<filter
						key={i}
						id={`${uid}-${i}`}
						x={f.x}
						y={f.y}
						width={f.width}
						height={f.height}
						filterUnits='userSpaceOnUse'
						colorInterpolationFilters='sRGB'
					>
						<feFlood floodOpacity='0' result='BackgroundImageFix' />
						<feBlend mode='normal' in='SourceGraphic' in2='BackgroundImageFix' result='shape' />
						<feGaussianBlur stdDeviation={f.blur} result='effect1_foregroundBlur_3_44' />
					</filter>
				))}
			</defs>
		</svg>
	);
});

const FADE_SECONDS = 1.5;

/**
 * One palette layer. A new layer is first painted fully transparent and given two frames to rasterise its
 * blur; only then does the crossfade start (`onReady`). Starting straight away made the first frames stall on
 * that work, so the opacity jumped. The shapes are blurred into transparency, so the old layer must fade out
 * *with* the new one fading in: removing it while still visible underneath would be a visible jump.
 */
function Layer({
	palette,
	instant,
	leaving,
	onReady,
	onGone
}: Readonly<{ palette: Palette; instant: boolean; leaving: boolean; onReady: () => void; onGone: () => void }>) {
	const [ready, setReady] = useState(instant);

	useEffect(() => {
		if (instant) return;
		let second = 0;
		const first = requestAnimationFrame(() => {
			second = requestAnimationFrame(() => {
				setReady(true);
				onReady();
			});
		});
		return () => {
			cancelAnimationFrame(first);
			cancelAnimationFrame(second);
		};
		// biome-ignore lint/correctness/useExhaustiveDependencies: runs once per layer
	}, [instant]);

	const visible = ready && !leaving;

	return (
		<motion.div
			initial={{ opacity: instant ? 1 : 0 }}
			animate={{ opacity: visible ? 1 : 0 }}
			transition={{ duration: FADE_SECONDS, ease: 'easeInOut' }}
			onAnimationComplete={() => leaving && onGone()}
			style={{ position: 'absolute', inset: 0 }}
		>
			{/* Drawn at a quarter of the size and scaled up: the shapes are all blur, so it looks the same and
			    costs a sixteenth as much to rasterise. `willChange` keeps the browser from redrawing it at full size. */}
			<div
				style={{
					width: '25%',
					height: '25%',
					transform: 'scale(4)',
					transformOrigin: '0 0',
					willChange: 'transform'
				}}
			>
				<Blobs palette={palette} />
			</div>
		</motion.div>
	);
}

/**
 * The app's animated colour background. A new palette doesn't animate the blurred shapes' colours (which
 * re-rasterises the blur on every frame); it crossfades to a fresh static layer, which is just an opacity
 * animation and runs on the GPU.
 */
export default function Backdrop({ palette }: Readonly<{ palette: Palette }>) {
	const [layers, setLayers] = useState(() => [{ key: 0, palette }]);
	// The newest layer that has finished its first paint; everything older fades out.
	const [readyKey, setReadyKey] = useState(0);
	const counter = useRef(0);

	useEffect(() => {
		setLayers((prev) => {
			const top = prev.at(-1);
			if (top && top.palette.a === palette.a && top.palette.b === palette.b && top.palette.c === palette.c) return prev;
			counter.current += 1;
			return [...prev, { key: counter.current, palette }];
		});
	}, [palette]);

	return (
		<>
			{layers.map((layer) => (
				<Layer
					key={layer.key}
					palette={layer.palette}
					instant={layer.key === 0}
					leaving={layer.key < readyKey}
					onReady={() => setReadyKey((k) => Math.max(k, layer.key))}
					onGone={() => setLayers((prev) => prev.filter((l) => l.key !== layer.key))}
				/>
			))}
		</>
	);
}
