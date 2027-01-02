'use client';

import {
	Box,
	Flex,
	IconButton,
	Slider,
	SliderFilledTrack,
	SliderThumb,
	SliderTrack,
	Spinner,
	Text,
	useBreakpointValue
} from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtom, useAtomValue } from 'jotai';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
	MdFullscreen,
	MdFullscreenExit,
	MdKeyboardArrowDown,
	MdOndemandVideo,
	MdPause,
	MdPlayArrow,
	MdSkipNext,
	MdSkipPrevious,
} from 'react-icons/md';
import IconSwap from './IconSwap';
import MixCover from './MixCover';
import { EASE_OUT } from '../../util/motion';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { mixTintAtom } from '../../atoms/MixTransitionAtom';
import { currentMixAtom, handoverAtom, shownSongAtom, tintSongAtom } from '../../atoms/ShownSongAtom';
import { useSongSeconds } from '../../hooks/useShownSong';
import { fullscreenPlayerAtom } from '../../atoms/LyricsStyleAtom';
import { defaultMediaControls, isBusyAtom, isPlayingAtom, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { paletteAtom } from '../../atoms/PaletteAtom';
import { useQueueEnds } from '../../hooks/useQueueEnds';
import type { Media } from '../../types/content/Media';
import type { Song } from '../../types/content/Song';
import { getImageUrl, sizedImage } from '../../util/api';
import { isLocalId } from '../../util/localFiles';
import formatDuration from '../../util/formatDuration';
import { localCoverData } from '../../util/localLibrary';
import { Lyrics, type LyricsStatus } from '../layout/LeftMenu';
import LyricStylePicker from '../lyrics/LyricStylePicker';
import { canControlAtom } from './AppFlow';
import { EntityLink, LinkedText, SongLink } from '../pages/EntityLinks';
import { Picture } from './VideoView';
import VolumeIcon from './VolumeIcon';
import ArtBackdrop from './ArtBackdrop';
import Backdrop from './Backdrop';

const command = (detail: string) => window.dispatchEvent(new CustomEvent('harmony-command', { detail }));

// Shown far bigger here than anywhere else, so asked for at a size that stays sharp.
const coverOf = (media: Media) =>
	localCoverData(media.id) ?? (media.thumbnail ? getImageUrl(sizedImage(media.thumbnail, 1200)) : null);

/** How long the lyrics take to make room, or give it back, when a song has them or not. */
const MAKE_ROOM = '0.45s cubic-bezier(0.2, 0.8, 0.2, 1)';

/** The song's position, a slider the host can drag. Alone, so the time ticking does not draw the rest of the screen again. */
function Progress({ id, duration }: Readonly<{ id: string; duration: number }>) {
	const seconds = useAtomValue(useSongSeconds(id));
	// Seeking moves the current song, which through a mix isn't the one shown yet.
	const isCurrent = useAtomValue(currentMediaAtom)?.id === id;
	const canControl = useAtomValue(canControlAtom);
	const [drag, setDrag] = useState<number | null>(null);
	const shown = drag ?? seconds;

	return (
		<Flex align='center' gap='12px' w='100%' fontSize='sm' sx={{ fontVariantNumeric: 'tabular-nums' }}>
			<Text w='44px' textAlign='right' opacity={0.8}>
				{formatDuration(shown) ?? '00:00'}
			</Text>
			<Slider
				aria-label='Seek'
				min={0}
				max={Math.max(duration, 1)}
				step={0.5}
				value={Math.min(shown, Math.max(duration, 1))}
				isDisabled={!canControl || !duration}
				isReadOnly={!isCurrent}
				focusThumbOnChange={false}
				onChange={setDrag}
				onChangeEnd={(value) => {
					window.dispatchEvent(new CustomEvent('harmony-seek', { detail: { seconds: value } }));
					setDrag(null);
				}}
			>
				<SliderTrack bg='whiteAlpha.300' h='5px' borderRadius='full'>
					<SliderFilledTrack bg='white' />
				</SliderTrack>
				<SliderThumb boxSize='14px' />
			</Slider>
			<Text w='44px' opacity={0.8}>
				{formatDuration(duration) ?? '--:--'}
			</Text>
		</Flex>
	);
}

/** How long the volume bar takes to slide out of the speaker, or back into it. */
const SLIDE = '0.22s cubic-bezier(0.2, 0.8, 0.2, 1)';

/**
 * The volume, at the right end under the song's bar: a click on the speaker slides a bar for it out to the left, and it
 * goes back once the pointer leaves (or a press lands elsewhere, or Escape). With the bar out, the speaker mutes. The
 * wheel over it turns the volume up or down. A phone has no room for the bar, so there the speaker only mutes. Each
 * listener's own volume, so it works in a session too.
 */
function Volume() {
	const [controls, setControls] = useAtom(mediaControlsAtom);
	const roomy = useBreakpointValue({ base: false, sm: true }) ?? false;
	const [open, setOpen] = useState(false);
	const area = useRef<HTMLDivElement>(null);
	const hovering = useRef(false);
	const dragging = useRef(false);
	const closing = useRef<number | undefined>(undefined);

	const muted = !!controls?.isMuted;
	const volume = controls?.volume ?? defaultMediaControls.volume;

	const setVolume = (value: number) =>
		setControls((previous) => ({ ...(previous ?? defaultMediaControls), isMuted: false, volume: value / 100 }));
	const toggleMute = () =>
		setControls((previous) => ({ ...(previous ?? defaultMediaControls), isMuted: !previous?.isMuted }));

	const stayOpen = useCallback(() => window.clearTimeout(closing.current), []);
	// A moment's grace, so the pointer slipping off the edge and straight back doesn't fold it away.
	const closeSoon = useCallback(() => {
		window.clearTimeout(closing.current);
		closing.current = window.setTimeout(() => setOpen(false), 400);
	}, []);
	useEffect(() => () => window.clearTimeout(closing.current), []);

	// A press anywhere else puts it away, and so does Escape, which then leaves the player itself open.
	useEffect(() => {
		if (!open) return;
		const onPress = (event: PointerEvent) => {
			if (!(event.target instanceof Node) || !area.current?.contains(event.target)) setOpen(false);
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			event.preventDefault();
			setOpen(false);
		};
		document.addEventListener('pointerdown', onPress, true);
		window.addEventListener('keydown', onKey, true);
		return () => {
			document.removeEventListener('pointerdown', onPress, true);
			window.removeEventListener('keydown', onKey, true);
		};
	}, [open]);

	// The wheel over the speaker or the bar: a mouse's notch is 5, a trackpad goes as smoothly as it moves. Listened to
	// by hand, as React's wheel listener can't keep the page from scrolling.
	useEffect(() => {
		const element = area.current;
		if (!element) return;
		const onWheel = (event: WheelEvent) => {
			const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
			if (!pixels) return;
			event.preventDefault();
			setControls((previous) => {
				const now = previous ?? defaultMediaControls;
				const next = Math.max(0, Math.min(1, (now.isMuted ? 0 : now.volume) - pixels / 2000));
				return { ...now, isMuted: false, volume: Math.round(next * 1000) / 1000 };
			});
			// It shows how loud it has got, and goes again when the pointer leaves.
			if (roomy) {
				stayOpen();
				setOpen(true);
			}
		};
		element.addEventListener('wheel', onWheel, { passive: false });
		return () => element.removeEventListener('wheel', onWheel);
	}, [setControls, roomy, stayOpen]);

	const shown = open && roomy;

	return (
		<Flex justify='flex-start' minW={0}>
			<Flex
				ref={area}
				align='center'
				justify='flex-start'
				minW={0}
				onPointerEnter={(event) => {
					if (event.pointerType !== 'mouse') return;
					hovering.current = true;
					stayOpen();
					if (roomy) setOpen(true);
				}}
				onPointerLeave={(event) => {
					if (event.pointerType !== 'mouse') return;
					hovering.current = false;
					if (!dragging.current) closeSoon();
				}}
				onBlur={(event) => {
					// Only when focus went somewhere else: a press on the bar's track takes it from the speaker to nothing.
					const to = event.relatedTarget as Node | null;
					if (to && !event.currentTarget.contains(to)) setOpen(false);
				}}
			>
				<IconButton
					variant='ghost'
					aria-label={shown || !roomy ? (muted ? 'Unmute' : 'Mute') : 'Volume'}
					aria-expanded={roomy ? shown : undefined}
					icon={<VolumeIcon volume={volume} muted={muted} size={24} />}
					flexShrink={0}
					onClick={() => {
						if (shown || !roomy) toggleMute();
						else {
							stayOpen();
							setOpen(true);
						}
					}}
				/>
				{/* Grows out of the speaker to the right, as far as the room before the Previous button allows. */}
				<Box
					w={shown ? '150px' : '0px'}
					flexShrink={1}
					minW={0}
					overflow='hidden'
					opacity={shown ? 1 : 0}
					visibility={shown ? 'visible' : 'hidden'}
					transition={
						shown
							? `width ${SLIDE}, opacity 0.16s ease`
							: `width ${SLIDE}, opacity 0.16s ease, visibility 0s 0.22s`
					}
					aria-hidden={!shown}
				>
					<Box px='10px'>
						<Slider
							aria-label='Volume'
							min={0}
							max={100}
							value={muted ? 0 : volume * 100}
							focusThumbOnChange={false}
							onChange={setVolume}
							onChangeStart={() => {
								dragging.current = true;
							}}
							onChangeEnd={() => {
								dragging.current = false;
								if (!hovering.current) closeSoon();
							}}
						>
							<SliderTrack bg='whiteAlpha.300' h='4px' borderRadius='full'>
								<SliderFilledTrack bg='white' />
							</SliderTrack>
							<SliderThumb boxSize='12px' />
						</Slider>
					</Box>
				</Box>
			</Flex>
		</Flex>
	);
}

/**
 * The song on its own, filling the window: the cover, its name and the controls on one side and the lyrics, big, on the
 * other (the cover above the lyrics in a narrow window). A song without lyrics has the cover and controls in the middle.
 * It has no background of its own; the app's, which takes the song's colours, shows through. Escape or the arrow puts it
 * away, and the screen button makes the browser itself full screen.
 */
export default function FullscreenPlayer() {
	const [open, setOpen] = useAtom(fullscreenPlayerAtom);
	const current = useAtomValue(currentMediaAtom);
	const shown = useAtomValue(shownSongAtom);
	// Through a mix the name, the time and the lyrics stay with the song that is heard; the cover and the background
	// dissolve into the coming one's the whole way.
	const media = current && (shown ?? current);
	const mix = useAtomValue(currentMixAtom);
	const coverMedia = mix ? mix.to : media;
	const tintMedia = useAtomValue(tintSongAtom);
	const tint = useAtomValue(mixTintAtom);
	// The app's own background, drawn again here: this covers the page, and the background is behind the page.
	const palette = useAtomValue(paletteAtom);
	const playing = useAtomValue(isPlayingAtom);
	const busy = useAtomValue(isBusyAtom);
	const canControl = useAtomValue(canControlAtom);
	const [browserFull, setBrowserFull] = useState(false);
	// Decided after the first render: the server has no document, and an iPhone's pages can't be made full screen.
	const [canFullscreen, setCanFullscreen] = useState(false);
	// The song's video in the cover's place. Its own switch: it doesn't turn the pages' video mode on behind this.
	const [video, setVideo] = useState(false);
	const { hasPrevious, hasNext } = useQueueEnds();
	useEffect(() => setCanFullscreen(!!document.documentElement.requestFullscreen), []);
	const [lyrics, setLyrics] = useState<LyricsStatus>({ loading: true, found: false, timed: false });
	// Whether the lyrics have their half of the screen. While the next song's load, it stays as it was, so the cover
	// doesn't slide to the middle and back for a song that has them.
	const [withLyrics, setWithLyrics] = useState(true);
	useEffect(() => {
		if (lyrics.found) setWithLyrics(true);
		else if (!lyrics.loading) setWithLyrics(false);
	}, [lyrics]);

	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			// A menu or dialog open over it takes the key first.
			const over = [...document.querySelectorAll<HTMLElement>('[role=menu], [role=dialog]')].some(
				(element) =>
					element.getAttribute('aria-label') !== 'Full screen player' &&
					getComputedStyle(element).visibility !== 'hidden'
			);
			if (over) return;
			setOpen(false);
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [open, setOpen]);

	useEffect(() => {
		const onChange = () => setBrowserFull(!!document.fullscreenElement);
		document.addEventListener('fullscreenchange', onChange);
		return () => document.removeEventListener('fullscreenchange', onChange);
	}, []);

	// Nothing playing, nothing to show; and what the page made full screen goes back when this is put away.
	useEffect(() => {
		if (open && !media) setOpen(false);
		if (!open && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
	}, [open, media, setOpen]);

	const toggleBrowserFullscreen = () => {
		if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
		else void document.documentElement.requestFullscreen?.().catch(() => {});
	};

	// The cover, which the lyrics are lined up with.
	const coverRef = useRef<HTMLDivElement>(null);
	// A video file has a picture to show; any other file from this device has none.
	const hasVideo = !!media && (!isLocalId(media.id) || !!(media as Song).video);
	const cover = coverMedia ? coverOf(coverMedia) : null;
	const mixed = useAtomValue(handoverAtom)?.to === media?.id;
	// Without lyrics a phone has the room for a bigger cover.
	const coverSize = { base: withLyrics ? '22vh' : 'min(100%, 42vh)', lg: 'min(100%, 56vh)' };

	return (
		<AnimatePresence>
			{open && media && (
				<motion.div
					key='fullscreen-player'
					initial={{ opacity: 0, y: 48 }}
					animate={{ opacity: 1, y: 0, transition: { duration: 0.42, ease: EASE_OUT } }}
					exit={{ opacity: 0, y: 32, transition: { duration: 0.2, ease: 'easeIn' } }}
					// Above the page and the player bar, under the menus and dialogs that open from it.
					style={{
						position: 'fixed',
						inset: 0,
						zIndex: 1300,
						display: 'flex',
						flexDirection: 'column',
						background: '#000000'
					}}
					role='dialog'
					aria-label='Full screen player'
				>
					<div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
						<Backdrop palette={palette} fadeMs={tint ?? undefined} />
						<ArtBackdrop src={tintMedia?.thumbnail ?? null} active fadeMs={tint ?? undefined} />
						<div
							style={{
								position: 'absolute',
								inset: 0,
								background: 'linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.4) 50%)'
							}}
						/>
					</div>
					{/* One row for everything that isn't playing the song: put away on the left, how it is shown on the right. */}
					<Flex
						position='relative'
						zIndex={1}
						justify='space-between'
						align='center'
						gap='8px'
						px={{ base: '14px', md: '24px' }}
						pt={{ base: '12px', md: '18px' }}
					>
						<IconButton
							variant='ghost'
							aria-label='Close full screen player'
							icon={<MdKeyboardArrowDown size={30} />}
							onClick={() => setOpen(false)}
						/>
						<Flex align='center' gap='4px' minW={0}>
							<AnimatePresence initial={false} mode='wait'>
								{withLyrics ? (
									<motion.div
										key='picker'
										initial={{ opacity: 0 }}
										animate={{ opacity: 1 }}
										exit={{ opacity: 0 }}
										transition={{ duration: 0.18 }}
									>
										<LyricStylePicker timed={lyrics.timed || lyrics.loading} inFullscreen />
									</motion.div>
								) : (
									<motion.div
										key='none'
										initial={{ opacity: 0 }}
										animate={{ opacity: 1 }}
										exit={{ opacity: 0 }}
										transition={{ duration: 0.18 }}
									>
										<Text fontSize='sm' opacity={0.6} px='8px' whiteSpace='nowrap'>
											No lyrics for this song
										</Text>
									</motion.div>
								)}
							</AnimatePresence>
							{canFullscreen && (
								<IconButton
									variant='ghost'
									aria-label={browserFull ? 'Leave full screen' : 'Make the window full screen'}
									icon={browserFull ? <MdFullscreenExit size={26} /> : <MdFullscreen size={26} />}
									onClick={toggleBrowserFullscreen}
								/>
							)}
						</Flex>
					</Flex>

					<Flex
						position='relative'
						flex='1'
						minH={0}
						direction={{ base: 'column', lg: 'row' }}
						align='stretch'
						// No gap once the lyrics are gone, so the cover sits right in the middle.
						gap={withLyrics ? { base: '16px', lg: '56px' } : 0}
						transition={`gap ${MAKE_ROOM}`}
						px={{ base: '20px', md: '48px', xl: '96px' }}
						pb={{ base: '20px', md: '36px' }}
						pt={{ base: '4px', md: '10px' }}
					>
						<Flex
							direction='column'
							justify='center'
							gap={{ base: '12px', lg: '22px' }}
							w={{ base: '100%', lg: '42%' }}
							maxW={{ lg: '560px' }}
							flexShrink={0}
							// The auto margins take whatever room the lyrics leave, which puts this in the middle as they go.
							mx={{ lg: 'auto' }}
							my={{ base: 'auto', lg: 0 }}
						>
							<Flex
								ref={coverRef}
								// The cover takes what height the screen has left, never more than the column is wide.
								justify='center'
								flex={{ base: '0 0 auto', lg: '0 1 auto' }}
								minH={0}
							>
								<Box
									position='relative'
									w='100%'
									maxW={coverSize}
									transition={`max-width ${MAKE_ROOM}`}
									sx={{ aspectRatio: '1' }}
								>
									<MixCover src={cover} mix={video || !mix ? null : { from: coverOf(mix.from), to: coverOf(mix.to), seconds: mix.seconds }} />
									<AnimatePresence>
									{hasVideo && video && (
										// In the cover's square, the whole picture fitting in it, whatever its shape.
										<motion.div
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0 }}
											transition={{ duration: 0.25, ease: 'easeOut' }}
											style={{ position: 'absolute', inset: 0, borderRadius: '14px', overflow: 'hidden', background: '#000000' }}
										>
											<Picture
												key={media.id}
												id={media.id}
												poster={media.thumbnail ? getImageUrl(sizedImage(media.thumbnail, 1200)) : undefined}
											/>
										</motion.div>
									)}
									</AnimatePresence>
								</Box>
							</Flex>
							<Box
								// Over the pieces of the cover that fly past it in a mix.
								position='relative'
								zIndex={1}
								minW={0}
								textAlign={withLyrics ? undefined : 'center'}
								// The name and the artists open their pages, which are under this, so it is put away first.
								onClickCapture={(event) => (event.target as HTMLElement).closest('[role=link]') && setOpen(false)}
								onKeyDownCapture={(event) => event.key === 'Enter' && (event.target as HTMLElement).closest?.('[role=link]') && setOpen(false)}
							>
								{/* Changes with the lyrics: the one goes, the other comes. */}
								<AnimatePresence initial={false} mode='wait'>
									<motion.div
										key={media.id}
										// A mix brings the name in out of a blur, along with the first lines of the lyrics.
										initial={mixed ? { opacity: 0, y: 28, filter: 'blur(10px)' } : { opacity: 0, y: 8 }}
										animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: mixed ? 0.8 : 0.35, ease: EASE_OUT } }}
										exit={{ opacity: 0, y: -10, transition: { duration: 0.2, ease: 'easeIn' } }}
									>
										<Text fontSize={{ base: 'xl', lg: '2xl' }} fontWeight='800' noOfLines={2}>
											<SongLink id={media.id}>{media.name}</SongLink>
										</Text>
										<Text fontSize={{ base: 'md', lg: 'lg' }} opacity={0.8} noOfLines={1}>
											{media.artists && media.artists.length > 0 ? (
												// Each artist of the song is its own link.
												<LinkedText text={media.artist.name} links={media.artists} namesAreArtists />
											) : (
												<EntityLink id={media.artist.id ?? ''}>{media.artist.name}</EntityLink>
											)}
										</Text>
									</motion.div>
								</AnimatePresence>
							</Box>
							<Progress id={media.id} duration={media.duration ?? 0} />
							{/* The play buttons in the middle, the volume at the far left without pushing them off centre. */}
							<Box
								display='grid'
								gridTemplateColumns='minmax(0, 1fr) auto minmax(0, 1fr)'
								alignItems='center'
							>
								<Volume />
								<Flex justify='center' align='center' gap='18px'>
									<IconButton
										variant='ghost'
										aria-label='Previous'
										isDisabled={!canControl || !hasPrevious}
										icon={<MdSkipPrevious size={34} />}
										onClick={() => command('previous')}
									/>
									<IconButton
										aria-label={playing ? 'Pause' : 'Play'}
										isDisabled={!canControl || busy}
										boxSize='64px'
										borderRadius='full'
										bg='whiteAlpha.300'
										_hover={{ bg: 'whiteAlpha.400' }}
										icon={
											busy ? (
												<Spinner />
											) : (
												<IconSwap name={playing ? 'pause' : 'play'}>
													{playing ? <MdPause size={40} /> : <MdPlayArrow size={40} />}
												</IconSwap>
											)
										}
										onClick={() => command('play-pause')}
									/>
									<IconButton
										variant='ghost'
										aria-label='Next'
										isDisabled={!canControl || !hasNext}
										icon={<MdSkipNext size={34} />}
										onClick={() => command('next')}
									/>
								</Flex>
								<Flex justify='flex-end' minW={0}>
									{hasVideo && (
										<IconButton
											variant='ghost'
											aria-label={video ? 'Hide video' : 'Show video'}
											aria-pressed={video}
											bg={video ? 'whiteAlpha.300' : undefined}
											icon={<MdOndemandVideo size={24} />}
											onClick={() => setVideo((on) => !on)}
										/>
									)}
								</Flex>
							</Box>
						</Flex>

						<Box
							// Kept even without lyrics, only shrunk away, so the next song's are looked for without starting again.
							flex={withLyrics ? '1 1 0%' : '0 1 0%'}
							transition={`flex-grow ${MAKE_ROOM}, opacity 0.25s ease`}
							opacity={withLyrics ? 1 : 0}
							pointerEvents={withLyrics ? undefined : 'none'}
							aria-hidden={!withLyrics}
							overflow={withLyrics ? undefined : 'hidden'}
							minH={0}
							minW={0}
						>
							<Lyrics
								mediaId={media.id}
								mediaName={media.name}
								mediaArtist={media.artist.name}
								mediaAlbum={media.album?.name}
								large
								alignTo={coverRef}
								picker={false}
								onStatus={setLyrics}
							/>
						</Box>
					</Flex>
				</motion.div>
			)}
		</AnimatePresence>
	);
}
