import { Box, Center, Flex, Spinner, Text } from '@chakra-ui/react';
import Image from '../../general/FadeImage';
import { type ReactNode, memo } from 'react';
import { MdPlayArrow } from 'react-icons/md';
import type { ScrollFade } from '../../../hooks/useScrollFade';
import { useShelfAction } from '../../../hooks/useShelfAction';
import { type ShelfItem, getImageUrl } from '../../../util/api';
import { LinkedText } from '../../pages/EntityLinks';
import QueueAddButton from '../../general/content/QueueAddButton';
import SoundWave, { coverTreatment } from '../../general/content/SoundWave';
import { useEntityMenu } from '../../../hooks/useEntityMenu';
import { useSongMenu } from '../../../hooks/useSongMenu';
import { shelfSong } from '../../../util/shelfSong';
import { playReveal, pressable } from '../../../util/motion';
import { warmItem } from '../../../util/warmPage';

export const hiddenScrollbar = {
	scrollbarWidth: 'none',
	msOverflowStyle: 'none',
	'&::-webkit-scrollbar': { display: 'none' }
} as const;

// Card width includes its padding (the hover background); smaller on phones so the next card peeks.
export const CARD_W = { base: '140px', sm: '160px', md: '188px' };
// Music videos are 16:9 and wider than album art.
export const VIDEO_W = { base: '240px', md: '300px' };
const CARD_PAD = '10px';

/** An album, playlist, artist or single-song card: art over a title and a dimmer subtitle. */
export const ShelfCard = memo(function ShelfCard({ item }: Readonly<{ item: ShelfItem }>) {
	const { run, busy, isNowPlaying } = useShelfAction(item);
	const isArtist = item.type === 'ARTIST';
	const isVideo = item.type === 'VIDEO';
	const isSong = item.type === 'SONG' || isVideo;
	const openMenu = useSongMenu();
	const openEntityMenu = useEntityMenu();

	return (
		<Box
			flex='0 0 auto'
			w={isVideo ? VIDEO_W : CARD_W}
			p={CARD_PAD}
			cursor='pointer'
			opacity={busy ? 0.7 : 1}
			role='group'
			tabIndex={0}
			title={`${item.name}${item.subtitle ? ` — ${item.subtitle}` : ''}`}
			aria-label={`${item.name}. ${item.subtitle}`}
			aria-busy={busy}
			scrollSnapAlign='start'
			borderRadius='12px'
			outline='none'
			transition='background 0.2s'
			sx={pressable}
			_hover={{ bg: '#FFFFFF14' }}
			_focusVisible={{ boxShadow: '0 0 0 3px #FFFFFFAA' }}
			onClick={run}
			{...warmItem(item)}
			onContextMenu={(e: React.MouseEvent) =>
				isSong
					? openMenu(e, shelfSong(item))
					: openEntityMenu(e, item.type === 'ALBUM' || item.type === 'PLAYLIST' || item.type === 'ARTIST' ? { type: item.type, id: item.id, name: item.name } : null)
			}
			onKeyDown={(e: React.KeyboardEvent) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					run();
				}
			}}
		>
			<Box
				position='relative'
				w='100%'
				sx={{ aspectRatio: isVideo ? '16 / 9' : '1 / 1', ...coverTreatment(isNowPlaying, true) }}
				borderRadius={isArtist ? '50%' : '8px'}
				overflow='hidden'
				bg='#FFFFFF10'
			>
				{item.thumbnail && (
					<Image
						src={getImageUrl(item.thumbnail)}
						alt=''
						width={340}
						height={340}
						loading='lazy'
						style={{ width: '100%', height: '100%', objectFit: 'cover' }}
						referrerPolicy='no-referrer'
						unoptimized
					/>
				)}
				<Center
					position='absolute'
					inset={0}
					bg={isNowPlaying ? 'transparent' : '#000000A6'}
					opacity={isNowPlaying || busy ? 1 : 0}
					_groupHover={{ opacity: 1 }}
					_groupFocusVisible={{ opacity: 1 }}
					transition='opacity 0.2s'
					sx={playReveal}
				>
					{busy ? <Spinner /> : isNowPlaying ? <SoundWave height={28} /> : <MdPlayArrow fontSize='44px' />}
				</Center>
				{isSong && (
					<Box position='absolute' top='6px' right='6px'>
						<QueueAddButton item={item} bg='#000000AA' />
					</Box>
				)}
			</Box>
			<Text mt='10px' fontWeight={600} noOfLines={1} fontSize={{ base: 'sm', md: 'md' }}>
				{item.name}
			</Text>
			<Text mt='2px' fontSize='sm' opacity={0.65} noOfLines={2} lineHeight='1.3'>
				<LinkedText
					text={item.subtitle}
					links={item.links}
					// A mix lists the artists it has: "Apelislin, Ado, Old Soul and Danni".
					namesAreArtists={item.type === 'PLAYLIST' && !item.subtitle.includes(' • ') && /, | and /.test(item.subtitle)}
				/>
			</Text>
		</Box>
	);
});

/** A horizontally scrolling row of cards: no native scrollbar, snap points and an edge fade. */
export function ShelfRow({ fade, children }: Readonly<{ fade: ScrollFade; children: ReactNode }>) {
	// The cards' hover backgrounds extend past the art, so the row gets matching side room.
	return (
		<Flex
			ref={fade.ref}
			mx={`-${CARD_PAD}`}
			overflowX='auto'
			onScroll={fade.onScroll}
			style={fade.style}
			sx={{ ...hiddenScrollbar, scrollSnapType: 'x proximity' }}
		>
			{children}
		</Flex>
	);
}
