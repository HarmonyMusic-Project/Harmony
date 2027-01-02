'use client';

import { PAGE_GAP } from '../general/PageTransition';
import { Box, Button, Flex, Heading, Skeleton, Text } from '@chakra-ui/react';
import Image from '../general/FadeImage';
import { useMemo, useRef, useState } from 'react';
import { MdPlayArrow, MdRadio, MdShuffle } from 'react-icons/md';
import { useAtomValue, useSetAtom } from 'jotai';
import { canQueueAtom } from '../general/AppFlow';
import { useEffect } from 'react';
import { pageImageAtom } from '../../atoms/PageImageAtom';
import { useQueueActions } from '../../hooks/useQueueActions';
import { useScrollFade } from '../../hooks/useScrollFade';
import type { ArtistPageData } from '../../types/pages';
import { getImageUrl } from '../../util/api';
import { trackToMedia } from '../../util/trackToMedia';
import ShelfSection from '../layout/home/ShelfSection';
import { BackButton, Expandable, Section } from './PageParts';
import TrackTable from './TrackTable';
import SubscribeButton from './SubscribeButton';

export default function ArtistPage({ data }: Readonly<{ data: ArtistPageData }>) {
	const setPageImage = useSetAtom(pageImageAtom);
	useEffect(() => {
		// Not cleared on the way out: the next page's picture replaces it, so the background doesn't fall back to the song's
		// cover while that page loads. The screen clears it when no page is open.
		setPageImage(data.thumbnail || null);
	}, [data.thumbnail, setPageImage]);
	const { playMedia } = useQueueActions();
	const canQueue = useAtomValue(canQueueAtom);
	const fade = useScrollFade<HTMLDivElement>({ axis: 'y', fade: 36 });
	// Whether the banner is showing, so the darkening over it only comes in with it and the skeleton under it can be seen.
	const [bannerLoaded, setBannerLoaded] = useState(false);
	const banner = useRef<HTMLImageElement>(null);
	useEffect(() => {
		setBannerLoaded(!!banner.current?.complete && banner.current.naturalWidth > 0);
	}, [data.banner]);

	const fallback = useMemo(() => ({ artists: [{ id: data.id, name: data.name }] }), [data.id, data.name]);
	const media = useMemo(() => data.topSongs.map((t) => trackToMedia(t, fallback)), [data.topSongs, fallback]);
	const stats = [data.subscribers && `${data.subscribers} subscribers`, data.monthly].filter(Boolean).join(' • ');

	return (
		<Box ref={fade.ref} onScroll={fade.onScroll} style={fade.style} w='100%' h='100%' minW={0} overflowY='auto' overflowX='hidden' pl={{ base: '14px', md: '20px' }} pr={PAGE_GAP} pb='40px'>
			{/* Hero: the wide banner with the name, numbers and actions over a darkening gradient. */}
			<Box
				position='relative'
				h='clamp(260px, 42vh, 420px)'
				overflow='hidden'
				borderRadius='16px'
				// Draws the picture and its darkening as one, then rounds the corners once. Rounded one by one, the two edges
				// don't quite cover each other and the picture shows through as a light rim.
				sx={{ WebkitMaskImage: 'linear-gradient(#000000, #000000)', maskImage: 'linear-gradient(#000000, #000000)' }}
			>
				{data.banner && (
					<>
						{/* The same pulsing layer as the page's skeleton, under the picture until it has loaded and faded in. */}
						<Skeleton position='absolute' inset={0} />
						<Image
							ref={banner}
							onLoad={() => setBannerLoaded(true)}
							src={getImageUrl(data.banner)}
							alt=''
							fill
							priority
							style={{ objectFit: 'cover', objectPosition: 'center 25%' }}
							referrerPolicy='no-referrer'
							unoptimized
						/>
					</>
				)}
				<Box
					position='absolute'
					inset={0}
					bg='linear-gradient(to bottom, #00000066 0%, transparent 35%, #000000E6 100%)'
					// Without a banner there is no skeleton to show, so it is there from the start.
					opacity={bannerLoaded || !data.banner ? 1 : 0}
					transition='opacity 0.35s ease'
				/>

				<Box position='absolute' top={{ base: '12px', md: '16px' }} left={{ base: '12px', md: '16px' }}>
					<BackButton floating />
				</Box>

				<Flex
					position='absolute'
					left={0}
					right={0}
					bottom={0}
					direction='column'
					gap='12px'
					px={{ base: '16px', md: '28px' }}
					pb={{ base: '16px', md: '24px' }}
				>
					{/* The shadow goes on a wrapper: the heading clips to its lines, which cut a shadow of its own off. */}
					<Box filter='drop-shadow(0 2px 16px #000000AA)'>
						<Heading size={{ base: '2xl', md: '4xl' }} lineHeight={1.15} noOfLines={2}>
							{data.name}
						</Heading>
					</Box>
					{stats && (
						<Text fontSize='sm' opacity={0.85}>
							{stats}
						</Text>
					)}
					<Flex gap='10px' wrap='wrap'>
						<Button
							size={{ base: 'sm', md: 'md' }}
							bg='white'
							color='black'
							_hover={{ bg: '#E5E5E5' }}
							borderRadius='full'
							leftIcon={<MdPlayArrow fontSize='22px' />}
							isDisabled={!canQueue || media.length === 0}
							onClick={() => playMedia(media)}
						>
							Play
						</Button>
						<Button
							size={{ base: 'sm', md: 'md' }}
							variant='outline'
							borderRadius='full'
							leftIcon={<MdShuffle fontSize='20px' />}
							isDisabled={!canQueue || media.length === 0}
							onClick={() => playMedia(media, { shuffle: true })}
						>
							Shuffle
						</Button>
						<Button
							size={{ base: 'sm', md: 'md' }}
							variant='outline'
							borderRadius='full'
							leftIcon={<MdRadio fontSize='20px' />}
							isDisabled={!canQueue || media.length === 0}
							// A radio is the first song followed by what plays next, which the player queues itself.
							onClick={() => media[0] && playMedia([media[0]])}
						>
							Radio
						</Button>
						<SubscribeButton artistId={data.id} />
					</Flex>
				</Flex>
			</Box>

			<Flex direction='column' gap='32px' pt='24px'>
				{data.topSongs.length > 0 && (
					<Section title='Top songs'>
						<TrackTable tracks={data.topSongs} fallback={fallback} showThumb showAlbum showPlays />
					</Section>
				)}

				{data.shelves.map((shelf, i) => (
					<ShelfSection key={`${shelf.title}-${i}`} shelf={shelf} />
				))}

				{data.description && (
					<Section title='About'>
						<Expandable text={data.description} lines={5} />
					</Section>
				)}
			</Flex>
		</Box>
	);
}
