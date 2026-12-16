'use client';

import { PAGE_GAP } from '../general/PageTransition';
import { Box, Button, Flex, Heading, IconButton, Text } from '@chakra-ui/react';
import Image from '../general/FadeImage';
import { Fragment, useMemo } from 'react';
import { MdPlayArrow, MdPlaylistAdd, MdShuffle } from 'react-icons/md';
import { useSetAtom } from 'jotai';
import { useEffect } from 'react';
import { pageImageAtom } from '../../atoms/PageImageAtom';
import { useQueueActions } from '../../hooks/useQueueActions';
import { useScrollFade } from '../../hooks/useScrollFade';
import type { CollectionPageData } from '../../types/pages';
import { getImageUrl } from '../../util/api';
import { trackToMedia } from '../../util/trackToMedia';
import ShelfSection from '../layout/home/ShelfSection';
import { ArtistLinks } from './EntityLinks';
import { BackButton, Expandable, Section } from './PageParts';
import TrackTable from './TrackTable';

// Fades the tint out on every side. Without the sideways fade it stopped dead where the page meets the open sidebar.
const TINT_MASK =
	'linear-gradient(to bottom, transparent 0%, #000000 18%, transparent 100%), linear-gradient(to right, transparent 0%, #000000 12%, #000000 70%, transparent 100%)';

/** An album, EP, single or playlist: cover, what it is and who it's by, play actions, and the tracks. */
export default function CollectionPage({ data }: Readonly<{ data: CollectionPageData }>) {
	const setPageImage = useSetAtom(pageImageAtom);
	useEffect(() => {
		setPageImage(data.thumbnail || null);
		return () => setPageImage(null);
	}, [data.thumbnail, setPageImage]);
	const { playMedia, addMedia } = useQueueActions();
	const fade = useScrollFade<HTMLDivElement>({ axis: 'y', fade: 36 });
	const isAlbum = data.type === 'ALBUM';

	const fallback = useMemo(
		() => (isAlbum ? { thumbnail: data.thumbnail, album: { id: data.id, name: data.name }, artists: data.artists } : undefined),
		[isAlbum, data.thumbnail, data.id, data.name, data.artists]
	);
	const media = useMemo(() => data.tracks.map((t) => trackToMedia(t, fallback)), [data.tracks, fallback]);

	// "Album • Daft Punk • 2013" — the artist links; a playlist's curator is plain text.
	const meta: React.ReactNode[] = [data.kind];
	if (data.artists.length > 0) meta.push(<ArtistLinks key='artists' artists={data.artists} />);
	else if (data.byline) meta.push(data.byline);
	if (data.year) meta.push(data.year);
	const counts = [data.viewsText, data.songsText, data.durationText].filter(Boolean).join(' • ');

	return (
		<Box ref={fade.ref} onScroll={fade.onScroll} style={fade.style} w='100%' h='100%' minW={0} overflowY='auto' overflowX='hidden' pb='40px' position='relative'>
			{/* A blurred copy of the cover tints the top of the page, as on YouTube Music. */}
			{data.thumbnail && (
				<Box position='absolute' top={0} left={0} right={0} h='380px' overflow='hidden' pointerEvents='none' opacity={0.45}
					style={{ maskImage: TINT_MASK, WebkitMaskImage: TINT_MASK, maskComposite: 'intersect', WebkitMaskComposite: 'source-in' }}>
					<Image
						src={getImageUrl(data.thumbnail)}
						alt=''
						fill
						style={{ objectFit: 'cover', filter: 'blur(60px) saturate(1.4)', transform: 'scale(1.4)' }}
						referrerPolicy='no-referrer'
						unoptimized
					/>
				</Box>
			)}

			<Flex position='relative' direction='column' gap='24px' pl={{ base: '14px', md: '20px' }} pr={PAGE_GAP}>
				<Flex>
					<BackButton />
				</Flex>

				<Flex gap={{ base: '16px', md: '28px' }} direction={{ base: 'column', md: 'row' }} align={{ base: 'center', md: 'flex-end' }}>
					<Box
						position='relative'
						flexShrink={0}
						w={{ base: '200px', md: '232px' }}
						sx={{ aspectRatio: '1 / 1' }}
						borderRadius='8px'
						overflow='hidden'
						bg='#FFFFFF10'
						boxShadow='0 16px 40px #00000080'
					>
						{data.thumbnail && (
							<Image
								src={getImageUrl(data.thumbnail)}
								alt=''
								fill
								priority
								style={{ objectFit: 'cover' }}
								referrerPolicy='no-referrer'
								unoptimized
							/>
						)}
					</Box>

					<Flex direction='column' gap='8px' minW={0} w='100%' align={{ base: 'center', md: 'flex-start' }} textAlign={{ base: 'center', md: 'left' }}>
						<Heading size={{ base: 'xl', md: '3xl' }} wordBreak='break-word' noOfLines={3}>
							{data.name}
						</Heading>
						<Text fontSize={{ base: 'sm', md: 'md' }} opacity={0.9}>
							{meta.map((part, i) => (
								<Fragment key={i}>
									{i > 0 && ' • '}
									{part}
								</Fragment>
							))}
						</Text>
						{counts && (
							<Text fontSize='sm' opacity={0.65}>
								{counts}
							</Text>
						)}
						<Flex gap='10px' wrap='wrap' mt='8px' justify={{ base: 'center', md: 'flex-start' }}>
							<Button
								bg='white'
								color='black'
								_hover={{ bg: '#E5E5E5' }}
								borderRadius='full'
								leftIcon={<MdPlayArrow fontSize='22px' />}
								isDisabled={media.length === 0}
								onClick={() => playMedia(media)}
							>
								Play
							</Button>
							<Button
								variant='outline'
								borderRadius='full'
								leftIcon={<MdShuffle fontSize='20px' />}
								isDisabled={media.length === 0}
								onClick={() => playMedia(media, { shuffle: true })}
							>
								Shuffle
							</Button>
							<IconButton
								variant='outline'
								isRound
								aria-label='Add all to queue'
								title='Add all to queue'
								icon={<MdPlaylistAdd fontSize='22px' />}
								isDisabled={media.length === 0}
								onClick={() => addMedia(media)}
							/>
						</Flex>
					</Flex>
				</Flex>

				<Expandable text={data.description} />

				<TrackTable
					tracks={data.tracks}
					fallback={fallback}
					showThumb={!isAlbum}
					showAlbum={!isAlbum}
					showPlays={isAlbum}
				/>

				{data.shelves.map((shelf, i) => (
					<ShelfSection key={`${shelf.title}-${i}`} shelf={shelf} />
				))}
			</Flex>
		</Box>
	);
}
