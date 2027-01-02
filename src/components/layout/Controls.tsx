import {
	Box,
	Flex,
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
	useBreakpointValue
} from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { EASE_OUT, menuMotion } from '../../util/motion';
import IconSwap from '../general/IconSwap';
import { downloadAtom } from '../../atoms/DownloadAtom';
import { saveToPlaylistAtom } from '../../atoms/SaveToPlaylistAtom';
import { useSongRating } from '../../hooks/useSongRating';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
	MdClose,
	MdDownload,
	MdFullscreen,
	MdMoreVert,
	MdMultipleStop,
	MdOndemandVideo,
	MdPictureInPictureAlt,
	MdPause,
	MdPlayArrow,
	MdPlaylistAdd,
	MdRepeat,
	MdRepeatOn,
	MdSkipNext,
	MdSkipPrevious,
	MdThumbDown,
	MdThumbDownOffAlt,
	MdThumbUp,
	MdThumbUpOffAlt,
} from 'react-icons/md';
import { useMiniPlayer } from '../../hooks/useMiniPlayer';
import VolumeIcon from '../general/VolumeIcon';
import { useSongMenu } from '../../hooks/useSongMenu';
import { isDiscord } from '../../util/discord';
import type { Song } from '../../types/content/Song';
import { isLocalId } from '../../util/localFiles';
import { canFade } from '../../util/automix';
import { menuSurface } from '../../util/surface';
import { automixAtom } from '../../atoms/AutomixAtom';
import { automixOnAtom } from '../../atoms/AutomixOnAtom';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { upNextAtom } from '../../atoms/UpNextAtom';
import { videoModeAtom } from '../../atoms/VideoModeAtom';
import { visualizerModeAtom } from '../../atoms/VisualizerModeAtom';
import { fullscreenPlayerAtom } from '../../atoms/LyricsStyleAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { defaultMediaControls, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { canControlAtom, isHostAtom, sendControl } from '../general/AppFlow';
import MediaPlayer from '../general/MediaPlayer';
import NowPlaying from './NowPlaying';
import FullLogoIcon from '../icons/FullLogoIcon';

/** The Automix icon, with a slash across it while Automix is disabled. */
function AutomixIcon({ size, off }: Readonly<{ size: number; off: boolean }>) {
	return (
		<Box as='span' position='relative' display='inline-flex' boxSize={`${size}px`}>
			<MdMultipleStop fontSize={`${size}px`} />
			{off && (
				<svg
					viewBox='0 0 24 24'
					width={size}
					height={size}
					aria-hidden
					style={{ position: 'absolute', inset: 0, filter: 'drop-shadow(0 0 1.5px #000000AA)' }}
				>
					<line x1='3.5' y1='3.5' x2='20.5' y2='20.5' stroke='currentColor' strokeWidth='2.2' strokeLinecap='round' />
				</svg>
			)}
		</Box>
	);
}

export default memo(function Controls() {
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	const [currentMedia, setCurrentMedia] = useAtom(currentMediaAtom);
	const [discordActivityStatus] = useAtom(discordActivityStatusAtom);
	const [mediaControls, setMediaControls] = useAtom(mediaControlsAtom);
	const [isHost] = useAtom(isHostAtom);
	// The host, or a guest the host gave control to: their buttons work the host's player.
	const canControl = useAtomValue(canControlAtom);
	const command = (detail: string) => window.dispatchEvent(new CustomEvent('harmony-command', { detail }));
	const [videoMode, setVideoMode] = useAtom(videoModeAtom);
	const setVisualizerMode = useSetAtom(visualizerModeAtom);
	const setFullscreenPlayer = useSetAtom(fullscreenPlayerAtom);
	// Video and the visualizer both take the place of the pages, so only one is on at a time.
	const toggleVideo = () => {
		setVisualizerMode(false);
		setVideoMode((on) => !on);
	};
	const toggleVisualizer = () => {
		setVideoMode(false);
		setVisualizerMode((on) => !on);
	};
	const openSongMenu = useSongMenu();
	const mini = useMiniPlayer();
	const setAutomix = useSetAtom(automixAtom);
	// The account's like of this song, and saving it to a playlist: only offered where there is an account to do it as.
	const like = useSongRating(currentMedia?.id);
	// A file from this device has no video and no download: it already is one. Discord can't save files.
	const isLocal = isLocalId(currentMedia?.id);
	const canDownload = !isLocal && !isDiscord();
	// A video file has a picture to show; any other file from this device has none.
	const hasVideo = !isLocal || !!(currentMedia as Song | null)?.video;
	const setSaving = useSetAtom(saveToPlaylistAtom);
	// What is on: the host's own choice, or, in a session, the host's. Only the host changes it.
	const automix = useAtomValue(automixOnAtom);
	// Decided on the device: an iPhone can't fade (its pages can't set the volume), so it isn't offered there.
	const [canAutomix, setCanAutomix] = useState(false);
	useEffect(() => setCanAutomix(canFade()), []);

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
	// They have half the bar, less half of the play buttons in its middle and a gap to them. Full screen, repeat and
	// close are always there; the others come and go.
	const extraButtons = [true, true, true, like.available, hasVideo, mini.supported, canAutomix, canDownload].filter(Boolean).length;
	// What is left is for the volume, with its button.
	const extraRoom = barWidth / 2 - 110 - extraButtons * 45;
	const isRoomy = extraRoom >= 110;
	const volumeWidth = `${Math.min(200, Math.floor(extraRoom))}px`;
	const isPhone = useBreakpointValue({ base: true, sm: false });
	const isTight = useBreakpointValue({ base: false, sm: true, md: false });

	const toggleLoop = () => {
		if (!isHost) return sendControl({ type: 'loop', value: !mediaControls?.isLooping });
		setMediaControls({ ...(mediaControls ?? defaultMediaControls), isLooping: !mediaControls?.isLooping });
	};
	const toggleAutomix = () => (isHost ? setAutomix(!automix) : sendControl({ type: 'automix', value: !automix }));
	const toggleMute = () =>
		setMediaControls({ ...(mediaControls ?? defaultMediaControls), isMuted: !mediaControls?.isMuted });
	const setDownloading = useSetAtom(downloadAtom);
	const download = () => {
		if (currentMedia) setDownloading(currentMedia);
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
	const volumeIcon = <VolumeIcon volume={mediaControls?.volume ?? 1} muted={!!mediaControls?.isMuted} fontSize='22px' />;

	const moreMenu = (
		<Menu placement='top-end' isLazy>
			<MenuButton as={IconButton} variant='ghost' icon={<MdMoreVert fontSize='24px' />} aria-label='More' flexShrink={0} />
			<Portal>
				<MenuList {...menuSurface} motionProps={menuMotion} minW='220px' zIndex={20}>
					<Flex align='center' gap='14px' pl='12px' pr='22px' pt='4px' pb='8px'>
						<IconButton size='sm' variant='ghost' icon={volumeIcon} aria-label='Mute' onClick={toggleMute} />
						{volumeSlider}
					</Flex>
					<MenuItem
						bg='transparent'
						_hover={{ bg: '#FFFFFF14' }}
						_focus={{ bg: '#FFFFFF14' }}
						icon={mediaControls?.isLooping ? <MdRepeatOn fontSize='20px' /> : <MdRepeat fontSize='20px' />}
						isDisabled={!canControl}
						onClick={toggleLoop}
					>
						{mediaControls?.isLooping ? 'Stop repeating' : 'Repeat song'}
					</MenuItem>
					{hasVideo && (
						<MenuItem
							bg='transparent'
							_hover={{ bg: '#FFFFFF14' }}
							_focus={{ bg: '#FFFFFF14' }}
							icon={<MdOndemandVideo fontSize='20px' />}
							onClick={toggleVideo}
						>
							{videoMode ? 'Hide video' : 'Show video'}
						</MenuItem>
					)}
<MenuItem bg='transparent' _hover={{ bg: '#FFFFFF14' }} _focus={{ bg: '#FFFFFF14' }} icon={<MdFullscreen fontSize='20px' />} onClick={() => setFullscreenPlayer(true)}>Full screen player</MenuItem>
{mini.supported && (
<MenuItem bg='transparent' _hover={{ bg: '#FFFFFF14' }} _focus={{ bg: '#FFFFFF14' }} icon={<MdPictureInPictureAlt fontSize='20px' />} onClick={() => void mini.toggle()}>{mini.isOpen ? 'Close miniplayer' : 'Open miniplayer'}</MenuItem>
)}
					{canAutomix && (
						<MenuItem
							bg='transparent'
							_hover={{ bg: '#FFFFFF14' }}
							_focus={{ bg: '#FFFFFF14' }}
							icon={<AutomixIcon size={20} off={!automix} />}
							isDisabled={!canControl}
							onClick={toggleAutomix}
						>
							{canControl ? (automix ? 'Disable Automix' : 'Enable Automix') : automix ? 'Automix is on (the host decides)' : 'Automix is off (the host decides)'}
						</MenuItem>
					)}
					{like.available && currentMedia && (
						<>
							<MenuItem
								bg='transparent'
								_hover={{ bg: '#FFFFFF14' }}
								_focus={{ bg: '#FFFFFF14' }}
								icon={like.rating === 'LIKE' ? <MdThumbUp fontSize='20px' /> : <MdThumbUpOffAlt fontSize='20px' />}
								onClick={() => void like.toggleLike()}
							>
								{like.rating === 'LIKE' ? 'Remove from Liked songs' : 'Add to Liked songs'}
							</MenuItem>
							<MenuItem
								bg='transparent'
								_hover={{ bg: '#FFFFFF14' }}
								_focus={{ bg: '#FFFFFF14' }}
								icon={like.rating === 'DISLIKE' ? <MdThumbDown fontSize='20px' /> : <MdThumbDownOffAlt fontSize='20px' />}
								onClick={() => void like.toggleDislike()}
							>
								{like.rating === 'DISLIKE' ? 'Remove dislike' : 'Dislike'}
							</MenuItem>
							<MenuItem
								bg='transparent'
								_hover={{ bg: '#FFFFFF14' }}
								_focus={{ bg: '#FFFFFF14' }}
								icon={<MdPlaylistAdd fontSize='20px' />}
								onClick={() => setSaving([currentMedia])}
							>
								Save to playlist
							</MenuItem>
						</>
					)}
					{canDownload && (
						<MenuItem
							bg='transparent'
							_hover={{ bg: '#FFFFFF14' }}
							_focus={{ bg: '#FFFFFF14' }}
							icon={<MdDownload fontSize='20px' />}
							onClick={download}
						>
							Download
						</MenuItem>
					)}
				</MenuList>
			</Portal>
		</Menu>
	);

	// Like and dislike sit beside the song's name, on the bar's left. In a narrower bar they are in the 3-dots menu instead.
	const ratingButtons =
		like.available && currentMedia && isRoomy && !isPhone && !discordActivityStatus.isOverlay ? (
			<Flex flexShrink={0} gap='0px'>
				<IconButton
					variant='ghost'
					icon={<IconSwap name={like.rating === 'LIKE' ? 'on' : 'off'}>{like.rating === 'LIKE' ? <MdThumbUp fontSize='22px' /> : <MdThumbUpOffAlt fontSize='22px' />}</IconSwap>}
					aria-label={like.failed ? "Couldn't update. Try again" : like.rating === 'LIKE' ? 'Remove from Liked songs' : 'Add to Liked songs'}
					title={like.failed ? "Couldn't update. Try again" : undefined}
					color={like.failed ? 'red.300' : undefined}
					aria-pressed={like.rating === 'LIKE'}
					onClick={() => void like.toggleLike()}
				/>
				<IconButton
					variant='ghost'
					icon={<IconSwap name={like.rating === 'DISLIKE' ? 'on' : 'off'}>{like.rating === 'DISLIKE' ? <MdThumbDown fontSize='22px' /> : <MdThumbDownOffAlt fontSize='22px' />}</IconSwap>}
					aria-label={like.failed ? "Couldn't update. Try again" : like.rating === 'DISLIKE' ? 'Remove dislike' : 'Dislike'}
					title={like.failed ? "Couldn't update. Try again" : undefined}
					color={like.failed ? 'red.300' : undefined}
					aria-pressed={like.rating === 'DISLIKE'}
					onClick={() => void like.toggleDislike()}
				/>
			</Flex>
		) : undefined;

	// Closing the player stays one click away at every size.
	const closeButton = (
		<IconButton
			variant='ghost'
			icon={<MdClose fontSize='24px' />}
			aria-label='Close'
			onClick={() => setCurrentMedia(null)}
			isDisabled={!isHost}
			flexShrink={0}
		/>
	);

	const loopButton = (
		<IconButton
			variant='ghost'
			icon={<IconSwap name={mediaControls?.isLooping ? 'on' : 'off'}>{mediaControls?.isLooping ? <MdRepeatOn fontSize='24px' /> : <MdRepeat fontSize='24px' />}</IconSwap>}
			aria-label='Toggle Loop'
			aria-pressed={!!mediaControls?.isLooping}
			onClick={toggleLoop}
			isDisabled={!canControl}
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
					initial={{ y: 24, opacity: 0 }}
					animate={{ y: 0, opacity: 1, transition: { duration: 0.4, ease: EASE_OUT } }}
					exit={{ y: 16, opacity: 0, transition: { duration: 0.16, ease: 'easeIn' } }}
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
							position='relative'
							isolation='isolate'
							alignItems='center'
							direction={['column', 'row']}
						>
							<NowPlaying
								media={currentMedia}
								isOverlay={discordActivityStatus.isOverlay}
								isTight={!!isTight}
								onContextMenu={(e: React.MouseEvent) => openSongMenu(e, currentMedia)}
								actions={ratingButtons}
								onOpenVisualizer={toggleVisualizer}
							/>
							{!discordActivityStatus.isOverlay && (
								<Flex
									gap={{ base: '10px', sm: '6px', md: '10px' }}
									w={{ base: '100%', sm: 'auto', md: '100%' }}
									flexShrink={0}
									position={{ base: 'relative', md: 'absolute' }}
									// From the bar's own edge, not from inside its padding, which put the buttons off its middle.
									left={{ md: 0 }}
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
										isDisabled={!canControl || !currentPlaylistIdArray[currentMediaIndex! - 1]}
										// The player knows what came before; the same path as the keyboard's previous key.
										onClick={() => command('previous')}
									/>
									<IconButton
										icon={
											<IconSwap name={mediaControls?.isPlaying || mediaControls?.isLoading ? 'pause' : 'play'}>
												{mediaControls?.isPlaying || mediaControls?.isLoading ? <MdPause fontSize='26px' /> : <MdPlayArrow fontSize='26px' />}
											</IconSwap>
										}
										size={isTight ? 'md' : 'lg'}
										isDisabled={!canControl || mediaControls?.isLoading}
										isLoading={!!mediaControls?.isLoading}
										onClick={() => command('play-pause')}
										aria-label='Play'
									/>
									<IconButton
										size={isTight ? 'sm' : 'md'}
										icon={<MdSkipNext fontSize='24px' />}
										aria-label='Next'
										isDisabled={!canControl || !hasNext}
										// The player knows what comes next; the same path as the keyboard's next key.
										onClick={() => command('next')}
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
									<Flex gap='5px' alignItems='center' position='relative' flexShrink={0}>
										{isRoomy ? (
											<>
												<Flex w={volumeWidth} gap='20px' flexShrink={0}>
													{volumeSlider}
													<IconButton variant='ghost' icon={volumeIcon} onClick={toggleMute} aria-label='Volume' />
												</Flex>
												{like.available && currentMedia && (
													<>
														<IconButton
															variant='ghost'
															icon={<MdPlaylistAdd fontSize='24px' />}
															aria-label='Save to playlist'
															onClick={() => setSaving([currentMedia])}
														/>
													</>
												)}
												{hasVideo && (
													<IconButton
														variant='ghost'
														icon={<MdOndemandVideo fontSize='24px' />}
														aria-label={videoMode ? 'Hide video' : 'Show video'}
														aria-pressed={videoMode}
														bg={videoMode ? 'whiteAlpha.400' : undefined}
														onClick={toggleVideo}
													/>
												)}
<IconButton variant='ghost' icon={<MdFullscreen fontSize='24px' />} aria-label='Full screen player' onClick={() => setFullscreenPlayer(true)} />
{mini.supported && (
<IconButton variant='ghost' icon={<MdPictureInPictureAlt fontSize='24px' />} aria-label={mini.isOpen ? 'Close miniplayer' : 'Open miniplayer'} aria-pressed={mini.isOpen} bg={mini.isOpen ? 'whiteAlpha.400' : undefined} onClick={() => void mini.toggle()} />
)}
												{canAutomix && (
													<IconButton
														variant='ghost'
														icon={<AutomixIcon size={24} off={!automix} />}
														aria-label={canControl ? 'Disable Automix' : automix ? 'Automix is on (the host decides)' : 'Automix is off (the host decides)'}
														title={canControl ? 'Disable Automix' : 'Only the host can change Automix'}
														isDisabled={!canControl}
														aria-pressed={!automix}
														// Lit when Automix is disabled, since it is on unless this is switched on.
														bg={automix ? undefined : 'whiteAlpha.400'}
														onClick={toggleAutomix}
													/>
												)}
												{loopButton}
												{canDownload && <IconButton variant='ghost' icon={<MdDownload fontSize='24px' />} aria-label='Download' onClick={download} />}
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
