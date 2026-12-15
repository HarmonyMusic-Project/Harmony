'use client';

import { Box, Button, Center, Flex, Heading, Text } from '@chakra-ui/react';
import { useEffect, useState } from 'react';
import { MdPlayArrow } from 'react-icons/md';
import { useScrollFade } from '../../hooks/useScrollFade';
import { useShelfAction } from '../../hooks/useShelfAction';
import { type SearchFilter, type SearchPage, type ShelfItem, api, getImageUrl } from '../../util/api';
import Image from '../general/FadeImage';
import { LinkedText } from '../pages/EntityLinks';
import { CardShelfSkeleton, ChipsSkeleton, SongShelfSkeleton } from '../pages/Skeletons';
import { ShelfCard, hiddenScrollbar } from './home/ShelfCard';
import ShelfSection from './home/ShelfSection';
import { SongRow } from './home/SongShelf';

const CHIPS: { label: string; filter: SearchFilter | null }[] = [
	{ label: 'All', filter: null },
	{ label: 'Songs', filter: 'songs' },
	{ label: 'Videos', filter: 'videos' },
	{ label: 'Albums', filter: 'albums' },
	{ label: 'Artists', filter: 'artists' },
	{ label: 'Playlists', filter: 'playlists' }
];

// Survives switching between chips and views, so going back to a search is instant.
const memory = new Map<string, SearchPage>();

const KIND_LABEL: Record<ShelfItem['type'], string> = {
	SONG: 'Song',
	VIDEO: 'Video',
	ALBUM: 'Album',
	ARTIST: 'Artist',
	PLAYLIST: 'Playlist'
};

/** YouTube Music's "Top result": one big card for the best match. */
function TopResult({ item }: Readonly<{ item: ShelfItem }>) {
	const { run, busy } = useShelfAction(item);
	const isArtist = item.type === 'ARTIST';

	return (
		<Flex
			role='group'
			tabIndex={0}
			direction='column'
			gap='14px'
			p='18px'
			borderRadius='16px'
			bg='#FFFFFF10'
			cursor='pointer'
			opacity={busy ? 0.7 : 1}
			outline='none'
			transition='background 0.15s'
			_hover={{ bg: '#FFFFFF1A' }}
			_focusVisible={{ boxShadow: '0 0 0 3px #FFFFFFAA' }}
			onClick={run}
			onKeyDown={(e: React.KeyboardEvent) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					run();
				}
			}}
		>
			<Box
				w='120px'
				h='120px'
				flexShrink={0}
				overflow='hidden'
				bg='#FFFFFF10'
				borderRadius={isArtist ? '50%' : '10px'}
			>
				{item.thumbnail && (
					<Image
						src={getImageUrl(item.thumbnail)}
						alt=''
						width={240}
						height={240}
						style={{ width: '100%', height: '100%', objectFit: 'cover' }}
						referrerPolicy='no-referrer'
						unoptimized
					/>
				)}
			</Box>
			<Box minW={0}>
				<Heading size='lg' noOfLines={2}>
					{item.name}
				</Heading>
				<Text mt='4px' fontSize='sm' opacity={0.7} noOfLines={2}>
					{KIND_LABEL[item.type]}
					{item.subtitle && ' • '}
					<LinkedText text={item.subtitle} links={item.links} />
				</Text>
			</Box>
			<Button
				alignSelf='flex-start'
				size='sm'
				borderRadius='full'
				leftIcon={<MdPlayArrow />}
				isLoading={busy}
				onClick={(e) => {
					e.stopPropagation();
					run();
				}}
			>
				{item.type === 'ARTIST' ? 'Open' : item.type === 'SONG' || item.type === 'VIDEO' ? 'Play' : 'Open'}
			</Button>
		</Flex>
	);
}

function SongList({ items }: Readonly<{ items: ShelfItem[] }>) {
	return (
		<Flex direction='column'>
			{items.map((item) => (
				<SongRow key={`${item.type}-${item.id}`} item={item} />
			))}
		</Flex>
	);
}

export default function SearchView({ query }: Readonly<{ query: string }>) {
	const [filter, setFilter] = useState<SearchFilter | null>(null);
	const key = `${filter ?? 'all'}|${query.trim().toLowerCase()}`;
	const [page, setPage] = useState<SearchPage | null>(memory.get(key) ?? null);
	const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(memory.has(key) ? 'ready' : 'loading');
	const [attempt, setAttempt] = useState(0);
	const chipsFade = useScrollFade();
	const vFade = useScrollFade({ axis: 'y', fade: 36 });

	// A new search starts on All again, like YouTube Music.
	useEffect(() => setFilter(null), [query]);

	useEffect(() => {
		const cached = memory.get(key);
		if (cached) {
			setPage(cached);
			setStatus('ready');
			return;
		}

		let cancelled = false;
		setStatus('loading');
		api.content.searchPage(query, filter ?? undefined).then((data) => {
			if (cancelled) return;
			if (!data) return setStatus('error');
			memory.set(key, data);
			setPage(data);
			setStatus('ready');
		});

		return () => {
			cancelled = true;
		};
	}, [key, attempt]);

	const sections = page?.sections ?? [];
	const songs = sections.find((s) => s.filter === 'songs');
	const rest = sections.filter((s) => s.filter !== 'songs');
	const isEmpty = status === 'ready' && !page?.top && sections.length === 0;

	return (
		<Box
			w='100%'
			h='100%'
			minH={0}
			overflowY='auto'
			px={{ base: '14px', md: '20px' }}
			pb='40px'
			display='flex'
			flexDirection='column'
			gap='24px'
			ref={vFade.ref}
			onScroll={vFade.onScroll}
			style={vFade.style}
		>
			<Flex
				gap='8px'
				pt='12px'
				overflowX='auto'
				flexShrink={0}
				aria-label='Filter results'
				ref={chipsFade.ref}
				onScroll={chipsFade.onScroll}
				style={chipsFade.style}
				sx={hiddenScrollbar}
			>
				{CHIPS.map((chip) => (
					<Button
						key={chip.label}
						size='sm'
						flexShrink={0}
						borderRadius='full'
						aria-pressed={filter === chip.filter}
						variant={filter === chip.filter ? 'solid' : 'outline'}
						onClick={() => setFilter(chip.filter)}
					>
						{chip.label}
					</Button>
				))}
			</Flex>

			{status === 'loading' && (
				<>
					<SongShelfSkeleton />
					<CardShelfSkeleton />
				</>
			)}

			{status === 'error' && (
				<Center flexDirection='column' gap='12px' py='80px'>
					<Heading size='md'>Search failed.</Heading>
					<Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
				</Center>
			)}

			{isEmpty && (
				<Center py='80px'>
					<Heading size='md'>No results for “{query}”.</Heading>
				</Center>
			)}

			{status === 'ready' && !filter && (
				<>
					{(page?.top || songs) && (
						<Flex gap='24px' direction={{ base: 'column', lg: 'row' }} align='stretch'>
							{page?.top && (
								<Box flex={{ lg: '0 0 320px' }} minW={0}>
									<Heading size='md' mb='10px'>
										Top result
									</Heading>
									<TopResult item={page.top} />
								</Box>
							)}
							{songs && (
								<Box flex='1' minW={0}>
									<Heading size='md' mb='10px'>
										Songs
									</Heading>
									<SongList items={songs.items} />
								</Box>
							)}
						</Flex>
					)}
					{rest.map((section) => (
						<ShelfSection key={section.title} shelf={{ title: section.title, items: section.items }} />
					))}
				</>
			)}

			{status === 'ready' && filter === 'songs' && songs && <SongList items={songs.items} />}

			{status === 'ready' && filter && filter !== 'songs' && (
				<Flex wrap='wrap' mx='-10px'>
					{sections.flatMap((s) => s.items).map((item) => (
						<ShelfCard key={`${item.type}-${item.id}`} item={item} />
					))}
				</Flex>
			)}
		</Box>
	);
}
