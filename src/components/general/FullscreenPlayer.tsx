'use client';

import { Box, Flex, IconButton, Image, Slider, SliderFilledTrack, SliderThumb, SliderTrack, Spinner, Text } from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtom, useAtomValue } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { MdFullscreen, MdFullscreenExit, MdKeyboardArrowDown, MdPause, MdPlayArrow, MdSkipNext, MdSkipPrevious } from 'react-icons/md';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { fullscreenPlayerAtom } from '../../atoms/LyricsStyleAtom';
import { paletteAtom } from '../../atoms/PaletteAtom';
import { isBusyAtom, isPlayingAtom } from '../../atoms/MediaControlAtom';
import { getImageUrl } from '../../util/api';
import formatDuration from '../../util/formatDuration';
import { localCoverData } from '../../util/localLibrary';
import { Lyrics } from '../layout/LeftMenu';
import ArtBackdrop from './ArtBackdrop';
import Backdrop from './Backdrop';
import { isHostAtom } from './AppFlow';

const command = (detail: string) => window.dispatchEvent(new CustomEvent('harmony-command', { detail }));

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
 * The song on its own, filling the window: the cover, its name and the controls on one side and the lyrics, big, on the
 * other (the cover above the lyrics in a narrow window). It has no background of its own; the app's, which takes the
 * song's colours, shows through. Escape or the arrow puts it away, and the screen button makes the browser itself full screen.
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

	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			// A menu or dialog open over it takes the key first.
			const over = [...document.querySelectorAll<HTMLElement>('[role=menu], [role=dialog]')].some(
				(element) => element.getAttribute('aria-label') !== 'Full screen player' && getComputedStyle(element).visibility !== 'hidden'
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
	const cover = media ? (localCoverData(media.id) ?? (media.thumbnail ? getImageUrl(media.thumbnail) : null)) : null;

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
					style={{ position: 'fixed', inset: 0, zIndex: 1300, display: 'flex', flexDirection: 'column', background: '#000000' }}
					role='dialog'
					aria-label='Full screen player'
				>
					<div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
						<Backdrop palette={palette} />
						<ArtBackdrop src={media.thumbnail ?? null} active />
						<div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.4) 50%)' }} />
					</div>
					<Flex position='relative' justify='space-between' align='center' px={{ base: '14px', md: '24px' }} pt={{ base: '12px', md: '18px' }}>
						<IconButton
							variant='ghost'
							aria-label='Close full screen player'
							icon={<MdKeyboardArrowDown size={30} />}
							onClick={() => setOpen(false)}
						/>
						{canFullscreen && (
							<IconButton
								variant='ghost'
								aria-label={browserFull ? 'Leave full screen' : 'Make the window full screen'}
								icon={browserFull ? <MdFullscreenExit size={26} /> : <MdFullscreen size={26} />}
								onClick={toggleBrowserFullscreen}
							/>
						)}
					</Flex>

					<Flex
						position='relative'
						flex='1'
						minH={0}
						direction={{ base: 'column', lg: 'row' }}
						align='stretch'
						gap={{ base: '16px', lg: '56px' }}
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
							mx={{ lg: 'auto' }}
						>
							<Flex
								ref={coverRef}
								// The cover takes what height the screen has left, never more than the column is wide.
								justify='center'
								flex={{ base: '0 0 auto', lg: '0 1 auto' }}
								minH={0}
							>
								{cover ? (
									<Image
										src={cover}
										alt=''
										draggable={false}
										borderRadius='14px'
										boxShadow='0 18px 60px #000A'
										objectFit='cover'
										w='100%'
										maxW={{ base: '22vh', lg: 'min(100%, 56vh)' }}
										sx={{ aspectRatio: '1' }}
									/>
								) : (
									<Box w='100%' maxW='22vh' borderRadius='14px' bg='whiteAlpha.200' sx={{ aspectRatio: '1' }} />
								)}
							</Flex>
							<Box minW={0}>
								<Text fontSize={{ base: 'xl', lg: '2xl' }} fontWeight='800' noOfLines={2}>
									{media.name}
								</Text>
								<Text fontSize={{ base: 'md', lg: 'lg' }} opacity={0.8} noOfLines={1}>
									{media.artist.name}
								</Text>
							</Box>
							<Progress duration={media.duration ?? 0} />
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
									icon={busy ? <Spinner /> : playing ? <MdPause size={40} /> : <MdPlayArrow size={40} />}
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
						</Flex>

						<Box flex='1' minH={0} minW={0} h={{ base: '100%', lg: 'auto' }}>
							<Lyrics
								mediaId={media.id}
								mediaName={media.name}
								mediaArtist={media.artist.name}
								mediaAlbum={media.album?.name}
								large
								alignTo={coverRef}
							/>
						</Box>
					</Flex>
				</motion.div>
			)}
		</AnimatePresence>
	);
}
