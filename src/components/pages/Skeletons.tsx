'use client';

import { PAGE_GAP } from '../general/PageTransition';
import { Box, Flex } from '@chakra-ui/react';
import Skeleton from '../general/Skeleton';
import { CARD_W } from '../layout/home/ShelfCard';

// Placeholders that mirror the real layout they stand in for (same heights, columns and spacing),
// so nothing jumps when the content arrives. Colour comes from the shared Skeleton wrapper.

// Brighter pulse for bars that sit on top of an already-skeleton surface (e.g. over a hero).
const ON_SURFACE = { startColor: '#FFFFFF20', endColor: '#FFFFFF38' } as const;

const PADDING_X = { base: '14px', md: '20px' };

/** The mood chips row: small pills, like the real buttons (32px high). */
export function ChipsSkeleton() {
	const widths = [84, 76, 64, 80, 64, 88, 56, 84, 92, 64, 64];

	return (
		<Flex gap='8px' overflow='hidden' flexShrink={0}>
			{widths.map((w, i) => (
				<Skeleton key={i} h='32px' w={`${w}px`} flexShrink={0} borderRadius='full' />
			))}
		</Flex>
	);
}

/** A shelf's header: the title line, and the Play all / arrow buttons at the right. */
function ShelfHeaderSkeleton({ playAll = false }: Readonly<{ playAll?: boolean }>) {
	return (
		<Flex align='flex-end' justify='space-between' gap='12px' mb='10px' minH='36px'>
			<Skeleton h='26px' w={{ base: '150px', md: '210px' }} borderRadius='6px' />
			<Flex gap='8px' display={{ base: 'none', md: 'flex' }}>
				{playAll && <Skeleton h='32px' w='80px' borderRadius='full' />}
				<Skeleton h='32px' w='32px' borderRadius='full' />
				<Skeleton h='32px' w='32px' borderRadius='full' />
			</Flex>
		</Flex>
	);
}

/** One song row: 44px cover and two text lines, in a 56px row. */
function SongRowSkeleton() {
	return (
		<Flex align='center' gap='12px' h='56px' px='6px'>
			<Skeleton w='44px' h='44px' flexShrink={0} borderRadius='6px' />
			<Box flex={1} minW={0}>
				<Skeleton h='14px' w='62%' borderRadius='4px' />
				<Skeleton h='11px' w='42%' mt='7px' borderRadius='4px' />
			</Box>
		</Flex>
	);
}

/** "Song mixes"-style shelf: columns of four rows (1 / 2 / 3 columns as the width allows). */
export function SongShelfSkeleton() {
	return (
		<Box flexShrink={0}>
			<ShelfHeaderSkeleton playAll />
			<Box
				display='grid'
				gridAutoFlow='column'
				gridTemplateRows='repeat(4, 56px)'
				gridAutoColumns='minmax(0, 1fr)'
				columnGap='16px'
			>
				{Array.from({ length: 12 }, (_, i) => (
					<Box
						key={i}
						display={{
							base: i < 4 ? 'block' : 'none',
							md: i < 8 ? 'block' : 'none',
							xl: 'block'
						}}
					>
						<SongRowSkeleton />
					</Box>
				))}
			</Box>
		</Box>
	);
}

/** An album / playlist shelf: square art with a title and a two-line subtitle, as the real cards. */
export function CardShelfSkeleton() {
	return (
		<Box flexShrink={0}>
			<ShelfHeaderSkeleton />
			<Flex mx='-10px' overflow='hidden'>
				{Array.from({ length: 8 }, (_, i) => (
					<Box key={i} flex='0 0 auto' w={CARD_W} p='10px'>
						<Skeleton w='100%' sx={{ aspectRatio: '1 / 1' }} borderRadius='8px' />
						{/* Same heights as the card's title (one line) and subtitle (two lines). */}
						<Flex h='24px' align='center' mt='10px'>
							<Skeleton h='14px' w='78%' borderRadius='4px' />
						</Flex>
						<Flex direction='column' justify='center' gap='6px' h='36px' mt='2px'>
							<Skeleton h='11px' w='55%' borderRadius='4px' />
							<Skeleton h='11px' w='40%' borderRadius='4px' />
						</Flex>
					</Box>
				))}
			</Flex>
		</Box>
	);
}

/** The glass panel of track rows used by artist, album and playlist pages. */
/** `thumb`: a cover per row (playlists, top songs; not albums). `album`: the wide album column (top songs only). */
function TrackPanelSkeleton({ rows = 6, thumb = true, album = false }: Readonly<{ rows?: number; thumb?: boolean; album?: boolean }>) {
	return (
		<Box bg='#FFFFFF0D' borderRadius='12px' p='6px' flexShrink={0}>
			{Array.from({ length: rows }, (_, i) => (
				<Flex key={i} align='center' gap='12px' minH='56px' px='8px'>
					<Skeleton h='14px' w='20px' flexShrink={0} borderRadius='4px' />
					{thumb && <Skeleton w='44px' h='44px' flexShrink={0} borderRadius='6px' />}
					<Box flex={4} minW={0}>
						<Skeleton h='14px' w='55%' borderRadius='4px' />
						<Skeleton h='11px' w='32%' mt='7px' borderRadius='4px' />
					</Box>
					{album && <Skeleton h='12px' flex={3} display={{ base: 'none', md: 'block' }} borderRadius='4px' maxW='40%' />}
					{!album && <Box flex={3} display={{ base: 'none', md: 'block' }} />}
					<Skeleton h='12px' w='44px' flexShrink={0} display={{ base: 'none', md: 'block' }} borderRadius='4px' />
				</Flex>
			))}
		</Box>
	);
}

/** Artist page: the rounded banner hero with name, stats and three buttons, then top songs and a shelf. */
export function ArtistSkeleton() {
	return (
		<Box w='100%' h='100%' overflow='hidden' pl={PADDING_X} pr={PAGE_GAP}>
			{/* A Skeleton hides its children, so the hero is a plain box with the pulsing layer behind its pieces. */}
			<Box position='relative' h='clamp(260px, 42vh, 420px)'>
				<Skeleton position='absolute' inset={0} borderRadius='16px' />
				<Skeleton {...ON_SURFACE} position='absolute' top={{ base: '12px', md: '16px' }} left={{ base: '12px', md: '16px' }} w='40px' h='40px' borderRadius='full' />
				<Flex position='absolute' left={{ base: '16px', md: '28px' }} bottom={{ base: '16px', md: '24px' }} direction='column' gap='12px' w='calc(100% - 32px)'>
					<Skeleton {...ON_SURFACE} h={{ base: '44px', md: '64px' }} w={{ base: '70%', md: '36%' }} borderRadius='8px' />
					<Skeleton {...ON_SURFACE} h='14px' w='230px' maxW='80%' borderRadius='4px' />
					<Flex gap='10px'>
						<Skeleton {...ON_SURFACE} h='40px' w='92px' borderRadius='full' />
						<Skeleton {...ON_SURFACE} h='40px' w='112px' borderRadius='full' />
						<Skeleton {...ON_SURFACE} h='40px' w='96px' borderRadius='full' />
					</Flex>
				</Flex>
			</Box>

			<Flex direction='column' gap='32px' pt='24px'>
				<Box>
					<Skeleton h='26px' w='140px' mb='10px' borderRadius='6px' />
					<TrackPanelSkeleton rows={5} thumb album />
				</Box>
				<CardShelfSkeleton />
			</Flex>
		</Box>
	);
}

/** Album / playlist page: back button, cover beside the title block, then the tracklist. */
export function CollectionSkeleton({ thumbs }: Readonly<{ thumbs: boolean }>) {
	return (
		<Flex direction='column' gap='24px' w='100%' h='100%' overflow='hidden' pl={PADDING_X} pr={PAGE_GAP}>
			<Skeleton h='40px' w='40px' flexShrink={0} borderRadius='full' />

			<Flex flexShrink={0} gap={{ base: '16px', md: '28px' }} direction={{ base: 'column', md: 'row' }} align={{ base: 'center', md: 'flex-end' }}>
				<Skeleton w={{ base: '200px', md: '232px' }} flexShrink={0} sx={{ aspectRatio: '1 / 1' }} borderRadius='8px' />
				<Flex direction='column' gap='10px' w='100%' align={{ base: 'center', md: 'flex-start' }}>
					<Skeleton h={{ base: '36px', md: '52px' }} w={{ base: '70%', md: '55%' }} borderRadius='8px' />
					<Skeleton h='14px' w='220px' maxW='80%' borderRadius='4px' />
					<Skeleton h='12px' w='160px' maxW='60%' borderRadius='4px' />
					<Flex gap='10px' mt='8px'>
						<Skeleton h='40px' w='92px' borderRadius='full' />
						<Skeleton h='40px' w='112px' borderRadius='full' />
						<Skeleton h='40px' w='40px' borderRadius='full' />
					</Flex>
				</Flex>
			</Flex>

			<TrackPanelSkeleton rows={8} thumb={thumbs} />
		</Flex>
	);
}
