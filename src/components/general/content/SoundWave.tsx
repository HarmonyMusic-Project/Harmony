import { Box, Spinner } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { useAtomValue } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { useEffect, useRef } from 'react';
import { isBusyAtom, mediaControlsAtom } from '../../../atoms/MediaControlAtom';
import { readLevels } from '../../../util/audioLevels';

/**
 * For the box around the cover of the current song: the picture itself is blurred and dimmed (a layer laid over it
 * never matched its rounded edges and left a light rim), and scaled up so the blur's soft border is cut off. It eases in
 * and out. The transition has to be there before the filter changes, so it is always set and only the values change;
 * the image's own fade-in sets one inline, so this has to win and carry its opacity along. Off is `none`, not a blur of
 * nothing: that eases just the same, but any filter at all gives every cover on the page a layer of its own to draw.
 */
export const coverTreatment = (on: boolean) =>
	({
		overflow: 'hidden',
		isolation: 'isolate',
		'& img': {
			transition: 'opacity 0.35s, filter 0.2s ease, transform 0.2s ease !important',
			filter: on ? 'blur(1.5px) brightness(0.55)' : 'none',
			transform: on ? 'scale(1.15)' : 'none'
		}
	}) as const;

const fadeIn = keyframes`from { opacity: 0; } to { opacity: 1; }`;

// One loop and one read of the audio for every wave on screen. Each wave used to run its own, so a list with several
// copies of the playing song (the queue, a shelf, search results) read the audio and wrote styles several times a frame.
type Listener = (levels: number[] | null, now: number) => void;
const listeners = new Set<Listener>();
let loop = 0;
// The least time between two steps (ms): on a fast screen (144 Hz and up) every other frame is plenty for these.
const STEP = 12;
let stepped = 0;
const tick = (now: number) => {
	loop = requestAnimationFrame(tick);
	if (now - stepped < STEP) return;
	stepped = now;
	const levels = readLevels();
	for (const listener of listeners) listener(levels, now);
};
const subscribe = (listener: Listener) => {
	listeners.add(listener);
	if (listeners.size === 1) loop = requestAnimationFrame(tick);
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0) cancelAnimationFrame(loop);
	};
};

// Only playing or not, so volume and buffering changes don't re-render the bars.
const isPlayingAtom = selectAtom(mediaControlsAtom, (controls) => !!controls?.isPlaying);

// How long one swing of each bar takes and where in it the bar starts: slow, and never quite in step.
const BARS = [
	[1.1, -0.6],
	[0.9, -0.2],
	[1.3, -0.9],
	[1, -0.4]
] as const;

const GAP = 2;
/** How tall a bar is with no sound, and how tall the ones swinging on their own get. */
const REST = 0.35;
const SWING = 0.5;

/** Draws the bars, each a pill squashed to its height about its middle. */
function drawBars(canvas: HTMLCanvasElement, heights: number[], width: number, height: number, bar: number) {
	const context = canvas.getContext('2d');
	if (!context) return;
	// The screen's own pixels, so the bars are as sharp as anything else. Setting a size empties the canvas.
	const ratio = window.devicePixelRatio || 1;
	const w = Math.round(width * ratio);
	const h = Math.round(height * ratio);
	if (canvas.width !== w || canvas.height !== h) {
		canvas.width = w;
		canvas.height = h;
	}
	context.setTransform(1, 0, 0, 1, 0, 0);
	context.clearRect(0, 0, w, h);
	context.fillStyle = '#FFFFFFD0';
	const r = bar / 2;
	heights.forEach((scale, i) => {
		context.setTransform(ratio, 0, 0, ratio * scale, i * (bar + GAP) * ratio, h / 2);
		context.beginPath();
		context.arc(r, r - height / 2, r, Math.PI, 0);
		context.arc(r, height / 2 - r, r, 0, Math.PI);
		context.fill();
	});
}

/**
 * Bars marking the song that is playing, moving with its sound and holding still while it is paused. Where the sound
 * can't be read they swing gently on their own.
 *
 * Drawn on a canvas because they never stop moving: as elements, each step had the browser rebuild the layers of the
 * whole page and paint much of it again, which was most of what playing a song cost.
 */
export default function SoundWave({ height = 18 }: Readonly<{ height?: number }>) {
	const isPlaying = useAtomValue(isPlayingAtom);
	const isBusy = useAtomValue(isBusyAtom);
	const bar = height > 14 ? 3 : 2;
	const width = BARS.length * (bar + GAP) - GAP;
	const canvas = useRef<HTMLCanvasElement>(null);
	// Kept over a pause, which the bars hold still through.
	const heights = useRef<number[]>(BARS.map(() => REST));

	useEffect(() => {
		const element = canvas.current;
		if (!element) return;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (reduced) heights.current = BARS.map(() => 0.6);
		const shown = heights.current;
		drawBars(element, shown, width, height, bar);
		if (!isPlaying || reduced) return;

		let last = '';
		return subscribe((levels, now) => {
			BARS.forEach(([duration, delay], i) => {
				if (levels) {
					// Eased towards the level, to move with the music without twitching.
					shown[i]! += (0.25 + 0.65 * (levels[i] ?? 0) - shown[i]!) * 0.25;
				} else {
					shown[i] = REST + (SWING * (1 - Math.cos((Math.PI * (now / 1000 - delay)) / duration))) / 2;
				}
			});
			// A step that changes nothing draws nothing.
			const next = shown.map((value) => value.toFixed(2)).join();
			if (next === last) return;
			last = next;
			drawBars(element, shown, width, height, bar);
		});
	}, [isPlaying, isBusy, width, height, bar]);

	// The bars stand for sound, so until there is some this shows that the song is on its way.
	if (isBusy)
		return <Spinner aria-label='Loading' w={`${height}px`} h={`${height}px`} animation={`${fadeIn} 0.2s ease`} />;

	return (
		<Box
			as='canvas'
			ref={canvas}
			role='img'
			aria-label='Playing'
			w={`${width}px`}
			h={`${height}px`}
			flexShrink={0}
			animation={`${fadeIn} 0.2s ease`}
		/>
	);
}
