'use client';

import { Box, Flex, Text } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtomValue } from 'jotai';
import { memo, useMemo } from 'react';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { isPlayingAtom } from '../../atoms/MediaControlAtom';
import type { LyricAlign, LyricStyle } from '../../atoms/LyricsStyleAtom';
import { type SyncedLyric, lineAfter, lineAt, wordsOf } from '../../util/syncedLyrics';
import { isHostAtom } from '../general/AppFlow';
import LogoIcon from '../icons/LogoIcon';
import SungWords, { useLineClock } from '../layout/SungWords';

const pop = keyframes`from { opacity: 0.22; transform: translateY(0.14em) scale(0.96); } to { opacity: 1; transform: none; }`;

const isBlank = (text: string) => text.replace(/[\s  ᠎ -‍  　﻿]/g, '') === '';

/** Words arriving one by one: each comes up as it is sung and stays. */
const PoppedWords = memo(function PoppedWords({
	line,
	isPlaying,
	fontSize,
	textAlign,
	fallbackEnd
}: Readonly<{ line: SyncedLyric; isPlaying: boolean; fontSize: string; textAlign: LyricAlign; fallbackEnd: number }>) {
	const { from, run } = useLineClock(isPlaying);
	const words = wordsOf(line, fallbackEnd);

	return (
		<Text fontSize={fontSize} fontWeight='800' lineHeight='1.2' whiteSpace='pre-wrap' wordBreak='break-word' textAlign={textAlign}>
			{words.map(([start, , text], i) => (
				<Text
					as='span'
					key={`${run}-${i}`}
					opacity={0.22}
					sx={{
						// Before a word's time it waits faint; negative delays put the ones already sung straight at the end.
						animation: `${pop} 0.28s cubic-bezier(0.2, 0.8, 0.2, 1) ${start - from}s forwards`,
						animationPlayState: isPlaying ? 'running' : 'paused'
					}}
				>
					{text}
				</Text>
			))}
		</Text>
	);
});

/** How many lines show before and after the one being sung, and how big they are next to it. */
const SHAPES: Record<Exclude<LyricStyle, 'list'>, { before: number; after: number; side: number; sideOpacity: number }> = {
	karaoke: { before: 0, after: 1, side: 0.72, sideOpacity: 0.4 },
	focus: { before: 1, after: 1, side: 0.78, sideOpacity: 0.32 },
	words: { before: 0, after: 1, side: 0.6, sideOpacity: 0.3 }
};

const BASE_FONT = { karaoke: 40, focus: 30, words: 52 } as const;

/**
 * The styles that show only a few lines at a time, in a stage of their own: the line being sung big and filling (or its
 * words coming up), the others around it smaller and fainter. Lines glide up as the song goes on.
 */
export default memo(function StageLyrics({
	lyrics,
	mode,
	scale,
	align,
	duration,
	onSeek
}: Readonly<{
	lyrics: SyncedLyric[];
	mode: Exclude<LyricStyle, 'list'>;
	/** The size chosen, and for the full screen a bigger one still. */
	scale: number;
	align: LyricAlign;
	duration: number;
	onSeek: (seconds: number) => void;
}>) {
	const seconds = useAtomValue(currentSecondsAtom);
	const isPlaying = useAtomValue(isPlayingAtom);
	const isHost = useAtomValue(isHostAtom);
	const shape = SHAPES[mode];

	const sung = lineAt(lyrics, seconds);
	// Between lines (and before the first) the one that comes next waits in the middle, not yet lit.
	const upcoming = sung >= 0 ? sung : lineAfter(lyrics, seconds);
	const shown = upcoming >= 0 ? upcoming : lyrics.length - 1;
	const lit = sung >= 0;

	const indices = useMemo(() => {
		const list: number[] = [];
		for (let i = shown - shape.before; i <= shown + shape.after; i++) if (i >= 0 && i < lyrics.length) list.push(i);
		return list;
	}, [shown, shape.before, shape.after, lyrics.length]);

	const base = Math.round(BASE_FONT[mode] * scale);
	const center = align === 'center';

	return (
		<Flex
			w='100%'
			h='100%'
			direction='column'
			justify='center'
			align={center ? 'center' : 'flex-start'}
			overflow='hidden'
			px={{ base: '10px', md: '16px' }}
			userSelect='text'
			style={{
				mask: 'linear-gradient(to bottom, transparent 0%, #000000 8%, #000000 92%, transparent 100%)',
				maskMode: 'alpha'
			}}
		>
			<Flex direction='column' gap={`${Math.round(18 * scale)}px`} w='100%' align={center ? 'center' : 'flex-start'}>
				<AnimatePresence mode='popLayout' initial={false}>
					{indices.map((i) => {
						const line = lyrics[i]!;
						const current = i === shown;
						const here = current && lit;
						const blank = isBlank(line.text);
						return (
							<motion.div
								key={i}
								layout='position'
								initial={{ opacity: 0, y: 28, scale: shape.side }}
								animate={{
									opacity: current ? (lit ? 1 : 0.55) : shape.sideOpacity,
									y: 0,
									// Every line is laid out at the same size and only drawn smaller, so none re-wraps as it moves up.
									scale: current ? 1 : shape.side
								}}
								// Gone in place and quickly: moving up as it fades put it across the line coming up to take its place.
								exit={{ opacity: 0, transition: { duration: 0.12, ease: 'easeOut' } }}
								// The lines start moving once the one leaving has mostly gone.
								transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1], delay: 0.1 }}
								style={{
									fontSize: base,
									// Framer scales from its own origin, not a transform-origin style: left for left-aligned lines, or they'd shrink toward the middle.
									originX: center ? 0.5 : 0,
									originY: 0.5,
									width: center ? 'auto' : '100%',
									maxWidth: '100%',
									cursor: isHost ? 'pointer' : 'default'
								}}
								onClick={() => onSeek(line.timestamp)}
							>
								{blank ? (
									<Flex justify={center ? 'center' : 'flex-start'} py='8px'>
										<LogoIcon width='auto' height={`${Math.round(30 * scale)}px`} color='#FFFFFF' />
									</Flex>
								) : here && mode === 'words' ? (
									<PoppedWords
										line={line}
										isPlaying={isPlaying}
										fontSize={`${base}px`}
										textAlign={align}
										fallbackEnd={duration || line.timestamp + 4}
									/>
								) : here ? (
									<SungWords
										words={wordsOf(line, duration || line.timestamp + 4)}
										isPlaying={isPlaying}
										fontSize={`${base}px`}
										textAlign={align}
									/>
								) : (
									<Text
										fontSize={`${base}px`}
										fontWeight={mode === 'words' ? '800' : 'bold'}
										lineHeight={mode === 'words' ? '1.2' : undefined}
										whiteSpace='pre-wrap'
										wordBreak='break-word'
										textAlign={align}
									>
										{line.text}
									</Text>
								)}
							</motion.div>
						);
					})}
				</AnimatePresence>
			</Flex>
			<Box h='0' />
		</Flex>
	);
});
