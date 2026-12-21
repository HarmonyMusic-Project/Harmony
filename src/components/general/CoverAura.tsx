'use client';

import { Box } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { useAtomValue } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { isPlayingAtom } from '../../atoms/MediaControlAtom';
import type { Palette } from './Backdrop';
import { subscribeLevels } from './content/SoundWave';

// How many colours are taken round the cover's edge, clockwise from the top.
const SEGMENTS = 16;
// The cover is read this small: only its edge's colours matter, and a few hundred pixels give them.
const SIDE = 32;
const BORDER = 4;

/** Each cover's edge colours once worked out, so going back to a song doesn't read its cover again. */
const found = new Map<string, string[] | null>();

/** The colour pushed towards a vivid one of middle lightness, so it glows on the dark background whatever the cover. */
function vivid(r: number, g: number, b: number) {
	const max = Math.max(r, g, b) / 255;
	const min = Math.min(r, g, b) / 255;
	const light = (max + min) / 2;
	const delta = max - min;
	let hue = 0;
	if (delta > 0) {
		if (max === r / 255) hue = ((g - b) / 255 / delta) % 6;
		else if (max === g / 255) hue = (b - r) / 255 / delta + 2;
		else hue = (r - g) / 255 / delta + 4;
	}
	const sat = delta === 0 ? 0 : delta / (1 - Math.abs(2 * light - 1));
	// A grey edge stays a soft grey rather than turning into an invented colour.
	const boosted = sat < 0.12 ? sat : Math.min(1, sat * 1.35 + 0.15);
	const lifted = Math.min(0.68, Math.max(0.5, light));
	return `hsl(${Math.round((((hue * 60) % 360) + 360) % 360)} ${Math.round(boosted * 100)}% ${Math.round(lifted * 100)}%)`;
}

/** The average colour of each stretch of the picture's edge, going round clockwise from the top. */
function edgeColours(image: HTMLImageElement): string[] {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = SIDE;
	const context = canvas.getContext('2d', { willReadFrequently: true });
	if (!context) throw new Error('No canvas');
	context.drawImage(image, 0, 0, SIDE, SIDE);
	// Throws for a picture whose host doesn't allow reading it; the caller then tries through the API.
	const { data } = context.getImageData(0, 0, SIDE, SIDE);
	const sums = Array.from({ length: SEGMENTS }, () => [0, 0, 0, 0]);
	const middle = (SIDE - 1) / 2;
	for (let y = 0; y < SIDE; y++) {
		for (let x = 0; x < SIDE; x++) {
			if (x >= BORDER && x < SIDE - BORDER && y >= BORDER && y < SIDE - BORDER) continue;
			// Measured like a CSS conic gradient: from the top, clockwise.
			const angle = (Math.atan2(x - middle, middle - y) * 180) / Math.PI;
			const segment = Math.round(((angle + 360) % 360) / (360 / SEGMENTS)) % SEGMENTS;
			const at = (y * SIDE + x) * 4;
			const sum = sums[segment]!;
			sum[0]! += data[at]!;
			sum[1]! += data[at + 1]!;
			sum[2]! += data[at + 2]!;
			sum[3]! += 1;
		}
	}
	return sums.map(([r, g, b, n]) => vivid(r! / n!, g! / n!, b! / n!));
}

/** The cover's edge colours, or null until they are read (or when they can't be). */
function useEdgeColours(src: string | null, fallback: string | null) {
	const [colours, setColours] = useState<string[] | null>(() => (src ? (found.get(src) ?? null) : null));

	useEffect(() => {
		if (!src || found.has(src)) {
			setColours(src ? (found.get(src) ?? null) : null);
			return;
		}
		setColours(null);
		let cancelled = false;
		const image = new Image();
		image.crossOrigin = 'anonymous';
		let viaFallback = false;
		const retry = () => {
			if (!viaFallback && fallback && fallback !== src) {
				viaFallback = true;
				image.src = fallback;
				return true;
			}
			return false;
		};
		image.onload = () => {
			if (cancelled) return;
			try {
				const read = edgeColours(image);
				found.set(src, read);
				setColours(read);
			} catch {
				if (!retry()) found.set(src, null);
			}
		};
		image.onerror = () => {
			if (!cancelled && !retry()) found.set(src, null);
		};
		image.src = src;
		return () => {
			cancelled = true;
			image.onload = image.onerror = null;
		};
	}, [src, fallback]);

	return colours;
}

const breathe = keyframes`0%, 100% { transform: scale(1); opacity: 0.6; } 50% { transform: scale(1.04); opacity: 0.8; }`;

/**
 * A glow and a thin ring around the cover, each side in the colour of the cover's edge beside it (the background's
 * colours until those are read). While the song plays they swell with its bass and brighten with how loud it is; where
 * the sound can't be read (some browsers, older desktop app versions) they breathe on their own. Written straight to
 * the elements, so the music moving them re-renders nothing.
 */
export default function CoverAura({
	src,
	fallback,
	palette,
	radius
}: Readonly<{
	/** The cover's address, for reading its colours. */
	src: string | null;
	/** Another address for the same picture, tried when the first doesn't let its pixels be read. */
	fallback: string | null;
	palette: Palette;
	/** The cover's corner radius in pixels, so the ring follows it. */
	radius: number;
}>) {
	const playing = useAtomValue(isPlayingAtom);
	const glow = useRef<HTMLDivElement>(null);
	const ring = useRef<HTMLDivElement>(null);
	const edges = useEdgeColours(src, fallback);
	const stops = edges ?? [palette.a, palette.b, palette.c];
	const colours = `conic-gradient(${[...stops, stops[0]].map((colour, i) => `${colour} ${((i * 360) / stops.length).toFixed(1)}deg`).join(', ')})`;

	useEffect(() => {
		if (!playing || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		let energy = 0;
		let kick = 0;
		let written = false;
		const reset = () => {
			for (const element of [glow.current, ring.current]) {
				if (element) element.style.animation = element.style.transform = element.style.opacity = '';
			}
			written = false;
		};
		const stop = subscribeLevels((levels) => {
			const g = glow.current;
			const r = ring.current;
			if (!g || !r) return;
			if (!levels) {
				if (written) reset();
				return;
			}
			const bass = levels[0] ?? 0;
			const loud = levels.reduce((sum, level) => sum + level, 0) / levels.length;
			// The bass hits at once and lets go slowly, so the glow pulses with the beat without flickering.
			kick += (bass - kick) * (bass > kick ? 0.45 : 0.08);
			energy += (loud - energy) * 0.1;
			g.style.animation = 'none';
			g.style.transform = `scale(${(1 + 0.1 * kick).toFixed(3)})`;
			g.style.opacity = Math.min(1, 0.45 + 0.55 * energy).toFixed(3);
			r.style.opacity = Math.min(1, 0.55 + 0.45 * kick).toFixed(3);
			written = true;
		});
		return () => {
			stop();
			reset();
		};
	}, [playing]);

	return (
		<Box position='absolute' inset={0} pointerEvents='none' aria-hidden>
			<Box
				ref={glow}
				position='absolute'
				// Wide enough that the round glow still reaches past the cover's corners.
				inset='-22%'
				borderRadius='50%'
				bg={colours}
				filter='blur(48px)'
				transition='background 0.6s ease'
				animation={`${breathe} 4.5s ease-in-out infinite`}
				style={{ animationPlayState: playing ? 'running' : 'paused' }}
				sx={{ '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0.7 } }}
			/>
			<Box
				ref={ring}
				position='absolute'
				inset='-3px'
				borderRadius={`${radius + 3}px`}
				bg={colours}
				opacity={0.7}
				filter='blur(0.5px)'
			/>
		</Box>
	);
}
