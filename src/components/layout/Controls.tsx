import {
	Box,
	Flex,
	Heading,
	IconButton,
	Menu,
	MenuButton,
	MenuItem,
	MenuList,
	Portal,
	Slider,
	SliderFilledTrack,
	SliderThumb,
	SliderTrack,
	Spacer,
	Spinner,
	Text,
	useBreakpointValue
} from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtom } from 'jotai';
import Image from '../general/FadeImage';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
	MdClose,
	MdDownload,
	MdMoreVert,
	MdOndemandVideo,
	MdPause,
	MdPlayArrow,
	MdRepeat,
	MdRepeatOn,
	MdSkipNext,
	MdSkipPrevious,
	MdVolumeOff,
	MdVolumeUp
} from 'react-icons/md';
import { useSongMenu } from '../../hooks/useSongMenu';
import { api, getImageUrl } from '../../util/api';
import { EntityLink } from '../pages/EntityLinks';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { upNextAtom } from '../../atoms/UpNextAtom';
import { videoModeAtom } from '../../atoms/VideoModeAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { defaultMediaControls, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { isHostAtom } from '../general/AppFlow';
import MediaPlayer from '../general/MediaPlayer';
import FullLogoIcon from '../icons/FullLogoIcon';

export default memo(function Controls() {
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	const [currentMedia, setCurrentMedia] = useAtom(currentMediaAtom);
	const [discordActivityStatus] = useAtom(discordActivityStatusAtom);
	const [mediaControls, setMediaControls] = useAtom(mediaControlsAtom);
	const [isHost] = useAtom(isHostAtom);
	const [videoMode, setVideoMode] = useAtom(videoModeAtom);
	const openSongMenu = useSongMenu();
	const ref = useRef<HTMLImageElement>(null);

	const currentPlaylistIdArray = [...Object.keys(currentPlaylist)];

	const currentMediaIndex = currentMedia && currentPlaylistIdArray.indexOf(currentMedia.id);
	const [upNext] = useAtom(upNextAtom);
	// Past the end of the playlist, Next carries on into the suggestions.
	const hasNext =
		!!currentPlaylistIdArray[currentMediaIndex! + 1] || upNext.some((media) => !currentPlaylist[media.id]);

	const handleVolumeChange = (value: number) => {
		setMediaControls({
			...(mediaControls ?? defaultMediaControls),
			isMuted: false,
			volume: value / 100
		});
	};

	// When the bar itself (not the window: the side panel takes room too) is too narrow for the extra buttons, they
	// move into one menu. The volume slider shrinks first, so they stay visible for as long as they fit.
	const [barWidth, setBarWidth] = useState(0);
	const observerRef = useRef<ResizeObserver | null>(null);
	// A callback ref: the bar only exists while a song is loaded, and this follows it whenever it appears.
	const barRef = useCallback((bar: HTMLDivElement | null) => {
		observerRef.current?.disconnect();
		observerRef.current = null;
		if (!bar) return;
		const observer = new ResizeObserver(([entry]) => entry && setBarWidth(Math.round(entry.contentRect.width)));
		observer.observe(bar);
		observerRef.current = observer;
	}, []);
	const isRoomy = barWidth >= 860;
	const volumeWidth = barWidth >= 1040 ? '200px' : '110px';
	const isPhone = useBreakpointValue({ base: true, sm: false });
	const isTight = useBreakpointValue({ base: false, sm: true, md: false });

	const toggleLoop = () =>
		setMediaControls({ ...(mediaControls ?? defaultMediaControls), isLooping: !mediaControls?.isLooping });
	const toggleMute = () =>
		setMediaControls({ ...(mediaControls ?? defaultMediaControls), isMuted: !mediaControls?.isMuted });
	const download = () => {
		if (!currentMedia) return;
		const url = api.getDownloadURL(currentMedia.id, `${currentMedia.artist.name} - ${currentMedia.name}`);
		if (typeof window !== 'undefined' && window.discordSDK) {
			window.discordSDK.commands.openExternalLink({ url });
		} else {
			open(url);
		}
	};

	const volumeSlider = (
		<Slider
			aria-label='volume'
			colorScheme='gray'
			onChange={handleVolumeChange}
			value={mediaControls?.isMuted ? 0 : (mediaControls?.volume ?? 1) * 100}
			focusThumbOnChange={false}
		>
			<SliderTrack>
				<SliderFilledTrack />
			</SliderTrack>
			<SliderThumb />
		</Slider>
	);
	const volumeIcon = mediaControls?.isMuted ? <MdVolumeOff fontSize='22px' /> : <MdVolumeUp fontSize='22px' />;

	const moreMenu = (
		<Menu placement='top-end' isLazy>
			<MenuButton as={IconButton} icon={<MdMoreVert fontSize='24px' />} aria-label='More' flexShrink={0} />
			<Portal>
				<MenuList bg='#1c1c1cf2' color='#fff' borderColor='#FFFFFF1A' minW='220px' zIndex={20}>
					<Flex align='center' gap='14px' px='12px' pt='4px' pb='8px'>
						<IconButton size='sm' variant='ghost' icon={volumeIcon} aria-label='Mute' onClick={toggleMute} />
						{volumeSlider}
					</Flex>
					<MenuItem
						bg='transparent'
						_hover={{ bg: '#FFFFFF14' }}
						_focus={{ bg: '#FFFFFF14' }}
						icon={mediaControls?.isLooping ? <MdRepeatOn fontSize='20px' /> : <MdRepeat fontSize='20px' />}
						isDisabled={!isHost}
						onClick={toggleLoop}
					>
						{mediaControls?.isLooping ? 'Stop repeating' : 'Repeat song'}
					</MenuItem>
					<MenuItem
						bg='transparent'
						_hover={{ bg: '#FFFFFF14' }}
						_focus={{ bg: '#FFFFFF14' }}
						icon={<MdOndemandVideo fontSize='20px' />}
						onClick={() => setVideoMode((on) => !on)}
					>
						{videoMode ? 'Hide video' : 'Show video'}
					</MenuItem>
					<MenuItem
						bg='transparent'
						_hover={{ bg: '#FFFFFF14' }}
						_focus={{ bg: '#FFFFFF14' }}
						icon={<MdDownload fontSize='20px' />}
						onClick={download}
					>
						Download
					</MenuItem>
				</MenuList>
			</Portal>
		</Menu>
	);

	// Closing the player stays one click away at every size.
	const closeButton = (
		<IconButton
			icon={<MdClose fontSize='24px' />}
			aria-label='Close'
			onClick={() => setCurrentMedia(null)}
			isDisabled={!isHost}
			flexShrink={0}
		/>
	);

	const loopButton = (
		<IconButton
			icon={mediaControls?.isLooping ? <MdRepeatOn fontSize='24px' /> : <MdRepeat fontSize='24px' />}
			aria-label='Toggle Loop'
			aria-pressed={!!mediaControls?.isLooping}
			onClick={toggleLoop}
			isDisabled={!isHost}
		/>
	);

	return (
		<AnimatePresence mode='popLayout'>
			{currentMedia && (
				<Box
					as={motion.div}
					w='100%'
					p={discordActivityStatus.isOverlay ? '15px' : '20px'}
					pt='0px'
					initial={{ y: 10, opacity: 0 }}
					animate={{ y: 0, opacity: 1 }}
					exit={{ y: 10, opacity: 0 }}
				>
					<Flex w='100%' h='100%' direction='column' gap='10px'>
						{discordActivityStatus.isOverlay && (
							<Box pb='0px'>
								<FullLogoIcon width='auto' height='22px' color='#FFFFFF' />
							</Box>
						)}
						<MediaPlayer />
						<Flex
							ref={barRef}
							w='100%'
							bg='#FFFFFF10'
							borderRadius='10px'
							p='10px'
							pr={{ base: '20px', sm: '10px', xl: '20px' }}
							gap={{ base: '20px', sm: '10px', md: '16px', xl: '20px' }}
							zIndex={2}
							alignItems='center'
							backdropFilter='blur(5px)'
							direction={['column', 'row']}
						>
							<AnimatePresence mode='wait'>
								<Flex
									w={discordActivityStatus.isOverlay ? '100%' : undefined}
									key={currentMedia.id}
									onContextMenu={(e: React.MouseEvent) => openSongMenu(e, currentMedia)}
									maxW={discordActivityStatus.isOverlay ? undefined : { base: '100%', md: '36%', xl: '32%' }}
									flex={{ base: undefined, sm: 1, md: 'initial' }}
									minW={0}
									as={motion.div}
									gap='12px'
									alignItems='center'
									initial={{ y: -10, opacity: 0 }}
									animate={{ y: 0, opacity: 1 }}
									exit={{ y: 10, opacity: 0 }}
								>
									<Image
										ref={ref}
										width={60}
										height={60}
										src={getImageUrl(currentMedia.thumbnail ?? '')}
										alt=' '
										objectFit='cover'
										// A little smaller where the row is tight, to leave the title room.
										style={{
											borderRadius: '5px',
											width: isTight ? '48px' : '60px',
											height: isTight ? '48px' : '60px',
											objectFit: 'cover',
											flexShrink: 0
										}}
										referrerPolicy='no-referrer'
										unoptimized
									/>
									<Flex gap='4px' direction='column' minW={0}>
										<Heading
											size={discordActivityStatus.isOverlay ? 'xs' : isTight ? 'sm' : 'md'}
											noOfLines={isTight ? 1 : 2}
										>
											{currentMedia.name}
										</Heading>
										<Text fontSize={discordActivityStatus.isOverlay || isTight ? 'sm' : undefined} noOfLines={1}>
											{currentMedia.album && (
												<>
													<EntityLink id={currentMedia.album.id}>{currentMedia.album.name}</EntityLink>
													{' - '}
												</>
											)}
											<EntityLink id={currentMedia.artist.id ?? ''}>{currentMedia.artist.name}</EntityLink>
										</Text>
									</Flex>
									{discordActivityStatus.isOverlay && <Spacer />}
								</Flex>
							</AnimatePresence>
							{!discordActivityStatus.isOverlay && (
								<Flex
									gap={{ base: '10px', sm: '6px', md: '10px' }}
									w={{ base: '100%', sm: 'auto', md: '100%' }}
									flexShrink={0}
									position={{ base: 'relative', md: 'absolute' }}
									// From 768px the row spans the whole bar to centre the buttons, so it must not swallow
									// clicks meant for the song info (artist and album links) underneath it.
									pointerEvents={{ base: 'auto', md: 'none' }}
									sx={{ '& > button': { pointerEvents: 'auto' } }}
									alignItems='center'
								>
									{!isTight && <Spacer />}

									{isPhone && moreMenu}
									<IconButton
										size={isTight ? 'sm' : 'md'}
										icon={<MdSkipPrevious fontSize='24px' />}
										aria-label='Previous'
										isDisabled={!isHost || !currentPlaylistIdArray[currentMediaIndex! - 1]}
										onClick={() => {
											const prevId = currentPlaylistIdArray[currentMediaIndex! - 1];
											if (prevId) {
												const prevMedia = currentPlaylist[prevId];
												if (prevMedia) setCurrentMedia(prevMedia);
											}
										}}
									/>
									<IconButton
										icon={
											mediaControls?.isPlaying || mediaControls?.isLoading ? (
												<MdPause fontSize='26px' />
											) : (
												<MdPlayArrow fontSize='26px' />
											)
										}
										size={isTight ? 'md' : 'lg'}
										isDisabled={!isHost || mediaControls?.isLoading}
										isLoading={!!mediaControls?.isLoading}
										onClick={() =>
											setMediaControls({
												...(mediaControls ?? defaultMediaControls),
												isPlaying: !mediaControls?.isPlaying
											})
										}
										aria-label='Play'
									/>
									<IconButton
										size={isTight ? 'sm' : 'md'}
										icon={<MdSkipNext fontSize='24px' />}
										aria-label='Next'
										isDisabled={!isHost || !hasNext}
										// The player knows what comes next; the same path as the keyboard's next key.
										onClick={() => window.dispatchEvent(new CustomEvent('harmony-command', { detail: 'next' }))}
									/>
									{isPhone && closeButton}
									{!isTight && <Spacer />}
								</Flex>
							)}
							{!isPhone && (
								<>
									{!isTight && <Spacer />}
									<AnimatePresence>
										{mediaControls?.isBuffering && !mediaControls.isLoading && isRoomy && (
											<Box as={motion.div} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
												<Spinner size='md' borderWidth='3px' />
											</Box>
										)}
									</AnimatePresence>
									{/* Above the centred button row, which spans the whole bar. */}
									<Flex gap='10px' alignItems='center' position='relative' flexShrink={0}>
										{isRoomy ? (
											<>
												<Flex w={volumeWidth} gap='20px' flexShrink={0}>
													{volumeSlider}
													<IconButton icon={volumeIcon} onClick={toggleMute} aria-label='Volume' />
												</Flex>
												<IconButton
													icon={<MdOndemandVideo fontSize='24px' />}
													aria-label={videoMode ? 'Hide video' : 'Show video'}
													aria-pressed={videoMode}
													bg={videoMode ? 'whiteAlpha.400' : undefined}
													onClick={() => setVideoMode((on) => !on)}
												/>
												{loopButton}
												<IconButton icon={<MdDownload fontSize='24px' />} aria-label='Download' onClick={download} />
												{closeButton}
											</>
										) : (
											<>
												{moreMenu}
												{closeButton}
											</>
										)}
									</Flex>
								</>
							)}
						</Flex>
					</Flex>
				</Box>
			)}
		</AnimatePresence>
	);
});
