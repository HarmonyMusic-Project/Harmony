import { Box, Center, Flex, Spinner, Text } from '@chakra-ui/react';
import Image from '../../general/FadeImage';
import { memo } from 'react';
import { MdPlayArrow } from 'react-icons/md';
import type { ScrollFade } from '../../../hooks/useScrollFade';
import { useShelfAction } from '../../../hooks/useShelfAction';
import { type ShelfItem, getImageUrl, sizedImage } from '../../../util/api';
import { LinkedText } from '../../pages/EntityLinks';
import QueueAddButton from '../../general/content/QueueAddButton';
import SoundWave, { coverTreatment } from '../../general/content/SoundWave';
import { useSongMenu } from '../../../hooks/useSongMenu';
import { playReveal } from '../../../util/motion';
import { shelfSong } from '../../../util/shelfSong';
import { hiddenScrollbar } from './ShelfCard';

// Lily's song shelf: songs in columns of four compact rows, paged sideways a whole column at a time.
const ROWS = 4;
const COLUMN_MIN = 340;
const GAP = 16;
const ROW_HEIGHT = 56;
// More columns than any screen shows at once.
const MAX_SHOWN = 12;
const ART = 44;

export const SongRow = memo(function SongRow({ item }: Readonly<{ item: ShelfItem }>) {
	const { run, busy, isNowPlaying } = useShelfAction(item);
	const openMenu = useSongMenu();
	// "Artist • 2.5B plays • Album", with the artists and the album each opening their page.
	const subtitle = item.subtitle;

	return (
		<Flex
			role='group'
			tabIndex={0}
			align='center'
			gap='12px'
			h={`${ROW_HEIGHT}px`}
			px='6px'
			borderRadius='10px'
			cursor='pointer'
			opacity={busy ? 0.7 : 1}
			title={`${item.name} — ${item.subtitle}`}
			aria-label={`${item.name}. ${subtitle}`}
			aria-busy={busy}
			scrollSnapAlign='start'
			outline='none'
			transition='background 0.2s'
			_hover={{ bg: '#FFFFFF14' }}
			_focusVisible={{ boxShadow: '0 0 0 3px #FFFFFFAA' }}
			onClick={run}
			onContextMenu={(e: React.MouseEvent) => openMenu(e, shelfSong(item))}
			onKeyDown={(e: React.KeyboardEvent) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					run();
				}
			}}
		>
			<Box position='relative' sx={coverTreatment(isNowPlaying)} flexShrink={0} w={`${ART}px`} h={`${ART}px`} borderRadius='6px' overflow='hidden' bg='#FFFFFF10'>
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
					<LinkedText text={subtitle} links={item.links} />
				</Text>
			</Box>
			<QueueAddButton item={item} />
		</Flex>
	);
});

export default function SongShelf({ items, fade }: Readonly<{ items: ShelfItem[]; fade: ScrollFade }>) {
	const { ref, onScroll, style } = fade;

	const rows = Math.min(ROWS, items.length);
	const columns = Math.ceil(items.length / rows);

	// How wide a column is depends on how many whole columns fit, which used to be measured after the first paint: the
	// columns were drawn at a guessed width and then jumped to the real one. Container queries give the same widths
	// from the first paint, with nothing to measure.
	const widest = Math.min(columns, MAX_SHOWN);
	const fits: Record<string, object> = {};
	for (let shown = 2; shown <= widest; shown++) {
		fits[`@container (min-width: ${shown * COLUMN_MIN + (shown - 1) * GAP}px)`] = {
			'& > div': { gridAutoColumns: `calc((100% - ${(shown - 1) * GAP}px) / ${shown})` }
		};
	}

	return (
		<Box w='100%' sx={{ containerType: 'inline-size', ...fits }}>
			<Box
				ref={ref}
				display='grid'
				gridAutoFlow='column'
				gridTemplateRows={`repeat(${rows}, ${ROW_HEIGHT}px)`}
				// On a narrow screen one column fills the width; let the next peek in so it's clear there's more.
				gridAutoColumns={columns > 1 ? '88%' : '100%'}
				columnGap={`${GAP}px`}
				overflowX='auto'
				onScroll={onScroll}
				style={style}
				// Mandatory snap, so the header's next/previous lands exactly on a column.
				sx={{ ...hiddenScrollbar, scrollSnapType: 'x mandatory' }}
			>
				{items.map((item) => (
					<SongRow key={`${item.type}-${item.id}`} item={item} />
				))}
			</Box>
		</Box>
	);
}
