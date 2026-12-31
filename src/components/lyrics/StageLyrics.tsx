'use client';

import { Box, Flex, Text } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { atom, useAtomValue } from 'jotai';
import { type RefObject, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLyricsClock } from '../../hooks/useShownSong';
import { isPlayingAtom } from '../../atoms/MediaControlAtom';
import type { LyricAlign, LyricStyle } from '../../atoms/LyricsStyleAtom';
import { type SyncedLyric, lineAfter, lineAt, wordsOf } from '../../util/syncedLyrics';
import { canControlAtom } from '../general/AppFlow';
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

/** How many lines show before and after the one being sung, how big the others are next to it, and how faint. */
const SHAPES: Record<Exclude<LyricStyle, 'list'>, { before: number; after: number; side: number; sideOpacity: number }> = {
	karaoke: { before: 0, after: 1, side: 0.72, sideOpacity: 0.4 },
	focus: { before: 1, after: 1, side: 0.78, sideOpacity: 0.32 },
	words: { before: 0, after: 1, side: 0.6, sideOpacity: 0.3 }
};

const BASE_FONT = { karaoke: 40, focus: 30, words: 52 } as const;

/** How far down the box the line being sung sits: with fewer lines below it than the box has room for, the middle looks low. */
const ANCHOR = { karaoke: 0.36, focus: 0.42, words: 0.36 } as const;

/** One line of the stage. Only the line being sung changes with the time, so the others don't draw again each second. */
const StageLine = memo(function StageLine({
	line,
	index,
	mode,
	base,
	scale,
	align,
	current,
	near,
	browsing,
	lit,
	isPlaying,
	canControl,
	duration,
	setRef,
	onSeek
}: Readonly<{
	line: SyncedLyric;
	index: number;
	mode: Exclude<LyricStyle, 'list'>;
	base: number;
	scale: number;
	align: LyricAlign;
	current: boolean;
	/** One of the few lines this style shows. The others are hidden, unless the box is being scrolled by hand. */
	near: boolean;
	browsing: boolean;
	lit: boolean;
	isPlaying: boolean;
	canControl: boolean;
	duration: number;
	setRef: (index: number, element: HTMLDivElement | null) => void;
	onSeek: (seconds: number) => void;
}>) {
	const shape = SHAPES[mode];
	const here = current && lit;
	const ref = useCallback((element: HTMLDivElement | null) => setRef(index, element), [index, setRef]);

	return (
		<Box
			ref={ref}
			data-lyric-line
			data-now={current || undefined}
			flexShrink={0}
			w='100%'
			cursor={canControl ? 'pointer' : 'default'}
			onClick={() => onSeek(line.timestamp)}
			// Every line is laid out at the same size and only drawn smaller, so none re-wraps as it becomes the one being sung.
			opacity={current ? (lit ? 1 : 0.55) : near ? shape.sideOpacity : browsing ? shape.sideOpacity * 0.7 : 0}
			pointerEvents={near || browsing ? undefined : 'none'}
			transform={`scale(${current ? 1 : shape.side})`}
			transformOrigin={align === 'center' ? 'center' : 'left center'}
			transition='opacity 0.35s ease, transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1)'
		>
			{isBlank(line.text) ? (
				<Flex justify={align === 'center' ? 'center' : 'flex-start'} py='8px'>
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
				<SungWords words={wordsOf(line, duration || line.timestamp + 4)} isPlaying={isPlaying} fontSize={`${base}px`} textAlign={align} />
			) : (
				<Text
					fontSize={`${base}px`}
					fontWeight='800'
					lineHeight={mode === 'words' ? '1.2' : undefined}
					whiteSpace='pre-wrap'
					wordBreak='break-word'
					textAlign={align}
				>
					{line.text}
				</Text>
			)}
		</Box>
	);
});

/**
 * The styles that give the line being sung a big stage of its own: it is big and filling (or its words coming up), the
 * others around it smaller and fainter. Like the list, every line is there to scroll through, the box follows the line being
 * sung, and the lines fade out at its top and bottom edges.
 */
export default memo(function StageLyrics({
	lyrics,
	mode,
	scale,
	align,
	duration,
	alignTo,
	onSeek
}: Readonly<{
	lyrics: SyncedLyric[];
	mode: Exclude<LyricStyle, 'list'>;
	/** The size chosen, and for the full screen a bigger one still. */
	scale: number;
	align: LyricAlign;
	duration: number;
	/** Something beside the box (the full screen player's cover) that the line being sung is lined up with, middle to middle. */
	alignTo?: RefObject<HTMLElement | null>;
	onSeek: (seconds: number) => void;
}>) {
	const clock = useLyricsClock();
	// Only which line, not the time: the lines are drawn again when it changes, not on every tick.
	const lineAtom = useMemo(() => atom((get) => lineAt(lyrics, get(clock))), [lyrics, clock]);
	const nextAtom = useMemo(() => atom((get) => lineAfter(lyrics, get(clock))), [lyrics, clock]);
	const sung = useAtomValue(lineAtom);
	const next = useAtomValue(nextAtom);
	const isPlaying = useAtomValue(isPlayingAtom);
	const canControl = useAtomValue(canControlAtom);

	// Between lines (and before the first) the one that comes next waits in the middle, not yet lit.
	const upcoming = sung >= 0 ? sung : next;
	const shown = upcoming >= 0 ? upcoming : lyrics.length - 1;
	const lit = sung >= 0;

	const base = Math.round(BASE_FONT[mode] * scale);
	const shape = SHAPES[mode];

	// Scrolled by hand: the lines that are normally hidden show, so there is something to look through.
	const [browsing, setBrowsing] = useState(false);
	const browsingTimer = useRef<ReturnType<typeof setTimeout>>();
	const browse = useCallback(() => {
		setBrowsing(true);
		clearTimeout(browsingTimer.current);
		browsingTimer.current = setTimeout(() => setBrowsing(false), 2500);
	}, []);
	useEffect(() => () => clearTimeout(browsingTimer.current), []);
	// The next line coming up ends it: the box goes back to the few lines.
	useEffect(() => {
		clearTimeout(browsingTimer.current);
		setBrowsing(false);
	}, [shown]);

	const boxRef = useRef<HTMLDivElement>(null);
	const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
	const setLineRef = useCallback((index: number, element: HTMLDivElement | null) => {
		lineRefs.current[index] = element;
	}, []);
	const shownRef = useRef(shown);
	shownRef.current = shown;
	const placed = useRef(false);
	const glide = useRef(0);

	const anchor = ANCHOR[mode];
	// The resize watcher below is made once, so it reads the current one from here.
	const anchorRef = useRef(anchor);
	anchorRef.current = anchor;
	const alignToRef = useRef(alignTo);
	alignToRef.current = alignTo;
	// With something to line up with, there is room for any place in the box above and below.
	const [lined, setLined] = useState(false);

	/** How far down the box the line goes: the middle of what it is lined up with, if that is beside the box, else its usual place. */
	const anchorY = (box: HTMLDivElement) => {
		const other = alignToRef.current?.current;
		if (other) {
			const a = other.getBoundingClientRect();
			const b = box.getBoundingClientRect();
			const y = a.top + a.height / 2 - b.top;
			if (y > b.height * 0.15 && y < b.height * 0.85) return y;
		}
		return box.clientHeight * anchorRef.current;
	};

	// Where to scroll so the line sits at its place in the box. Measured from the box, so the size a line is drawn at doesn't matter.
	const scrollTopFor = (box: HTMLDivElement, line: HTMLDivElement) =>
		Math.max(0, line.offsetTop + line.offsetHeight / 2 - anchorY(box));

	const glideTo = (box: HTMLDivElement, target: number) => {
		cancelAnimationFrame(glide.current);
		const from = box.scrollTop;
		let start: number | null = null;
		const step = (time: number) => {
			start ??= time;
			const progress = Math.min((time - start) / 500, 1);
			box.scrollTop = from + (target - from) * (1 - (1 - progress) ** 4);
			if (progress < 1) glide.current = requestAnimationFrame(step);
		};
		glide.current = requestAnimationFrame(step);
	};

	// New lyrics, or a different size or style: lines have other heights, so the box is put straight at its line.
	useLayoutEffect(() => {
		placed.current = false;
	}, [lyrics, mode, scale, align]);

	useEffect(() => {
		const box = boxRef.current;
		const line = lineRefs.current[shown];
		// A hidden tab has no size to measure.
		if (!box || !line || box.clientHeight === 0) return;
		if (placed.current) {
			glideTo(box, scrollTopFor(box, line));
		} else {
			box.scrollTop = scrollTopFor(box, line);
			placed.current = true;
		}
	}, [shown, lyrics, mode, scale, align]);

	// A resized window moves the middle.
	useEffect(() => {
		const box = boxRef.current;
		if (!box) return;
		const observer = new ResizeObserver(() => {
			const line = lineRefs.current[shownRef.current];
			if (!line || box.clientHeight === 0) return;
			cancelAnimationFrame(glide.current);
			box.scrollTop = scrollTopFor(box, line);
			placed.current = true;
		});
		observer.observe(box);
		// What it is lined up with can change size without the box doing so; and it may still be moving in when this is made.
		const other = alignToRef.current?.current;
		if (other) observer.observe(other);
		setLined(!!other);
		const settled = other
			? setTimeout(() => {
					const line = lineRefs.current[shownRef.current];
					if (!line || box.clientHeight === 0) return;
					cancelAnimationFrame(glide.current);
					box.scrollTop = scrollTopFor(box, line);
				}, 450)
			: undefined;
		return () => {
			clearTimeout(settled);
			observer.disconnect();
			cancelAnimationFrame(glide.current);
		};
	}, []);

	return (
		<Flex
			ref={boxRef}
			w='100%'
			h='100%'
			direction='column'
			position='relative'
			gap={`${Math.round(8 * scale)}px`}
			overflowY='auto'
			overflowX='hidden'
			// Pulling down past the top of this list scrolls nothing else, so it can't refresh the page mid-song.
			overscrollBehavior='contain'
			px={{ base: '10px', md: '16px' }}
			userSelect='text'
			onWheel={browse}
			onTouchMove={browse}
			style={{
				mask: 'linear-gradient(to top, transparent 0%, #000000 5%, #000000 95%, transparent 100%)',
				maskMode: 'alpha'
			}}
		>
			{/* Room above and below, so the first and last lines can reach their place too. */}
			<Box flexShrink={0} h={lined ? '100%' : `${anchor * 100}%`} />
			{lyrics.map((line, i) => (
				<StageLine
					key={i}
					line={line}
					index={i}
					mode={mode}
					base={base}
					scale={scale}
					align={align}
					current={i === shown}
					near={i >= shown - shape.before && i <= shown + shape.after}
					browsing={browsing}
					lit={i === shown && lit}
					isPlaying={i === shown && isPlaying}
					canControl={canControl}
					duration={duration}
					setRef={setLineRef}
					onSeek={onSeek}
				/>
			))}
			<Box flexShrink={0} h={lined ? '100%' : `${(1 - anchor) * 100}%`} />
		</Flex>
	);
});
