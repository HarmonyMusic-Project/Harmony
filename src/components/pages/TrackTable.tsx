'use client';

import { Box, Center, Grid, IconButton, Text } from '@chakra-ui/react';
import Image from '../general/FadeImage';
import { useAtomValue } from 'jotai';
import { memo, useCallback, useMemo } from 'react';
import { MdPlayArrow, MdPlaylistAdd } from 'react-icons/md';
import { currentMediaIdAtom } from '../../atoms/CurrentMediaAtom';
import { useQueueActions } from '../../hooks/useQueueActions';
import { useSongMenu } from '../../hooks/useSongMenu';
import type { Link, PageTrack } from '../../types/pages';
import { getImageUrl } from '../../util/api';
import formatDuration from '../../util/formatDuration';
import { trackToMedia } from '../../util/trackToMedia';
import SoundWave from '../general/content/SoundWave';
import { ArtistLinks, EntityLink } from './EntityLinks';

type Fallback = { thumbnail?: string; album?: Link | null; artists?: Link[] };

type Props = {
	tracks: PageTrack[];
	/** Art/album/artist to use for tracks that don't carry their own (an album's tracks have none). */
	fallback?: Fallback;
	/** Small cover beside each title. */
	showThumb?: boolean;
	/** The album column (hidden on an album's own page, where it'd repeat). */
	showAlbum?: boolean;
	showPlays?: boolean;
};

const Row = memo(function Row({
	track,
	index,
	playing,
	columns,
	fallback,
	showThumb,
	showAlbum,
	showPlays,
	onPlay,
	onAdd,
	onMenu
}: Readonly<
	{
		track: PageTrack;
		index: number;
		playing: boolean;
		columns: { base: string; md: string };
		onPlay: (index: number) => void;
		onAdd: (index: number) => void;
		onMenu: (event: React.MouseEvent, index: number) => void;
	} & Pick<Props, 'fallback' | 'showThumb' | 'showAlbum' | 'showPlays'>
>) {
	const art = track.thumbnail ?? fallback?.thumbnail ?? null;
	const artists = track.artists.length > 0 ? track.artists : (fallback?.artists ?? []);

	return (
		<Grid
			role='group'
			tabIndex={0}
			gridTemplateColumns={columns}
			alignItems='center'
			columnGap='12px'
			minH='56px'
			px='8px'
			borderRadius='10px'
			cursor='pointer'
			outline='none'
			transition='background 0.15s'
			_hover={{ bg: '#FFFFFF14' }}
			_focusVisible={{ boxShadow: '0 0 0 3px #FFFFFFAA' }}
			aria-label={`${track.name}. ${artists.map((a) => a.name).join(', ')}`}
			onClick={() => onPlay(index)}
			onContextMenu={(e: React.MouseEvent) => onMenu(e, index)}
			onKeyDown={(e: React.KeyboardEvent) => {
				if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
					e.preventDefault();
					onPlay(index);
				}
			}}
		>
			<Center w='28px' fontSize='sm' opacity={playing ? 1 : 0.7}>
				{playing ? (
					<SoundWave height={14} />
				) : (
					<>
						<Text as='span' _groupHover={{ display: 'none' }}>
							{index + 1}
						</Text>
						<Box display='none' _groupHover={{ display: 'block' }}>
							<MdPlayArrow fontSize='22px' />
						</Box>
					</>
				)}
			</Center>

			{showThumb && (
				<Box position='relative' w='44px' h='44px' borderRadius='6px' overflow='hidden' bg='#FFFFFF10' display={{ base: 'block', md: 'block' }}>
					{art && (
						<Image
							src={getImageUrl(art)}
							alt=''
							width={96}
							height={96}
							loading='lazy'
							style={{ width: '100%', height: '100%', objectFit: 'cover' }}
							referrerPolicy='no-referrer'
							unoptimized
						/>
					)}
				</Box>
			)}

			<Box minW={0}>
				<Text fontWeight={playing ? 700 : 600} noOfLines={1} fontSize={{ base: 'sm', md: 'md' }}>
					{track.name}
					{track.explicit && (
						<Text as='span' ml='6px' px='4px' fontSize='10px' borderRadius='3px' bg='#FFFFFF30' verticalAlign='middle' title='Explicit'>
							E
						</Text>
					)}
				</Text>
				<Text fontSize='xs' opacity={0.65} noOfLines={1}>
					<ArtistLinks artists={artists} />
				</Text>
			</Box>

			{showAlbum && (
				<Box display={{ base: 'none', md: 'block' }} minW={0}>
					<Text fontSize='sm' opacity={0.65} noOfLines={1}>
						{track.album && <EntityLink id={track.album.id}>{track.album.name}</EntityLink>}
					</Text>
				</Box>
			)}

			{showPlays && (
				<Box display={{ base: 'none', lg: 'block' }} minW={0}>
					<Text fontSize='sm' opacity={0.65} textAlign='right' noOfLines={1}>
						{track.plays?.replace(/\s*(plays|views)$/i, '')}
					</Text>
				</Box>
			)}

			<Text display={{ base: 'none', md: 'block' }} fontSize='sm' opacity={0.65} textAlign='right'>
				{track.duration > 0 ? formatDuration(track.duration) : ''}
			</Text>

			<IconButton
				size='sm'
				variant='ghost'
				aria-label='Add to queue'
				icon={<MdPlaylistAdd fontSize='22px' />}
				opacity={{ base: 1, md: 0 }}
				_groupHover={{ opacity: 1 }}
				_focusVisible={{ opacity: 1 }}
				onClick={(e) => {
					e.stopPropagation();
					onAdd(index);
				}}
			/>
		</Grid>
	);
});

export default function TrackTable({ tracks, fallback, showThumb = false, showAlbum: wantAlbum = false, showPlays: wantPlays = false }: Readonly<Props>) {
	// A column only appears when the tracks have something to put in it.
	const showAlbum = wantAlbum && tracks.some((t) => t.album);
	const showPlays = wantPlays && tracks.some((t) => t.plays);
	const { playMedia, addMedia } = useQueueActions();
	// Only changes when the song changes, so the table doesn't re-render for other player updates.
	const currentMediaId = useAtomValue(currentMediaIdAtom);
	const media = useMemo(() => tracks.map((t) => trackToMedia(t, fallback)), [tracks, fallback]);
	const openMenu = useSongMenu();
	const onMenu = useCallback((event: React.MouseEvent, index: number) => openMenu(event, media[index]), [openMenu, media]);

	// Stable callbacks, so the memoized rows aren't re-rendered by every parent render.
	const onPlay = useCallback((index: number) => playMedia(media, { start: index }), [playMedia, media]);
	const onAdd = useCallback(
		(index: number) => {
			const item = media[index];
			if (item) addMedia([item]);
		},
		[addMedia, media]
	);

	const columns = useMemo(() => {
		const wide = ['32px', showThumb && '48px', 'minmax(0,4fr)', showAlbum && 'minmax(0,3fr)', showPlays && '80px', '56px', '36px'];
		const narrow = ['28px', showThumb && '44px', 'minmax(0,1fr)', '36px'];
		return { base: narrow.filter(Boolean).join(' '), md: wide.filter((c) => c && c !== '80px').join(' '), lg: wide.filter(Boolean).join(' ') };
	}, [showThumb, showAlbum, showPlays]);

	return (
		<Box role='list' bg='#FFFFFF0D' borderRadius='12px' p='6px'>
			{tracks.map((track, i) => (
				<Row
					key={`${track.videoId}-${i}`}
					track={track}
					index={i}
					playing={currentMediaId === track.videoId}
					columns={columns as never}
					fallback={fallback}
					showThumb={showThumb}
					showAlbum={showAlbum}
					showPlays={showPlays}
					onPlay={onPlay}
					onAdd={onAdd}
					onMenu={onMenu}
				/>
			))}
		</Box>
	);
}
