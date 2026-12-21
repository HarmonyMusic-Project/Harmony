import { Box, Flex, Spinner } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { useAtomValue } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { useEffect, useRef } from 'react';
import { isBusyAtom, mediaControlsAtom } from '../../../atoms/MediaControlAtom';
import { readLevels } from '../../../util/audioLevels';

const bounce = keyframes`from { transform: scaleY(0.35); } to { transform: scaleY(0.85); }`;

/**
 * For the box around the cover of the current song: the picture itself is blurred and dimmed (a layer laid over it
 * never matched its rounded edges and left a light rim), and scaled up so the blur's soft border is cut off. It eases in
 * and out. The transition has to be there before the filter changes, so it is always set and only the values change;
 * the image's own fade-in sets one inline, so this has to win and carry its opacity along.
 */
export const coverTreatment = (on: boolean) =>
	({
		overflow: 'hidden',
		isolation: 'isolate',
		'& img': {
			transition: 'opacity 0.35s, filter 0.2s ease, transform 0.2s ease !important',
			filter: on ? 'blur(1.5px) brightness(0.55)' : 'blur(0px) brightness(1)',
			transform: on ? 'scale(1.15)' : 'scale(1)'
		}
	}) as const;

const fadeIn = keyframes`from { opacity: 0; } to { opacity: 1; }`;

// One loop and one read of the audio for every wave on screen. Each wave used to run its own, so a list with several
// copies of the playing song (the queue, a shelf, search results) read the audio and wrote styles several times a frame.
type Listener = (levels: number[] | null) => void;
const listeners = new Set<Listener>();
let loop = 0;
const tick = () => {
	const levels = readLevels();
	for (const listener of listeners) listener(levels);
	loop = requestAnimationFrame(tick);
};
/** Calls the listener every frame with the song's levels (or null when they can't be read). Returns the way to stop. */
export const subscribeLevels = (listener: Listener) => {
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

/**
 * Bars marking the song that is playing, moving with its sound and holding still while it is paused. Where the sound
 * can't be read they swing gently on their own.
 */
export default function SoundWave({ height = 18 }: Readonly<{ height?: number }>) {
	const isPlaying = useAtomValue(isPlayingAtom);
	const isBusy = useAtomValue(isBusyAtom);
	const bar = height > 14 ? 3 : 2;
	const wave = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!isPlaying || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

		const shown = BARS.map(() => 0.35);
		// What each bar was last given, so a frame that changes nothing writes nothing.
		const written = BARS.map(() => '');
		// Written straight to the elements: React has nothing to re-render 60 times a second.
		const draw: Listener = (levels) => {
			const bars = wave.current?.children ?? [];
			for (let i = 0; i < bars.length; i++) {
				const style = (bars[i] as HTMLElement).style;
				if (!levels) {
					if (written[i] !== '') {
						style.animation = style.transform = '';
						written[i] = '';
					}
					continue;
				}
				// Eased towards the level, to move with the music without twitching.
				shown[i]! += (0.25 + 0.65 * (levels[i] ?? 0) - shown[i]!) * 0.25;
				const transform = `scaleY(${shown[i]!.toFixed(3)})`;
				if (written[i] === transform) continue;
				style.animation = 'none';
				style.transform = transform;
				written[i] = transform;
			}
		};
		return subscribeLevels(draw);
	}, [isPlaying, isBusy]);

	// The bars stand for sound, so until there is some this shows that the song is on its way.
	if (isBusy)
		return <Spinner aria-label='Loading' w={`${height}px`} h={`${height}px`} animation={`${fadeIn} 0.2s ease`} />;

	return (
		<Flex
			ref={wave}
			aria-label='Playing'
			h={`${height}px`}
			gap='2px'
			alignItems='center'
			animation={`${fadeIn} 0.2s ease`}
		>
			{BARS.map(([duration, delay]) => (
				<Box
					key={duration}
					w={`${bar}px`}
					h='100%'
					borderRadius='full'
					bg='#FFFFFFD0'
					// Only the transform moves, which costs next to nothing to animate.
					animation={`${bounce} ${duration}s ease-in-out ${delay}s infinite alternate`}
					style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
					sx={{ '@media (prefers-reduced-motion: reduce)': { animation: 'none', transform: 'scaleY(0.6)' } }}
				/>
			))}
		</Flex>
	);
}
