'use client';

import { Box, Button, Flex, Heading, IconButton, Text } from '@chakra-ui/react';
import { MdChevronLeft, MdChevronRight } from 'react-icons/md';
import { useAtomValue } from 'jotai';
import { canQueueAtom } from '../../general/AppFlow';
import { useQueueActions } from '../../../hooks/useQueueActions';
import { useScrollFade } from '../../../hooks/useScrollFade';
import type { Shelf } from '../../../util/api';
import { shelfItemToMedia } from '../../../util/trackToMedia';
import { ShelfCard, ShelfRow } from './ShelfCard';
import SongShelf from './SongShelf';

// A shelf made only of songs is laid out as columns of rows (like YouTube Music); the rest are cards.
export const isSongShelf = (shelf: Shelf) =>
	shelf.items.length > 0 && shelf.items.every((i) => i.type === 'SONG' || i.type === 'VIDEO') && shelf.items.some((i) => i.type === 'SONG');

/**
 * One titled shelf, with YouTube Music's header: a small line above the title, "Play all" for song
 * shelves, and previous/next buttons on the right (hidden on touch screens, which just swipe).
 */
export default function ShelfSection({ shelf }: Readonly<{ shelf: Shelf }>) {
	const fade = useScrollFade();
	const { playMedia } = useQueueActions();
	const canQueue = useAtomValue(canQueueAtom);
	const songs = isSongShelf(shelf);

	return (
		<Box
			as='section'
			flexShrink={0}
			// A shelf out of view isn't laid out or painted. That also cuts off what reaches past its edges, so the cards'
			// hover backgrounds, which do by 10px, get that much room inside it.
			mx='-10px'
			px='10px'
			sx={{ contentVisibility: 'auto', containIntrinsicSize: `auto ${(songs ? 270 : 310) + (shelf.subtitle ? 18 : 0)}px` }}
		>
			<Flex align='flex-end' justify='space-between' gap='12px' mb='10px'>
				<Box minW={0}>
					{shelf.subtitle && (
						<Text fontSize='xs' opacity={0.6} letterSpacing='0.04em' noOfLines={1}>
							{shelf.subtitle}
						</Text>
					)}
					<Heading size={{ base: 'md', md: 'lg' }} noOfLines={1}>
						{shelf.title}
					</Heading>
				</Box>

				<Flex gap='8px' flexShrink={0} align='center'>
					{songs && (
						<Button
							size='sm'
							variant='outline'
							borderRadius='full'
							isDisabled={!canQueue}
							onClick={() => playMedia(shelf.items.map(shelfItemToMedia))}
						>
							Play all
						</Button>
					)}
					<IconButton
						aria-label='Previous'
						icon={<MdChevronLeft fontSize='22px' />}
						size='sm'
						isRound
						variant='outline'
						isDisabled={fade.edges.start}
						display={{ base: 'none', md: 'inline-flex' }}
						onClick={() => fade.scrollBy(-1)}
					/>
					<IconButton
						aria-label='Next'
						icon={<MdChevronRight fontSize='22px' />}
						size='sm'
						isRound
						variant='outline'
						isDisabled={fade.edges.end}
						display={{ base: 'none', md: 'inline-flex' }}
						onClick={() => fade.scrollBy(1)}
					/>
				</Flex>
			</Flex>

			{songs ? (
				<SongShelf items={shelf.items} fade={fade} />
			) : (
				<ShelfRow fade={fade}>
					{shelf.items.map((item) => (
						<ShelfCard key={`${item.type}-${item.id}`} item={item} />
					))}
				</ShelfRow>
			)}
		</Box>
	);
}
