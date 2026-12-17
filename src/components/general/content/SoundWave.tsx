import { Box, Flex, Spinner } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { useAtomValue } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { useEffect, useRef } from 'react';
import { isBusyAtom, mediaControlsAtom } from '../../../atoms/MediaControlAtom';
import { readLevels } from '../../../util/audioLevels';

const bounce = keyframes`from { transform: scaleY(0.35); } to { transform: scaleY(0.85); }`;

/**
 * For the box around the cover of the playing song. The picture itself is blurred and dimmed: a layer laid over it
 * never matched its rounded edges and left a light rim. The cover is never scaled; the box is dark behind it, so the
 * blur's soft border just reads as dimming.
 */
export const playingCover = {
	overflow: 'hidden',
	isolation: 'isolate',
	'& img': { filter: 'blur(1.5px) brightness(0.55)' },
	backgroundColor: '#000000'
} as const;

/**
 * The same, but easing in and out: for covers that gain and lose it as the song starts, pauses or is pointed at. The
 * transition has to be there before the filter changes, so it is always set and only the values change.
 */
export const coverTreatment = (on: boolean) =>
	({
		overflow: 'hidden',
		isolation: 'isolate',
		'& img': {
			// The image's own fade-in sets a transition inline, so this has to win and carry its opacity along.
			transition: 'opacity 0.35s, filter 0.3s ease !important',
			filter: on ? 'blur(1.5px) brightness(0.55)' : 'blur(0px) brightness(1)'
		},
		// The blur's soft border shows what is behind the cover: dark, so it reads as part of the dimming.
		backgroundColor: on ? '#000000' : undefined
	}) as const;

const fadeIn = keyframes`from { opacity: 0; } to { opacity: 1; }`;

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
		let frame = 0;
		// Written straight to the elements: React has nothing to re-render 60 times a second.
		const draw = () => {
			const levels = readLevels();
			const bars = wave.current?.children ?? [];
			for (let i = 0; i < bars.length; i++) {
				const style = (bars[i] as HTMLElement).style;
				if (!levels) {
					style.animation = style.transform = '';
					continue;
				}
				// Eased towards the level, to move with the music without twitching.
				shown[i]! += (0.25 + 0.65 * (levels[i] ?? 0) - shown[i]!) * 0.25;
				style.animation = 'none';
				style.transform = `scaleY(${shown[i]!.toFixed(3)})`;
			}
			frame = requestAnimationFrame(draw);
		};
		frame = requestAnimationFrame(draw);
		return () => cancelAnimationFrame(frame);
	}, [isPlaying, isBusy]);

	// The bars stand for sound, so until there is some this shows that the song is on its way.
	if (isBusy) return <Spinner aria-label='Loading' w={`${height}px`} h={`${height}px`} animation={`${fadeIn} 0.3s ease`} />;

	return (
		<Flex ref={wave} aria-label='Playing' h={`${height}px`} gap='2px' alignItems='center' animation={`${fadeIn} 0.3s ease`}>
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
