'use client';

import { PAGE_GAP } from '../general/PageTransition';
import { Box, Button, Center, Flex, Heading, IconButton, Spinner, Tab, TabIndicator, TabList, Tabs, Text } from '@chakra-ui/react';
import { atom, useAtomValue } from 'jotai';
import { memo, useEffect, useMemo, useState } from 'react';
import { MdPlayArrow, MdPlaylistAdd, MdPlaylistAddCheck, MdRadio, MdShuffle } from 'react-icons/md';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { canQueueAtom } from '../general/AppFlow';
import { useQueueActions } from '../../hooks/useQueueActions';
import { useScrollFade } from '../../hooks/useScrollFade';
import { useShelfAction } from '../../hooks/useShelfAction';
import { useEntityMenu } from '../../hooks/useEntityMenu';
import { useSongMenu } from '../../hooks/useSongMenu';
import { playReveal } from '../../util/motion';
import { shelfSong } from '../../util/shelfSong';
import QueueAddButton from '../general/content/QueueAddButton';
import { type SearchFilter, type SearchItem, type SearchPage, api, getImageUrl, sizedImage } from '../../util/api';
import { trackToMedia } from '../../util/trackToMedia';
import { keepLatest } from '../../util/keepLatest';
import { warmItem } from '../../util/warmPage';
import Image from '../general/FadeImage';
import SoundWave, { coverTreatment } from '../general/content/SoundWave';
import Skeleton from '../general/Skeleton';
import { LinkedText } from '../pages/EntityLinks';
import { hiddenScrollbar } from './home/ShelfCard';

const FILTERS: { label: string; filter: SearchFilter | null }[] = [
	{ label: 'All', filter: null },
	{ label: 'Songs', filter: 'songs' },
	{ label: 'Videos', filter: 'videos' },
	{ label: 'Albums', filter: 'albums' },
	{ label: 'Artists', filter: 'artists' },
	{ label: 'Playlists', filter: 'playlists' }
];

// Survives switching between chips and views, so going back to a search is instant.
const memory = new Map<string, SearchPage>();
const SEARCHES_KEPT = 30;

const asButton = (run: () => void) => ({
	role: 'group' as const,
	tabIndex: 0,
	cursor: 'pointer',
	outline: 'none',
	transition: 'background 0.2s',
	_focusVisible: { boxShadow: '0 0 0 3px #FFFFFFAA' },
	onClick: run,
	onKeyDown: (e: React.KeyboardEvent) => {
		if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
			e.preventDefault();
			run();
		}
	}
});

/** One result: art, title, and "Album • Daft Punk • 2013" underneath. */
const Row = memo(function Row({ item }: Readonly<{ item: SearchItem }>) {
	const { run, busy, isNowPlaying } = useShelfAction(item);
	const playable = item.type === 'SONG' || item.type === 'VIDEO';
	const openMenu = useSongMenu();
	const openEntityMenu = useEntityMenu();

	return (
		<Flex
			{...asButton(run)}
			{...warmItem(item)}
			onContextMenu={(e: React.MouseEvent) =>
				playable
					? openMenu(e, shelfSong(item))
					: openEntityMenu(e, item.type === 'ALBUM' || item.type === 'PLAYLIST' || item.type === 'ARTIST' ? { type: item.type, id: item.id, name: item.name } : null)
			}
			align='center'
			gap='16px'
			h='72px'
			px='10px'
			flexShrink={0}
			borderRadius='10px'
			opacity={busy ? 0.7 : 1}
			aria-label={`${item.name}. ${item.kind} ${item.subtitle}`}
			aria-busy={busy}
			_hover={{ bg: '#FFFFFF14' }}
			sx={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 72px' }}
		>
			<Box
				position='relative'
				sx={coverTreatment(isNowPlaying)}
				w='56px'
				h='56px'
				flexShrink={0}
				overflow='hidden'
				bg='#FFFFFF10'
				borderRadius={item.type === 'ARTIST' ? '50%' : '6px'}
			>
				{item.thumbnail && (
					<Image
						src={getImageUrl(sizedImage(item.thumbnail, 120))}
						alt=''
						width={112}
						height={112}
						loading='lazy'
						style={{ width: '100%', height: '100%', objectFit: 'cover' }}
						referrerPolicy='no-referrer'
						unoptimized
					/>
				)}
				{(playable || busy) && (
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
						{busy ? <Spinner size='sm' /> : isNowPlaying ? <SoundWave /> : <MdPlayArrow fontSize='30px' />}
					</Center>
				)}
			</Box>
			<Box minW={0} flex={1}>
				<Text fontWeight={isNowPlaying ? 700 : 600} noOfLines={1}>
					{item.name}
				</Text>
				<Text fontSize='sm' opacity={0.65} noOfLines={1}>
					{item.kind}
					{item.subtitle && ' • '}
					<LinkedText text={item.subtitle} links={item.links} />
				</Text>
			</Box>
			{playable && <QueueAddButton item={item} />}
		</Flex>
	);
});

/** The wide "top result" card: the best match on the left, a few of its songs on the right. */
function TopCard({ item, songs }: Readonly<{ item: SearchItem; songs: SearchItem[] }>) {
	const { run, busy, isNowPlaying } = useShelfAction(item);
	const { playMedia, addMedia } = useQueueActions();
	const canQueue = useAtomValue(canQueueAtom);
	const openMenu = useSongMenu();
	const openEntityMenu = useEntityMenu();
	// Whether this song is already in the queue, for the add button beside Play.
	const queuedId = item.videoId ?? item.id;
	const queuedAtom = useMemo(() => atom((get) => !!get(currentPlaylistAtom)[queuedId]), [queuedId]);
	const queued = useAtomValue(queuedAtom);
	const [loading, setLoading] = useState<'shuffle' | 'mix' | null>(null);
	const isArtist = item.type === 'ARTIST';
	// An artist's songs are listed without saying whose they are ("5:23 • 28M plays"), so once playing they would have no artist.
	const credited = useMemo(
		() =>
			isArtist
				? songs.map((song) => (song.links?.length ? song : { ...song, links: [{ id: item.id, name: item.name }] }))
				: songs,
		[songs, isArtist, item.id, item.name]
	);
	const playable = item.type === 'SONG' || item.type === 'VIDEO';

	// Shuffle plays the artist's songs in random order; a mix starts on the first and lets "up next" carry on.
	const playArtist = async (mode: 'shuffle' | 'mix') => {
		setLoading(mode);
		try {
			const data = await api.content.page.artist(item.id);
			const fallback = { artists: [{ id: item.id, name: item.name }] };
			const media = (data?.topSongs ?? []).map((t: Parameters<typeof trackToMedia>[0]) => trackToMedia(t, fallback));
			if (media.length === 0) return;
			await playMedia(mode === 'mix' ? [media[0]!] : media, { shuffle: mode === 'shuffle' });
		} finally {
			setLoading(null);
		}
	};

	return (
		<Flex direction={{ base: 'column', md: 'row' }} borderRadius='14px' overflow='hidden' bg='#FFFFFF12' flexShrink={0}>
			<Flex
				{...asButton(run)}
			{...warmItem(item)}
				// The same menu as the rows below: the song's, or the album's, playlist's or artist's.
				onContextMenu={(e: React.MouseEvent) =>
					playable
						? openMenu(e, shelfSong(item))
						: openEntityMenu(e, item.type === 'ALBUM' || item.type === 'PLAYLIST' || item.type === 'ARTIST' ? { type: item.type, id: item.id, name: item.name } : null)
				}
				flex='1'
				minW={0}
				align='center'
				gap='20px'
				p='20px'
				opacity={busy ? 0.7 : 1}
				_hover={{ bg: '#FFFFFF0C' }}
			>
				<Box
					position='relative'
					sx={coverTreatment(isNowPlaying)}
					w={{ base: '88px', md: '112px' }}
					h={{ base: '88px', md: '112px' }}
					flexShrink={0}
					overflow='hidden'
					bg='#FFFFFF10'
					borderRadius={isArtist ? '50%' : '8px'}
				>
					{item.thumbnail && (
						<Image
							src={getImageUrl(item.thumbnail)}
							alt=''
							width={224}
							height={224}
							style={{ width: '100%', height: '100%', objectFit: 'cover' }}
							referrerPolicy='no-referrer'
							unoptimized
						/>
					)}
					{isNowPlaying && (
						<Center position='absolute' inset={0}>
							<SoundWave height={28} />
						</Center>
					)}
				</Box>
				<Box minW={0}>
					<Heading size='md' noOfLines={2}>
						{item.name}
					</Heading>
					<Text mt='2px' fontSize='sm' opacity={0.7} noOfLines={2}>
						{item.kind}
						{item.subtitle && ' • '}
						<LinkedText text={item.subtitle} links={item.links} />
					</Text>
					<Flex gap='10px' mt='12px' wrap='wrap' onClick={(e) => e.stopPropagation()}>
						{isArtist ? (
							<>
								<Button
									size='sm'
									bg='white'
									color='black'
									_hover={{ bg: '#E5E5E5' }}
									borderRadius='full'
									leftIcon={<MdShuffle fontSize='18px' />}
									isLoading={loading === 'shuffle'}
									isDisabled={!canQueue}
									onClick={() => playArtist('shuffle')}
								>
									Shuffle
								</Button>
								<Button
									size='sm'
									variant='outline'
									borderRadius='full'
									leftIcon={<MdRadio fontSize='18px' />}
									isLoading={loading === 'mix'}
									isDisabled={!canQueue}
									onClick={() => playArtist('mix')}
								>
									Mix
								</Button>
							</>
						) : (
							<>
								<Button
									size='sm'
									bg='white'
									color='black'
									_hover={{ bg: '#E5E5E5' }}
									borderRadius='full'
									leftIcon={<MdPlayArrow fontSize='20px' />}
									isLoading={busy}
									onClick={run}
								>
									{playable ? 'Play' : 'Open'}
								</Button>
								{playable && canQueue && (
									// The best match is the one most often wanted next, so it can be queued from here, not only from its row.
									<IconButton
										size='sm'
										variant='outline'
										isRound
										aria-label={queued ? 'In the queue' : 'Add to queue'}
										title={queued ? 'In the queue' : 'Add to queue'}
										icon={queued ? <MdPlaylistAddCheck fontSize='20px' /> : <MdPlaylistAdd fontSize='20px' />}
										isDisabled={queued}
										onClick={() => addMedia([shelfSong(item)])}
									/>
								)}
							</>
						)}
					</Flex>
				</Box>
			</Flex>

			{songs.length > 0 && (
				<Flex direction='column' flex='1' minW={0} py='8px' px='6px' bg='#00000026'>
					{credited.map((song) => (
						<Row key={`${song.type}-${song.id}`} item={song} />
					))}
				</Flex>
			)}
		</Flex>
	);
}

function RowsSkeleton() {
	return (
		<Flex direction='column' flexShrink={0}>
			{[62, 48, 70, 55, 66, 44].map((width) => (
				<Flex key={width} align='center' gap='16px' h='72px' px='10px'>
					<Skeleton w='56px' h='56px' borderRadius='6px' flexShrink={0} />
					<Box flex={1}>
						<Skeleton h='14px' w={`${width}%`} mb='10px' borderRadius='4px' />
						<Skeleton h='12px' w={`${width - 22}%`} borderRadius='4px' />
					</Box>
				</Flex>
			))}
		</Flex>
	);
}

export default memo(function SearchView({ query }: Readonly<{ query: string }>) {
	const [filter, setFilter] = useState<SearchFilter | null>(null);
	const key = `${filter ?? 'all'}|${query.trim().toLowerCase()}`;
	const [page, setPage] = useState<SearchPage | null>(memory.get(key) ?? null);
	const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(memory.has(key) ? 'ready' : 'loading');
	const [attempt, setAttempt] = useState(0);
	const tabsFade = useScrollFade();
	const vFade = useScrollFade({ axis: 'y', fade: 36 });

	// A new search starts unfiltered again, like YouTube Music.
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
			keepLatest(memory, key, data, SEARCHES_KEPT);
			setPage(data);
			setStatus('ready');
		});

		return () => {
			cancelled = true;
		};
	}, [key, attempt]);

	const results = page?.results ?? [];
	const isEmpty = status === 'ready' && !page?.top && results.length === 0;

	return (
		<Box
			w='100%'
			h='100%'
			minH={0}
			overflowY='auto'
			overflowX='hidden'
			pl={{ base: '10px', md: '20px' }}
			pr={PAGE_GAP}
			pb='40px'
			ref={vFade.ref}
			onScroll={vFade.onScroll}
			style={vFade.style}
		>
			<Flex w='100%' direction='column' gap='16px'>
				{/* The same tabs as the queue panel: plain labels over a sliding underline. */}
				<Tabs
					isManual
					variant='unstyled'
					flexShrink={0}
					pt='8px'
					index={FILTERS.findIndex((f) => f.filter === filter)}
					onChange={(index) => setFilter(FILTERS[index]?.filter ?? null)}
				>
					<Box overflowX='auto' ref={tabsFade.ref} onScroll={tabsFade.onScroll} style={tabsFade.style} sx={hiddenScrollbar}>
						<TabList aria-label='Filter results' position='relative' pb='4px' w='max-content' minW='100%'>
							{FILTERS.map((f) => (
								<Tab key={f.label}>{f.label}</Tab>
							))}
							<TabIndicator bottom={0} height='2px' bg='white' borderRadius='1px' />
						</TabList>
					</Box>
				</Tabs>

				{status === 'loading' && <RowsSkeleton />}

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

				{status === 'ready' && (
					<>
						{!filter && page?.top && <TopCard item={page.top} songs={page.topItems ?? []} />}
						<Flex direction='column'>
							{results.map((item) => (
								<Row key={`${item.type}-${item.id}`} item={item} />
							))}
						</Flex>
					</>
				)}
			</Flex>
		</Box>
	);
});
