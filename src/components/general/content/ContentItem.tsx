import { Box, Center, Fade, Flex, Heading, IconButton, Spacer, Spinner, Text } from '@chakra-ui/react';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { AnimatePresence, motion } from 'framer-motion';
import { atom, useAtomValue, useStore } from 'jotai';
import Image from '../FadeImage';
import { memo, useMemo, useState } from 'react';
import { MdClose, MdPauseCircle, MdPlayCircle, MdPlaylistAdd, MdPlaylistAddCheck } from 'react-icons/md';
import { currentMediaAtom } from '../../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../../atoms/CurrentPlaylistAtom';
import { defaultMediaControls, mediaControlsAtom } from '../../../atoms/MediaControlAtom';
import type { SearchResult } from '../../../types/SearchResult';
import { ContentType } from '../../../types/content/ContentType';
import type { Media } from '../../../types/content/Media';
import { api, getImageUrl, sizedImage } from '../../../util/api';
import { fillDuration } from '../../../util/fillDuration';
import { isLocalId } from '../../../util/localFiles';
import formatDuration from '../../../util/formatDuration';
import { useNav } from '../../../hooks/useNav';
import { useEntityMenu } from '../../../hooks/useEntityMenu';
import { useSongMenu } from '../../../hooks/useSongMenu';
import { EntityLink } from '../../pages/EntityLinks';
import { useQueueActions } from '../../../hooks/useQueueActions';
import { canControlAtom, canQueueAtom, isHostAtom, sendControl } from '../AppFlow';
import LocalBadge from './LocalBadge';
import SoundWave, { coverTreatment } from './SoundWave';

// Lists hold many rows, so a row follows only what it shows about the player, not every change to it.
export default memo(function ContentItem({
	item,
	onRemove,
	plainLinks = false
}: Readonly<{
	item: SearchResult;
	/** Shows a button inside the row that takes it out of its list (Up Next). */
	onRemove?: () => void;
	/** Artist and album names are only text, not links (the queue: they are reached from the song's menu). */
	plainLinks?: boolean;
}>) {
	// A function, not a component: a component made here would be a new one on every render.
	const name = (id: string, text: string) => (plainLinks ? text : <EntityLink id={id}>{text}</EntityLink>);
	const [isHovering, setIsHovering] = useState(false);
	const isMobile = useIsMobile();
	const store = useStore();
	// What this row's song is doing: null when it isn't the current one.
	const playbackAtom = useMemo(
		() =>
			atom((get) => {
				if (get(currentMediaAtom)?.id !== item.id) return null;
				const controls = get(mediaControlsAtom);
				return controls?.isPlaying ? 'playing' : controls?.isLoading ? 'loading' : 'paused';
			}),
		[item.id]
	);
	const onPlaylistAtom = useMemo(() => atom((get) => !!get(currentPlaylistAtom)[item.id]), [item.id]);
	const playback = useAtomValue(playbackAtom);
	const { openAlbum, openArtist, openPlaylist } = useNav();
	const [isProcessing, setIsProcessing] = useState(false);
	const isHost = useAtomValue(isHostAtom);
	// In a session: a guest given control plays songs on the host's player; one who can add songs queues them.
	const canControl = useAtomValue(canControlAtom);
	const canQueue = useAtomValue(canQueueAtom);
	const actions = useQueueActions();
	const openMenu = useSongMenu();
	const openEntityMenu = useEntityMenu();

	const isCurrentMedia = playback !== null;
	const isOnCurrentPlaylist = useAtomValue(onPlaylistAtom);
	// Pointing at the row swaps the wave for the pause button.
	// While it loads the wave is a spinner, which stays even under the pointer that just clicked.
	const showWave = isCurrentMedia && (!isHovering || playback === 'loading');
	// The play or pause button that takes the wave's place. The cover is blurred and dimmed the same way as under the
	// wave (not by a layer over it, which left a light rim), so pausing doesn't change how the cover looks.
	// On a touch screen the other lists show it on every row, as there is no pointer to bring it up; the queue's rows are
	// many and close together, so it only shows there for the one pointed at.
	const showButton = (isHovering || (isMobile && !plainLinks)) && !showWave;

	let specificDetails = null;

	switch (item.type) {
		case ContentType.Song:
			specificDetails = (
				<Text fontSize='sm' noOfLines={plainLinks ? 1 : undefined}>
					{name(item.artist.id ?? '', item.artist.name)}
					{item.album?.name && (
						<>
							{' - '}
							{name(item.album.id, item.album.name)}
							</>
							)}
							{isLocalId(item.id) && <LocalBadge ml='8px' verticalAlign='middle' />}
							</Text>
			);
			break;
		case ContentType.Video:
			specificDetails = (
				<Text fontSize='sm' noOfLines={plainLinks ? 1 : undefined}>
					{name(item.artist.id ?? '', item.artist.name)}
					{item.duration > 0 && ` - ${formatDuration(item.duration)}`}
				</Text>
			);
			break;
		case ContentType.Album:
			specificDetails = (
				<Text fontSize='sm' noOfLines={plainLinks ? 1 : undefined}>
					{name(item.artist.id ?? '', item.artist.name)} - {item.year}
				</Text>
			);
			break;
		case ContentType.Playlist:
			specificDetails = <Text fontSize='sm' noOfLines={plainLinks ? 1 : undefined}>{item.artist.name}</Text>;
			break;
		case ContentType.Artist:
			specificDetails = <Text fontSize='sm' noOfLines={plainLinks ? 1 : undefined}>@{item.name}</Text>;
			break;
	}

	// Read when something is clicked, so the row doesn't re-render whenever these change.
	const controls = () => store.get(mediaControlsAtom) ?? defaultMediaControls;
	const queue = () => store.get(currentPlaylistAtom);
	const setMediaControls = (next: typeof defaultMediaControls) => store.set(mediaControlsAtom, next);
	const setCurrentPlaylist = (next: Record<string, Media>) => store.set(currentPlaylistAtom, next);
	const setCurrentMedia = (next: Media) => store.set(currentMediaAtom, next);

	const handleClick = async () => {
		if (isProcessing) return;
		setIsProcessing(true);
		try {
			switch (item.type) {
				case ContentType.Song:
				case ContentType.Video: {
					let playItem = item;
					// The host starts at once and the length follows. A guest only queues the song for everyone, so it
					// waits to send it complete.
					if (!isHost && !playItem.duration) {
						if (item.type === ContentType.Song) {
							const details = await api.content.song(item.videoId);
							if (details && typeof details.duration === 'number') {
								playItem = { ...playItem, duration: details.duration };
							}
						} else if (item.type === ContentType.Video) {
							const details = await api.content.video(item.id);
							if (details && typeof details.duration === 'number') {
								playItem = { ...playItem, duration: details.duration };
							}
						}
					}
					if (isCurrentMedia) {
						if (isHost) {
							setMediaControls({
								...controls(),
								isPlaying: !controls().isPlaying
							});
						} else if (canControl) {
							sendControl({ type: controls().isPlaying ? 'pause' : 'play' });
						}
						break;
					}
					if (!isHost) {
						if (canControl) actions.playNow(playItem);
						else actions.addMedia([playItem]);
						break;
					}
					if (isHost) {
						setMediaControls({
							...controls(),
							isLoading: true,
							isPlaying: false
						});
					}
					setCurrentPlaylist({ ...queue(), [playItem.id]: playItem });
					if (isHost && store.get(currentMediaAtom)?.id !== playItem.id) {
						setCurrentMedia(playItem);
					}
					if (isHost && !playItem.duration) void fillDuration(store, playItem.id, item.type === ContentType.Video);
					break;
				}
				case ContentType.Album:
					openAlbum(item.id);
					break;
				case ContentType.Playlist:
					openPlaylist(item.id);
					break;
				case ContentType.Artist:
					openArtist(item.id);
					break;
			}
		} finally {
			setIsProcessing(false);
		}
	};

	return (
		<Flex
			// The queue's rows animate nothing, so they are plain boxes: framer's motion component costs something on each of a long list.
			as={plainLinks ? 'div' : motion.div}
			// The queue's rows have no box of their own, like Related: only the hover shows one.
			// Plain CSS here: animating from transparent left the hover with no box at all.
			{...(plainLinks
				? { bg: 'transparent', _hover: { bg: '#FFFFFF20' } }
				: {
						bg: '#FFFFFF10',
						// One duration (0.2s) for everything that appears or changes when a row is pointed at.
						whileHover: { backgroundColor: '#FFFFFF20', transition: { duration: 0.2 } }
					})}
			borderRadius='10px'
			zIndex={2}
			alignItems='center'
			// No blur of its own: the panel behind already blurs, and dozens of these made scrolling heavy.
			// Rows scrolled out of view aren't laid out or painted at all.
			sx={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 60px', ...(plainLinks ? { transition: 'background-color 0.2s' } : {}) }}
			flexShrink={0}
			// The queue's rows sit edge to edge, 72px each, like search results.
			p={plainLinks ? '6px' : '10px'}
			gap={plainLinks ? '16px' : '20px'}
			onMouseEnter={() => setIsHovering(true)}
			onMouseLeave={() => setIsHovering(false)}
			cursor='pointer'
			onClick={handleClick}
			onContextMenu={(e: React.MouseEvent) => {
				if (item.type === ContentType.Song || item.type === ContentType.Video) openMenu(e, item);
				else if (item.type === ContentType.Album) openEntityMenu(e, { type: 'ALBUM', id: item.id, name: item.name });
				else if (item.type === ContentType.Playlist) openEntityMenu(e, { type: 'PLAYLIST', id: item.id, name: item.name });
				else if (item.type === ContentType.Artist) openEntityMenu(e, { type: 'ARTIST', id: item.id, name: item.name });
			}}
		>
			<Center>
				<Box
					position='relative'
					flexShrink={0}
					w='60px'
					h='60px'
					borderRadius={item.type === ContentType.Artist ? '50%' : '5px'}
					sx={coverTreatment(isCurrentMedia)}
				>
					{item.thumbnail && (
						<Image
							src={getImageUrl(sizedImage(item.thumbnail, 120))}
							alt=' '
							width={60}
							height={60}
							style={{
								height: '60px',
								minHeight: '60px',
								width: '60px',
								minWidth: '60px',
								objectPosition: 'center center',
								objectFit: 'cover',
								borderRadius: item.type === ContentType.Artist ? '50%' : '5px'
							}}
							quality={100}
							referrerPolicy='no-referrer'
							unoptimized
						/>
					)}
				</Box>
				{showWave && (
					<Center position='absolute' w='60px' h='60px'>
						<SoundWave />
					</Center>
				)}
				<AnimatePresence>
					{showButton && (
						<Center
							as={motion.div}
							initial={{ opacity: 0 }}
							animate={{ opacity: 1, transition: { duration: 0.2 } }}
							exit={{ opacity: 0, transition: { duration: 0.2 } }}
							width='60px'
							height='60px'
							borderRadius={item.type === ContentType.Artist ? '50%' : '5px'}
							// On the current song the blurred cover is the dimming; on any other a plain dim, with no blur.
							bg={isCurrentMedia ? undefined : item.type !== ContentType.Artist ? '#000000A6' : '#FFFFFF20'}
							position='absolute'
						>
							{(item.type === ContentType.Song || item.type === ContentType.Video) &&
								(isProcessing ? (
									<Spinner size='md' />
								) : canControl ? (
									playback === 'playing' ? (
										<MdPauseCircle fontSize='30px' />
									) : (
										<MdPlayCircle fontSize='30px' />
									)
								) : !canQueue ? null : isOnCurrentPlaylist ? (
									<MdPlaylistAddCheck fontSize='30px' />
								) : (
									<MdPlaylistAdd fontSize='30px' />
								))}
							{item.type !== ContentType.Artist &&
								![ContentType.Song, ContentType.Video].includes(item.type) && (
									<MdPlayCircle fontSize='30px' />
								)}
						</Center>
					)}
				</AnimatePresence>
			</Center>
			<Flex direction='row' w='100%' minW={0}>
				<Flex direction='column' minW={0}>
					<Heading size='sm' noOfLines={plainLinks ? 1 : undefined}>
						{item.name}
						{isCurrentMedia && ' - Now playing'}
					</Heading>
					{specificDetails}
				</Flex>
				<Spacer />
				<Fade
					in={(isHovering || isMobile) && (item.type === ContentType.Song || item.type === ContentType.Video)}
					transition={{ enter: { duration: 0.2 }, exit: { duration: 0.2 } }}
				>
					{!canQueue ? null : canControl ? (
						<IconButton
							variant='ghost'
							size='sm'
							isDisabled={false}
							icon={
								isOnCurrentPlaylist ? <MdClose fontSize='20px' /> : <MdPlaylistAdd fontSize='20px' />
							}
							aria-label={isOnCurrentPlaylist ? 'Remove from playlist' : 'Add to playlist'}
							onClick={(e) => {
								e.stopPropagation();
								if (!isHost) {
									if (item.type !== ContentType.Song && item.type !== ContentType.Video) return;
									if (isOnCurrentPlaylist) actions.removeMedia(item.id);
									else actions.addMedia([item]);
									return;
								}
								if (isOnCurrentPlaylist) {
									const { [item.id]: _, ...rest } = queue();
									const filtered = Object.fromEntries(
										Object.entries(rest).filter(([_, v]) => v && (v as Media).id)
									) as Record<string, Media>;
									setCurrentPlaylist(filtered);
								} else {
									setCurrentPlaylist({ ...queue(), [item.id]: item } as Record<
										string,
										Media
									>);
									setMediaControls({
										...controls(),
										isSidePanelClosed: false
									});
								}
							}}
						/>
					) : (
						<IconButton
							variant='ghost'
							size='sm'
							isDisabled={isOnCurrentPlaylist}
							icon={
								isOnCurrentPlaylist ? (
									<MdPlaylistAddCheck fontSize='20px' />
								) : (
									<MdPlaylistAdd fontSize='20px' />
								)
							}
							aria-label='Add to playlist'
							onClick={(e) => {
								if (item.type === ContentType.Song || item.type === ContentType.Video) {
									e.stopPropagation();
									actions.addMedia([item]);
								}
							}}
						/>
					)}
				</Fade>
				{onRemove && (
					// Like the add button beside it: only while the pointer is on the row (always on touch screens).
					<Fade in={isHovering || isMobile} transition={{ enter: { duration: 0.2 }, exit: { duration: 0.2 } }}>
						<IconButton
							variant='ghost'
							size='sm'
							ml='8px'
							aria-label='Remove from Up Next'
							title='Remove from Up Next'
							icon={<MdClose fontSize='20px' />}
							onClick={(e) => {
								e.stopPropagation();
								onRemove();
							}}
						/>
					</Fade>
				)}
			</Flex>
		</Flex>
	);
});
