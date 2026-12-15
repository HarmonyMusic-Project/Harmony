import {
	Box,
	Flex,
	Heading,
	Hide,
	IconButton,
	Slider,
	SliderFilledTrack,
	SliderThumb,
	Show,
	SliderTrack,
	Spacer,
	Spinner,
	Text
} from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtom } from 'jotai';
import Image from '../general/FadeImage';
import { memo, useEffect, useRef } from 'react';
import {
	MdClose,
	MdDownload,
	MdPause,
	MdPlayArrow,
	MdRepeat,
	MdRepeatOn,
	MdSkipNext,
	MdSkipPrevious,
	MdVolumeOff,
	MdVolumeUp
} from 'react-icons/md';
import { api, getImageUrl } from 'src/util/api';
import { EntityLink } from '../pages/EntityLinks';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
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
	const ref = useRef<HTMLImageElement>(null);

	const currentPlaylistIdArray = [...Object.keys(currentPlaylist)];

	const currentMediaIndex = currentMedia && currentPlaylistIdArray.indexOf(currentMedia.id);

	const handleVolumeChange = (value: number) => {
		setMediaControls({
			...(mediaControls ?? defaultMediaControls),
			isMuted: false,
			volume: value / 100
		});
	};

	const loopButton = (
		<IconButton
			icon={mediaControls?.isLooping ? <MdRepeatOn fontSize='24px' /> : <MdRepeat fontSize='24px' />}
			aria-label='Toggle Loop'
			aria-pressed={!!mediaControls?.isLooping}
			onClick={() =>
				setMediaControls({
					...(mediaControls ?? defaultMediaControls),
					isLooping: !mediaControls?.isLooping
				})
			}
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
							w='100%'
							bg='#FFFFFF10'
							borderRadius='10px'
							p='10px'
							pr='20px'
							gap='20px'
							zIndex={2}
							alignItems='center'
							backdropFilter='blur(5px)'
							direction={['column', 'column', 'row']}
						>
							<AnimatePresence mode='wait'>
								<Flex
									w={discordActivityStatus.isOverlay ? '100%' : undefined}
									key={currentMedia.id}
									maxW={discordActivityStatus.isOverlay ? undefined : { base: '100%', md: '32%' }}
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
										style={{
											borderRadius: '5px'
										}}
										referrerPolicy='no-referrer'
										unoptimized
									/>
									<Flex gap='4px' direction='column' minW={0}>
										<Heading size={discordActivityStatus.isOverlay ? 'xs' : 'md'} noOfLines={2}>
											{currentMedia.name}
										</Heading>
										<Text fontSize={discordActivityStatus.isOverlay ? 'sm' : undefined} noOfLines={1}>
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
									gap='10px'
									w='100%'
									position={['relative', 'relative', 'absolute']}
									// The row spans the whole bar to centre the buttons, so it must not swallow clicks
									// meant for the song info (artist and album links) underneath it.
									pointerEvents={['auto', 'auto', 'none']}
									sx={{ '& > button': { pointerEvents: 'auto' } }}
									alignItems='center'
								>
									<Spacer />

									<Show below='sm'>{loopButton}</Show>
									<IconButton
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
										size='lg'
										isDisabled={!isHost || mediaControls?.isLoading}
										onClick={() =>
											setMediaControls({
												...(mediaControls ?? defaultMediaControls),
												isPlaying: !mediaControls?.isPlaying
											})
										}
										aria-label='Play'
									/>
									<IconButton
										icon={<MdSkipNext fontSize='24px' />}
										aria-label='Next'
										isDisabled={!isHost || !currentPlaylistIdArray[currentMediaIndex! + 1]}
										onClick={() => {
											const nextId = currentPlaylistIdArray[currentMediaIndex! + 1];
											if (nextId) {
												const nextMedia = currentPlaylist[nextId];
												if (nextMedia) setCurrentMedia(nextMedia);
											}
										}}
									/>
									<Show below='sm'>
										<IconButton
											icon={<MdClose fontSize='24px' />}
											aria-label='Close'
											onClick={() => setCurrentMedia(null)}
											isDisabled={!isHost}
										/>
									</Show>
									<Spacer />
								</Flex>
							)}
							<Hide below='sm'>
								<Spacer />
								<AnimatePresence>
									{mediaControls?.isBuffering && (
										<Box
											as={motion.div}
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0 }}
										>
											<Spinner size='md' borderWidth='3px' />
										</Box>
									)}
								</AnimatePresence>
								<Flex gap='10px' alignItems='center'>
									<Flex w={{ base: 'auto', lg: '200px' }} gap='20px'>
										<Slider
											aria-label='volume'
											display={{ base: 'none', lg: 'block' }}
											colorScheme='gray'
											defaultValue={(mediaControls?.volume ?? 100) * 100}
											onChange={handleVolumeChange}
											value={mediaControls?.isMuted ? 0 : (mediaControls?.volume ?? 100) * 100}
										>
											<SliderTrack>
												<SliderFilledTrack />
											</SliderTrack>
											<SliderThumb />
										</Slider>
										<IconButton
											icon={
												mediaControls?.isMuted ? (
													<MdVolumeOff fontSize='24px' />
												) : (
													<MdVolumeUp fontSize='24px' />
												)
											}
											onClick={() =>
												setMediaControls({
													...(mediaControls ?? defaultMediaControls),
													isMuted: !mediaControls?.isMuted
												})
											}
											aria-label='Volume'
										/>
									</Flex>
									{loopButton}
									<IconButton
										icon={<MdDownload fontSize='24px' />}
										aria-label='Download'
										onClick={() => {
										const filename = `${currentMedia.artist.name} - ${currentMedia.name}`;
										const url = api.getDownloadURL(currentMedia.id, filename);
										if (typeof window !== 'undefined' && window.discordSDK) {
											window.discordSDK.commands.openExternalLink({ url });
										} else {
											open(url);
										}
									}}
									/>
									<IconButton
										icon={<MdClose fontSize='24px' />}
										aria-label='Close'
										onClick={() => setCurrentMedia(null)}
										isDisabled={!isHost}
									/>
								</Flex>
							</Hide>
						</Flex>
					</Flex>
				</Box>
			)}
		</AnimatePresence>
	);
});
