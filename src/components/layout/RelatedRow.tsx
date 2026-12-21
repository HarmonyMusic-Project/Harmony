import { Box, Center, Flex, Spinner, Text } from '@chakra-ui/react';
import { memo } from 'react';
import { MdPlayArrow } from 'react-icons/md';
import { useEntityMenu } from '../../hooks/useEntityMenu';
import { useShelfAction } from '../../hooks/useShelfAction';
import { useSongMenu } from '../../hooks/useSongMenu';
import { type ShelfItem, getImageUrl, sizedImage } from '../../util/api';
import { playReveal } from '../../util/motion';
import { shelfSong } from '../../util/shelfSong';
import { warmItem } from '../../util/warmPage';
import Image from '../general/FadeImage';
import QueueAddButton from '../general/content/QueueAddButton';
import SoundWave, { coverTreatment } from '../general/content/SoundWave';
import { LinkedText } from '../pages/EntityLinks';

/** One thing from a Related shelf, as a compact row: a song, video, album, playlist or artist. */
export default memo(function RelatedRow({ item }: Readonly<{ item: ShelfItem }>) {
	const { run, busy, isNowPlaying } = useShelfAction(item);
	const openSongMenu = useSongMenu();
	const openEntityMenu = useEntityMenu();
	const isSong = item.type === 'SONG' || item.type === 'VIDEO';
	const isArtist = item.type === 'ARTIST';

	return (
		<Flex
			role='group'
			tabIndex={0}
			align='center'
			gap='12px'
			p='6px'
			borderRadius='10px'
			cursor='pointer'
			opacity={busy ? 0.7 : 1}
			outline='none'
			transition='background 0.2s'
			_hover={{ bg: '#FFFFFF14' }}
			_focusVisible={{ boxShadow: '0 0 0 3px #FFFFFFAA' }}
			title={`${item.name}${item.subtitle ? ` — ${item.subtitle}` : ''}`}
			onClick={run}
			{...warmItem(item)}
			onKeyDown={(event: React.KeyboardEvent) => {
				if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
					event.preventDefault();
					run();
				}
			}}
			onContextMenu={(event: React.MouseEvent) =>
				isSong
					? openSongMenu(event, shelfSong(item))
					: openEntityMenu(
							event,
							item.type === 'ALBUM' || item.type === 'PLAYLIST' || item.type === 'ARTIST'
								? { type: item.type, id: item.id, name: item.name }
								: null
						)
			}
		>
			<Box
				position='relative'
				flexShrink={0}
				w='48px'
				h='48px'
				borderRadius={isArtist ? '50%' : '6px'}
				overflow='hidden'
				bg='#FFFFFF10'
				sx={coverTreatment(isNowPlaying)}
			>
				{item.thumbnail && (
					<Image
						src={getImageUrl(sizedImage(item.thumbnail, 96))}
						alt=''
						width={96}
						height={96}
						loading='lazy'
						style={{ width: '100%', height: '100%', objectFit: 'cover' }}
						referrerPolicy='no-referrer'
						unoptimized
					/>
				)}
				<Center
					position='absolute'
					inset={0}
					bg={isNowPlaying ? 'transparent' : '#000000B3'}
					opacity={isNowPlaying || busy ? 1 : 0}
					_groupHover={{ opacity: 1 }}
					_groupFocusVisible={{ opacity: 1 }}
					transition='opacity 0.2s'
					sx={playReveal}
				>
					{busy ? <Spinner size='sm' /> : isNowPlaying ? <SoundWave height={16} /> : <MdPlayArrow fontSize='26px' />}
				</Center>
			</Box>
			<Box minW={0} flex={1}>
				<Text fontWeight={isNowPlaying ? 700 : 600} fontSize='sm' noOfLines={1}>
					{item.name}
				</Text>
				<Text fontSize='xs' opacity={0.65} noOfLines={1}>
					<LinkedText text={item.subtitle} links={item.links} />
				</Text>
			</Box>
			{isSong && <QueueAddButton item={item} />}
		</Flex>
	);
});
