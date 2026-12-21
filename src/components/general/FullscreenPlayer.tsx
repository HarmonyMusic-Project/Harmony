'use client';

import {
	Box,
	Flex,
	IconButton,
	Image,
	Slider,
	SliderFilledTrack,
	SliderThumb,
	SliderTrack,
	Spinner,
	Text
} from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtom, useAtomValue } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import {
	MdFullscreen,
	MdFullscreenExit,
	MdKeyboardArrowDown,
	MdPause,
	MdPlayArrow,
	MdSkipNext,
	MdSkipPrevious,
	MdVolumeDown,
	MdVolumeMute,
	MdVolumeOff,
	MdVolumeUp
} from 'react-icons/md';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { fullscreenPlayerAtom } from '../../atoms/LyricsStyleAtom';
import { defaultMediaControls, isBusyAtom, isPlayingAtom, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { paletteAtom } from '../../atoms/PaletteAtom';
import { getImageProxyURL, getImageUrl } from '../../util/api';
import formatDuration from '../../util/formatDuration';
import { localCoverData } from '../../util/localLibrary';
import { menuSurface } from '../../util/surface';
import { Lyrics, type LyricsStatus } from '../layout/LeftMenu';
import LyricStylePicker from '../lyrics/LyricStylePicker';
import { isHostAtom } from './AppFlow';
import ArtBackdrop from './ArtBackdrop';
import Backdrop from './Backdrop';
import CoverAura from './CoverAura';

const command = (detail: string) => window.dispatchEvent(new CustomEvent('harmony-command', { detail }));

/** How long the lyrics take to make room, or give it back, when a song has them or not. */
const MAKE_ROOM = '0.45s cubic-bezier(0.2, 0.8, 0.2, 1)';

/** The song's position, a slider the host can drag. Alone, so the time ticking does not draw the rest of the screen again. */
function Progress({ duration }: Readonly<{ duration: number }>) {
	const seconds = useAtomValue(currentSecondsAtom);
	const isHost = useAtomValue(isHostAtom);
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
				isDisabled={!isHost || !duration}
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

/**
 * The speaker button: a click mutes, and resting the pointer on it (or tabbing to it) opens a bar for the volume above it.
 * On a touch screen the first tap only opens the bar. Each listener's own volume, so it works in a session too.
 */
function Volume() {
	const [controls, setControls] = useAtom(mediaControlsAtom);
	const [hover, setHover] = useState(false);
	const [focus, setFocus] = useState(false);
	const [dragging, setDragging] = useState(false);
	const pointer = useRef('mouse');
	const open = hover || focus || dragging;

	const muted = !!controls?.isMuted;
	const volume = controls?.volume ?? 1;
	const shown = muted ? 0 : volume * 100;
	const Icon =
		muted || volume === 0 ? MdVolumeOff : volume < 0.15 ? MdVolumeMute : volume < 0.6 ? MdVolumeDown : MdVolumeUp;

	const setVolume = (value: number) =>
		setControls((previous) => ({ ...(previous ?? defaultMediaControls), isMuted: false, volume: value / 100 }));
	const toggleMute = () =>
		setControls((previous) => ({ ...(previous ?? defaultMediaControls), isMuted: !previous?.isMuted }));

	return (
		<Flex
			justify='flex-end'
			w='100%'
			onPointerEnter={(event) => event.pointerType === 'mouse' && setHover(true)}
			onPointerLeave={(event) => event.pointerType === 'mouse' && setHover(false)}
			onFocus={() => setFocus(true)}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocus(false);
			}}
		>
			<Box position='relative'>
				{/* Floats above the speaker, so it is as long in a narrow window as in a wide one. The padding under it
				    bridges the gap to the button, so the pointer crossing it doesn't close it. */}
				<Box
					position='absolute'
					bottom='100%'
					left='50%'
					pb='8px'
					transform={open ? 'translate(-50%, 0)' : 'translate(-50%, 6px)'}
					opacity={open ? 1 : 0}
					visibility={open ? 'visible' : 'hidden'}
					transition={
						open
							? 'opacity 0.16s ease, transform 0.16s ease'
							: 'opacity 0.16s ease, transform 0.16s ease, visibility 0s 0.16s'
					}
					zIndex={1}
				>
					<Flex
						{...menuSurface}
						direction='column'
						align='center'
						gap='8px'
						w='44px'
						pt='16px'
						pb='10px'
						borderRadius='full'
						border='1px solid'
						boxShadow='0 12px 32px #00000080'
					>
						<Slider
							aria-label='Volume'
							orientation='vertical'
							h='120px'
							min={0}
							max={100}
							value={shown}
							focusThumbOnChange={false}
							onChange={setVolume}
							onChangeStart={() => setDragging(true)}
							onChangeEnd={() => setDragging(false)}
						>
							<SliderTrack bg='whiteAlpha.300' w='4px' borderRadius='full'>
								<SliderFilledTrack bg='white' />
							</SliderTrack>
							<SliderThumb boxSize='12px' />
						</Slider>
						<Text fontSize='10px' opacity={0.7} sx={{ fontVariantNumeric: 'tabular-nums' }}>
							{Math.round(shown)}
						</Text>
					</Flex>
				</Box>
				<IconButton
					variant='ghost'
					aria-label={muted ? 'Unmute' : 'Mute'}
					// The bar above it is where a tooltip would come up, and it already shows what the button is for.
					data-no-tooltip
					icon={<Icon size={24} />}
					flexShrink={0}
					onPointerDown={(event) => {
						pointer.current = event.pointerType;
					}}
					onClick={() => {
						// A finger can't rest on the button, so its first tap shows the bar instead of muting.
						if (pointer.current !== 'mouse' && !open) setFocus(true);
						else toggleMute();
					}}
				/>
			</Box>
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
	const media = useAtomValue(currentMediaAtom);
	// The app's own background, drawn again here: this covers the page, and the background is behind the page.
	const palette = useAtomValue(paletteAtom);
	const playing = useAtomValue(isPlayingAtom);
	const busy = useAtomValue(isBusyAtom);
	const isHost = useAtomValue(isHostAtom);
	const [browserFull, setBrowserFull] = useState(false);
	// Decided after the first render: the server has no document, and an iPhone's pages can't be made full screen.
	const [canFullscreen, setCanFullscreen] = useState(false);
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

	const cover = media ? (localCoverData(media.id) ?? (media.thumbnail ? getImageUrl(media.thumbnail) : null)) : null;
	// Without lyrics a phone has the room for a bigger cover.
	const coverSize = { base: withLyrics ? '22vh' : 'min(100%, 42vh)', lg: 'min(100%, 56vh)' };

	return (
		<AnimatePresence>
			{open && media && (
				<motion.div
					key='fullscreen-player'
					initial={{ opacity: 0, y: 24 }}
					animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0, y: 24 }}
					transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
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
						<Backdrop palette={palette} />
						<ArtBackdrop src={media.thumbnail ?? null} active />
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
									<CoverAura
										src={cover}
										fallback={media.thumbnail ? getImageProxyURL(media.thumbnail) : null}
										palette={palette}
										radius={14}
									/>
									{cover ? (
										<Image
											src={cover}
											alt=''
											draggable={false}
											position='relative'
											borderRadius='14px'
											boxShadow='0 18px 50px #0007'
											objectFit='cover'
											w='100%'
											h='100%'
										/>
									) : (
										<Box
											position='relative'
											w='100%'
											h='100%'
											borderRadius='14px'
											bg='whiteAlpha.200'
										/>
									)}
								</Box>
							</Flex>
							<Box minW={0} textAlign={withLyrics ? undefined : 'center'}>
								<Text fontSize={{ base: 'xl', lg: '2xl' }} fontWeight='800' noOfLines={2}>
									{media.name}
								</Text>
								<Text fontSize={{ base: 'md', lg: 'lg' }} opacity={0.8} noOfLines={1}>
									{media.artist.name}
								</Text>
							</Box>
							<Progress duration={media.duration ?? 0} />
							{/* The play buttons in the middle, the volume to their right without pushing them off centre. */}
							<Box
								display='grid'
								gridTemplateColumns='minmax(0, 1fr) auto minmax(0, 1fr)'
								alignItems='center'
							>
								<Box />
								<Flex justify='center' align='center' gap='18px'>
									<IconButton
										variant='ghost'
										aria-label='Previous'
										isDisabled={!isHost}
										icon={<MdSkipPrevious size={34} />}
										onClick={() => command('previous')}
									/>
									<IconButton
										aria-label={playing ? 'Pause' : 'Play'}
										isDisabled={!isHost || busy}
										boxSize='64px'
										borderRadius='full'
										bg='whiteAlpha.300'
										_hover={{ bg: 'whiteAlpha.400' }}
										icon={
											busy ? (
												<Spinner />
											) : playing ? (
												<MdPause size={40} />
											) : (
												<MdPlayArrow size={40} />
											)
										}
										onClick={() => command('play-pause')}
									/>
									<IconButton
										variant='ghost'
										aria-label='Next'
										isDisabled={!isHost}
										icon={<MdSkipNext size={34} />}
										onClick={() => command('next')}
									/>
								</Flex>
								<Volume />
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
