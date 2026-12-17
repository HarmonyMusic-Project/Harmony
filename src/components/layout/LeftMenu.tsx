import {
	Box,
	Center,
	CloseButton,
	Fade,
	Flex,
	SlideFade,
	Spacer,
	Spinner,
	Tab,
	TabIndicator,
	TabList,
	TabPanel,
	TabPanels,
	Tabs,
	Text
} from '@chakra-ui/react';
import { AnimatePresence, type MotionValue, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { memo, startTransition, useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { MdContentCopy } from 'react-icons/md';
import { useFollowPlaying } from '../../hooks/useFollowPlaying';
import { useScrollFade } from '../../hooks/useScrollFade';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { sidebarTabAtom } from '../../atoms/SidebarTabAtom';
import { defaultMediaControls, isPlayingAtom, isSidePanelClosedAtom, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { upNextAtom } from '../../atoms/UpNextAtom';
import type { SearchResult } from '../../types/SearchResult';
import { type Word, api } from '../../util/api';
import { withMusicGaps } from '../../util/lyricGaps';
import SungWords from './SungWords';
import { isHostAtom } from '../general/AppFlow';
import ContentItem from '../general/content/ContentItem';
import LogoIcon from '../icons/LogoIcon';
import ContentList from './ContentList';

const Playlist = memo(function Playlist() {
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	const [currentMedia] = useAtom(currentMediaAtom);
	// A long queue takes a while to draw: the click and the player are shown first, the rows right after.
	const queue = Object.values(useDeferredValue(currentPlaylist));
	const [isWhole, setIsWhole] = useState(false);
	useEffect(() => startTransition(() => setIsWhole(true)), []);
	// Until then, as far as a screenful past the playing song.
	const songs = isWhole ? queue : queue.slice(0, queue.findIndex((media) => media.id === currentMedia?.id) + 12);
	// Only once it is in the list: a song can start a moment before its row exists.
	const playingId = songs.some((media) => media.id === currentMedia?.id) ? currentMedia?.id : undefined;
	const playingRow = useFollowPlaying(playingId);

	// Scrolling and the fade at the edges belong to the panel around this list.
	return (
		<Flex w='100%' direction='column' gap='20px'>
			{songs.map((media, i) => (
				<Box key={media.id + i} ref={media.id === playingId ? playingRow : undefined}>
					{/* One after another, but only so far: row 100 shouldn't turn up two seconds late. */}
					<SlideFade in delay={Math.min(i, 12) * 0.02}>
						<ContentItem item={media} />
					</SlideFade>
				</Box>
			))}
		</Flex>
	);
});

const UpNext = memo(function UpNext() {
	const [upNext] = useAtom(upNextAtom);

	if (upNext.length === 0) return null;

	return (
		<Flex w='100%' direction='column' gap='10px' mt='20px'>
			<Text fontWeight='bold' fontSize='sm' color='whiteAlpha.600' px='10px'>
				UP NEXT
			</Text>
			<Flex w='100%' direction='column' gap='20px'>
				{upNext.map((media, i) => (
					<SlideFade in delay={Math.min(i, 12) * 0.02} key={media.id + i}>
						<ContentItem item={media} />
					</SlideFade>
				))}
			</Flex>
		</Flex>
	);
});

function Lyric({ l, timestamp }: Readonly<{ l: string; timestamp?: number }>) {
	const [isHovering, setIsHovering] = useState(false);
	const [isHost] = useAtom(isHostAtom);

	const handleClick = () => {
		if (!isHost) return;
		if (timestamp !== undefined) {
			window.dispatchEvent(new CustomEvent('harmony-seek', { detail: { seconds: timestamp } }));
		}
	};

	return (
		<Flex
			as={motion.div}
			initial={{
				backgroundColor: '#FFFFFF00'
			}}
			whileHover={{
				backgroundColor: '#FFFFFF10'
			}}
			borderRadius='2px'
			w='100%'
			maxW='100%'
			gap='10px'
			px='5px'
			alignItems='center'
			onMouseEnter={() => setIsHovering(true)}
			onMouseLeave={() => setIsHovering(false)}
			onClick={handleClick}
			cursor={timestamp !== undefined && isHost ? 'pointer' : 'default'}
		>
			<Text w='100%' wordBreak='break-word' overflowWrap='break-word' whiteSpace='pre-wrap' maxW='100%' mr='6px'>
				{l}
			</Text>
			<Fade in={isHovering} delay={0.08}>
				<MdContentCopy />
			</Fade>
		</Flex>
	);
}

interface SyncedLyric {
	timestamp: number;
	text: string;
	nextTimestamp?: number;
	/** When each word is sung, where that is known. */
	words?: Word[] | undefined;
}

function parseSyncedLyrics(lyrics: string[], words?: Word[][]): SyncedLyric[] {
	const lines = lyrics
		.map((line, index) => {
			const match = line.match(/^\[(\d{2}):(\d{2})\.(\d{2})\]\s*(.+)$/);
			if (match && match[1] && match[2] && match[3] && match[4]) {
				const [, minutes, seconds, centiseconds, text] = match;
				const timestamp = parseInt(minutes) * 60 + parseInt(seconds) + parseInt(centiseconds) / 100;
				const lyric: SyncedLyric = { timestamp, text, words: words?.[index] };
				return lyric;
			}
			return null;
		})
		.filter((lyric): lyric is SyncedLyric => lyric !== null)
		.sort((a, b) => a.timestamp - b.timestamp);

	return withMusicGaps(lines).map((lyric, index, array) => ({
			...lyric,
		nextTimestamp: array[index + 1]?.timestamp
	}));
}

// The soft highlight that travels along the line being sung (same look as before: a faint, feathered bar).
const SWEEP_BAND = 'linear-gradient(90deg, #FFFFFF00 0%, #FFFFFF40 45%, #FFFFFF30 50%, #FFFFFF00 100%)';

const isBlankText = (text: string) =>
	text === undefined ||
	text === null ||
	text.split('').length === 0 ||
	text.replace(/[\s\u00A0\u1680\u180E\u2000-\u200D\u202F\u205F\u3000\uFEFF]/g, '') === '';

type LyricState = 'active' | 'past' | 'future';

const lineState = (index: number, current: number): LyricState =>
	current >= 0 && index === current ? 'active' : current >= 0 && index < current ? 'past' : 'future';

/** One lyric line. Memoized, so a tick of playback time re-renders only the lines whose state changed. */
const LyricLine = memo(function LyricLine({
	index,
	text,
	words,
	isPlaying,
	timestamp,
	state,
	isHost,
	sweepX,
	setRef,
	onSeek
}: Readonly<{
	index: number;
	text: string;
	words?: Word[] | undefined;
	/** Only meaningful for the active line, so the others don't re-render on play and pause. */
	isPlaying: boolean;
	timestamp: number;
	state: LyricState;
	isHost: boolean;
	sweepX: MotionValue<string>;
	setRef: (index: number, element: HTMLDivElement | null) => void;
	onSeek: (timestamp: number) => void;
}>) {
	const isActive = state === 'active';
	const isPast = state === 'past';
	const ref = useCallback((element: HTMLDivElement | null) => setRef(index, element), [index, setRef]);

	return (
		<motion.div
			ref={ref}
			initial={{ opacity: 0, y: 20 }}
			animate={{
				opacity: isActive ? 1 : isPast ? 0.8 : 0.5,
				y: 0,
				scaleY: isActive ? 1.06 : 1,
				color: isActive ? '#FFFFFF' : isPast ? '#CCCCCC' : '#979797'
			}}
			transition={{ duration: 0.3, ease: 'easeOut' }}
			style={{ transformOrigin: 'left center', width: '100%' }}
		>
			<Box
				position='relative'
				py='8px'
				px='5px'
				borderRadius='4px'
				bg={isActive ? '#FFFFFF20' : 'transparent'}
				backdropFilter={isActive ? 'blur(10px)' : 'none'}
				transition='all 0.3s ease'
				overflow='hidden'
				cursor={isHost ? 'pointer' : 'default'}
				onClick={() => onSeek(timestamp)}
				_hover={{ bg: isActive ? '#FFFFFF30' : '#FFFFFF10' }}
			>
				{isActive && isBlankText(text) ? (
					<Fade in unmountOnExit>
						<Center py='4px'>
							<LogoIcon width='auto' height='20px' color='#FFFFFF' />
						</Center>
					</Fade>
				) : isActive && words ? (
					<SungWords words={words} isPlaying={isPlaying} />
				) : (
					<Text
						fontSize={isActive ? '18px' : '16px'}
						fontWeight={isActive ? 'bold' : 'normal'}
						wordBreak='break-word'
						overflowWrap='break-word'
						whiteSpace='pre-wrap'
						maxW='100%'
						w='100%'
						mr='6px'
						position='relative'
						zIndex={2}
					>
						{text}
					</Text>
				)}
				{/* The sweep across the line being sung; only the active line has one. */}
				{isActive && !words && (
					<Box
						as={motion.div}
						position='absolute'
						top='0'
						left='0'
						h='100%'
						w='6%'
						zIndex={1}
						style={{ x: sweepX, background: SWEEP_BAND, willChange: 'transform' }}
					/>
				)}
			</Box>
		</motion.div>
	);
});


// How far above the middle the line being sung sits: all of it from a 400px box up, none at 150px or less.
const LINE_LIFT = 80;
const NO_LIFT_HEIGHT = 150;
const LIFT_PER_PX = LINE_LIFT / (400 - NO_LIFT_HEIGHT);

const SyncedLyrics = memo(function SyncedLyrics({
	lyrics,
	currentMedia
}: Readonly<{ lyrics: SyncedLyric[]; currentMedia: any }>) {
	const [currentSeconds] = useAtom(currentSecondsAtom);
	const [currentLineIndex, setCurrentLineIndex] = useState(0);
	const containerRef = useRef<HTMLDivElement>(null);
	const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
	const [isHost] = useAtom(isHostAtom);

	const handleLyricClick = useCallback(
		(timestamp: number) => {
			if (!isHost) return;
			window.dispatchEvent(new CustomEvent('harmony-seek', { detail: { seconds: timestamp } }));
		},
		[isHost]
	);
	const setLineRef = useCallback((index: number, element: HTMLDivElement | null) => {
		lineRefs.current[index] = element;
	}, []);

	useEffect(() => {
		if (lyrics.length === 0) return;

		let newIndex = -1;
		for (let i = 0; i < lyrics.length; i++) {
			const lyric = lyrics[i];
			if (lyric && currentSeconds >= lyric.timestamp) {
				newIndex = i;
			} else {
				break;
			}
		}

		if (newIndex >= 0) {
			const lastLyric = lyrics[newIndex];
			if (lastLyric && lastLyric.nextTimestamp && currentSeconds >= lastLyric.nextTimestamp) {
				newIndex = -1;
			}
		}

		if (newIndex !== currentLineIndex) {
			setCurrentLineIndex(newIndex);
		}
	}, [currentSeconds, lyrics, currentLineIndex]);

	const smoothScrollTo = (container: HTMLDivElement, targetScrollTop: number) => {
		const startScrollTop = container.scrollTop;
		const distance = targetScrollTop - startScrollTop;
		const duration = 500;
		let startTime: number | null = null;

		const animateScroll = (currentTime: number) => {
			if (startTime === null) startTime = currentTime;
			const timeElapsed = currentTime - startTime;
			const progress = Math.min(timeElapsed / duration, 1);

			const easeOutQuart = 1 - Math.pow(1 - progress, 4);

			container.scrollTop = startScrollTop + distance * easeOutQuart;

			if (progress < 1) {
				requestAnimationFrame(animateScroll);
			}
		};

		requestAnimationFrame(animateScroll);
	};

	/**
	 * Where to scroll so that the line being sung sits a little above the middle of the box. The lift shrinks with
	 * the box and is gone in a short one, where it would push the line out of view.
	 */
	const lineScrollTop = (container: HTMLDivElement, line: HTMLDivElement) => {
		// Measured on screen: offsetTop counts from the panel around the box, not from the box.
		const lineRect = line.getBoundingClientRect();
		const top = lineRect.top - container.getBoundingClientRect().top + container.scrollTop;
		const lift = Math.min(LINE_LIFT, Math.max(0, (container.clientHeight - NO_LIFT_HEIGHT) * LIFT_PER_PX));
		return Math.max(0, top - (container.clientHeight - lineRect.height) / 2 + lift);
	};

	useEffect(() => {
		const container = containerRef.current;
		const line = lineRefs.current[currentLineIndex];
		if (container && line) smoothScrollTo(container, lineScrollTop(container, line));
	}, [currentLineIndex]);

	// A resized window moves the middle, and the next line may be a while away.
	const lineIndexRef = useRef(currentLineIndex);
	lineIndexRef.current = currentLineIndex;

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const observer = new ResizeObserver(() => {
			const line = lineRefs.current[lineIndexRef.current];
			if (line) container.scrollTop = lineScrollTop(container, line);
		});
		observer.observe(container);
		return () => observer.disconnect();
	}, []);

	const progressValue = useMotionValue(0);
	// The band is 6% of the line wide; sliding it by a percentage of its own width puts its centre at `p`.
	const sweepX = useTransform(progressValue, (p) => `${p * 1666.67 - 50}%`);

	const isPlaying = useAtomValue(isPlayingAtom);

	useEffect(() => {
		const activeLyric = lyrics[currentLineIndex];
		if (!activeLyric) return;

		const totalDuration =
			(activeLyric.nextTimestamp ?? currentMedia?.duration ?? activeLyric.timestamp + 2) - activeLyric.timestamp;
		const elapsed = Math.max(0, currentSeconds - activeLyric.timestamp);
		const remainingDuration = Math.max(totalDuration - elapsed, 0);

		progressValue.set(Math.max(0, Math.min(1, elapsed / totalDuration)));

		if (isPlaying && remainingDuration > 0) {
			const controls = animate(progressValue, 1, {
				duration: remainingDuration,
				ease: 'linear'
			});
			return () => controls.stop();
		}
	}, [currentLineIndex, currentSeconds, isPlaying, lyrics, currentMedia]);

	return (
		<Flex
			ref={containerRef}
			w='100%'
			h='100%'
			pr='10px'
			pt='12px'
			pb='24px'
			direction='column'
			overflowY='auto'
				// Pulling down past the top of this list scrolls nothing else, so it can't refresh the page mid-song.
				overscrollBehavior='contain'
			overflowX='hidden'
			userSelect='text'
			style={{
				mask: 'linear-gradient(to top, transparent 0%, #000000 5%, #000000 95%, transparent 100%)',
				maskMode: 'alpha'
			}}
		>
			{lyrics.map((lyric, index) => (
				<LyricLine
					key={`${index}-${lyric.text}`}
					index={index}
					text={lyric.text}
					words={lyric.words}
					isPlaying={lineState(index, currentLineIndex) === 'active' && isPlaying}
					timestamp={lyric.timestamp}
					state={lineState(index, currentLineIndex)}
					isHost={isHost}
					sweepX={sweepX}
					setRef={setLineRef}
					onSeek={handleLyricClick}
				/>
			))}
		</Flex>
	);
});

const Lyrics = memo(function Lyrics({
	mediaId,
	mediaName,
	mediaArtist,
	mediaAlbum
}: Readonly<{ mediaId?: string; mediaName?: string; mediaArtist?: string; mediaAlbum?: string }>) {
	const [lyricsRes, setLyricsRes] = useState<{
		lyrics: string[];
		type: 'synced' | 'plain';
		words?: Word[][];
	} | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [currentMedia] = useAtom(currentMediaAtom);

	// The length picks which version of the lyrics to use; it can arrive a moment after the song does.
	const duration = currentMedia?.duration ?? 0;

	useEffect(() => {
		let cancelled = false;
		async function lyricsSetup() {
			if (!mediaId) return;
			setIsLoading(true);
			const result = await api.content.lyrics(
				mediaId,
				mediaName || undefined,
				mediaArtist || undefined,
				mediaAlbum || undefined,
				duration
			);
			// A slower answer for the previous song must not replace this one's.
			if (cancelled) return;
			setLyricsRes(result);
			setIsLoading(false);
		}
		lyricsSetup();
		return () => {
			cancelled = true;
		};
	}, [mediaId, mediaName, mediaArtist, duration]);

	if (isLoading) {
		return (
			<Center w='100%' h='100%'>
				<Spinner size='xl' />
			</Center>
		);
	}

	if (!lyricsRes?.lyrics) {
		return (
			<Center w='100%' h='100%'>
				<Text>This song does not have lyrics.</Text>
			</Center>
		);
	}

	if (lyricsRes.type === 'synced') {
		const syncedLyrics = parseSyncedLyrics(lyricsRes.lyrics, lyricsRes.words);
		if (syncedLyrics.length > 0) {
			return <SyncedLyrics lyrics={syncedLyrics} currentMedia={currentMedia} />;
		}
	}

	// For plain lyrics, estimate timestamps based on line position and song duration
	const estimatedTimestamps = lyricsRes.lyrics.map((_, index) => {
		if (!currentMedia?.duration) return undefined;
		const totalLines = lyricsRes.lyrics.length;
		return (index / totalLines) * currentMedia.duration;
	});

	return (
		<Flex
			w='100%'
			h='100%'
			pr='10px'
			pt='12px'
			pb='24px'
			direction='column'
			overflowY='auto'
				// Pulling down past the top of this list scrolls nothing else, so it can't refresh the page mid-song.
				overscrollBehavior='contain'
			overflowX='hidden'
			userSelect='text'
			style={{
				mask: 'linear-gradient(to top, transparent 0%, #000000 5%, #000000 95%, transparent 100%)',
				maskMode: 'alpha'
			}}
		>
			{lyricsRes.lyrics.map((l, i) => (
				<Lyric key={i + '-' + l} l={l} timestamp={estimatedTimestamps[i]} />
			))}
		</Flex>
	);
});

const Related = memo(function Related({ query }: Readonly<{ query?: string }>) {
	const [related, setRelated] = useState<SearchResult[] | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const fade = useScrollFade({ axis: 'y', fade: 36 });

	useEffect(() => {
		async function relatedSetup() {
			if (!query) return;
			setIsLoading(true);
			setRelated(await api.content.search(query));
			setIsLoading(false);
		}
		relatedSetup();
	}, [query]);

	return (
		<Box ref={fade.ref} onScroll={fade.onScroll} style={fade.style} w='100%' h='100%' pr='10px' pb='24px' overflowY='auto'
				// Pulling down past the top of this list scrolls nothing else, so it can't refresh the page mid-song.
				overscrollBehavior='contain'>
			{isLoading ? (
				<Center w='100%' h='100%'>
					<Spinner size='xl' />
				</Center>
			) : related ? (
				<ContentList items={related} />
			) : (
				<Text>Please try again.</Text>
			)}
		</Box>
	);
});

export default memo(function LeftMenu() {
	// Top edge only fades once scrolled, so the "Now playing" row isn't dimmed at rest.
	const playlistFade = useScrollFade({ axis: 'y', fade: 36 });
	const [currentMedia] = useAtom(currentMediaAtom);
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	const isSidePanelClosed = useAtomValue(isSidePanelClosedAtom);
	const setMediaControls = useSetAtom(mediaControlsAtom);
	const [tab, setTab] = useAtom(sidebarTabAtom);

	return (
		<AnimatePresence mode='popLayout'>
			{(Object.keys(currentPlaylist).length > 0 || currentMedia) && !isSidePanelClosed && (
				<Box
					as={motion.div}
					p='20px'
					pb='10px'
					pl={{ base: '20px', lg: 0 }}
					h='100%'
					w={{ base: '100%', lg: '420px', xl: '500px' }}
					minW={{ base: '100%', lg: '420px', xl: '500px' }}
					initial={{ x: 10, opacity: 0 }}
					animate={{ x: 0, opacity: 1 }}
					exit={{ x: 10, opacity: 0 }}
				>
					<Tabs
						isManual
						isLazy
						// Lyrics and Related need a song; without one the playlist shows, and the choice is kept.
						index={currentMedia ? tab : 0}
						onChange={setTab}
						display='flex'
						flexDirection='column'
						overflow='hidden'
						minH={0}
						w='100%'
						h='100%'
						p='10px'
						gap='10px'
						variant='unstyled'
						position='relative'
						bg='#FFFFFF10'
						borderRadius='10px'
						zIndex={2}
						alignItems='center'
						backdropFilter='blur(5px)'
					>
						<TabList w='100%' position='relative' pb='4px'>
							<Tab>Playlist</Tab>
							<Tab isDisabled={!currentMedia}>Lyrics</Tab>
							<Tab isDisabled={!currentMedia}>Related</Tab>
							<Spacer />
							<CloseButton
								onClick={() =>
									setMediaControls((controls) => ({ ...(controls ?? defaultMediaControls), isSidePanelClosed: true }))
								}
							/>
							<TabIndicator bottom={0} height='2px' bg='white' borderRadius='1px' />
						</TabList>
						<TabPanels flex='1' minH={0} w='100%'>
							<TabPanel
								h='100%'
								w='100%'
								pr='10px'
								// Room to scroll the first and last songs clear of the panel's edges.
								pt='12px'
								pb='24px'
								overflowY='auto'
				// Pulling down past the top of this list scrolls nothing else, so it can't refresh the page mid-song.
				overscrollBehavior='contain'
								ref={playlistFade.ref}
								onScroll={playlistFade.onScroll}
								style={playlistFade.style}
							>
								<Flex direction='column'>
									<Playlist />
									<UpNext />
								</Flex>
							</TabPanel>
							<TabPanel h='100%' w='100%' pr='0' py='0'>
								{currentMedia ? (
									<Lyrics
										mediaId={currentMedia.id}
										mediaName={currentMedia.name}
										mediaArtist={currentMedia.artist.name}
										mediaAlbum={currentMedia.album?.name}
									/>
								) : (
									<Text>Select a song to view lyrics.</Text>
								)}
							</TabPanel>
							<TabPanel h='100%' w='100%' pr='0' py='0'>
								{currentMedia ? (
									<Related query={currentMedia.name} />
								) : (
									<Text>Select a song to view related songs.</Text>
								)}
							</TabPanel>
						</TabPanels>
					</Tabs>
				</Box>
			)}
		</AnimatePresence>
	);
});
