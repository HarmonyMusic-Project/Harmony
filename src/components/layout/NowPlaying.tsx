import { Flex, Heading, Spacer, Text } from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtomValue } from 'jotai';
import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { mixTransitionAtom } from '../../atoms/MixTransitionAtom';
import type { Media } from '../../types/content/Media';
import { getImageUrl } from '../../util/api';
import Image from '../general/FadeImage';
import { EntityLink } from '../pages/EntityLinks';

const spring = { type: 'spring', stiffness: 260, damping: 28 } as const;

/**
 * What a cover looks like: the song going, in a mix, is dimmed and greyed as it goes. The song that is playing is never
 * dimmed: an effect that takes seconds to wear off would leave it dark long after it had begun.
 */
const looks = {
	solo: { opacity: 1, filter: 'grayscale(0)' },
	out: { opacity: 0.4, filter: 'grayscale(0.9)' }
};

function Cover({ media, size, role, seconds }: { media: Media; size: number; role: 'solo' | 'out'; seconds: number }) {
	return (
		<motion.div
			// The mix's own pace: slow and even, over the whole of the overlap. Off it, a quick return to normal.
			initial={looks.solo}
			animate={looks[role]}
			transition={role === 'solo' ? { duration: 0.2 } : { duration: seconds, ease: 'easeInOut' }}
			style={{ width: size, height: size, borderRadius: 5, flexShrink: 0 }}
		>
			<Image
				width={60}
				height={60}
				src={getImageUrl(media.thumbnail ?? '')}
				alt=' '
				objectFit='cover'
				style={{ borderRadius: '5px', width: size, height: size, objectFit: 'cover', flexShrink: 0 }}
				referrerPolicy='no-referrer'
				unoptimized
			/>
		</motion.div>
	);
}

/**
 * The song in the player bar: its cover, name and artist. While a song is mixed into the next, the name goes and both covers
 * stand side by side: the one going greys and dims, the one coming brightens. Afterwards the one that has gone slides away and the name comes back.
 */
export default function NowPlaying({
	media,
	isOverlay,
	isTight,
	onContextMenu
}: {
	media: Media;
	isOverlay: boolean;
	isTight: boolean;
	onContextMenu: (event: MouseEvent) => void;
}) {
	const mix = useAtomValue(mixTransitionAtom);
	const mixing = !!mix && mix.to.id === media.id;
	const size = isTight ? 48 : 60;

	// The song changes a moment before the player says it is a mix (that is worked out right after). For that moment the
	// song that was playing is kept where it is, so it doesn't leave and come back.
	const [, redraw] = useState(0);
	const last = useRef({ media, held: null as Media | null, until: 0 });
	if (last.current.media.id !== media.id) last.current = { media, held: last.current.media, until: Date.now() + 80 };
	const holding = !mix && last.current.held && Date.now() < last.current.until ? last.current.held : null;
	useEffect(() => {
		if (!holding) return;
		const timer = setTimeout(() => redraw((n) => n + 1), 90);
		return () => clearTimeout(timer);
	}, [holding]);

	const outgoing = mixing ? mix.from : holding;
	// For the moment before it is known to be a mix, the song that was playing is only kept where it is, unchanged.
	const covers: { media: Media; role: 'solo' | 'out' }[] = outgoing
		? [
				{ media: outgoing, role: mixing ? 'out' : 'solo' },
				{ media, role: 'solo' }
			]
		: [{ media, role: 'solo' }];

	return (
		<Flex
			w={isOverlay ? '100%' : undefined}
			onContextMenu={onContextMenu}
			maxW={isOverlay ? undefined : { base: '100%', md: '36%', xl: '32%' }}
			flex={{ base: undefined, sm: 1, md: 'initial' }}
			minW={0}
			gap='12px'
			alignItems='center'
		>
			<Flex position='relative' gap='10px' alignItems='center' flexShrink={0}>
				<AnimatePresence initial={false} mode='popLayout'>
					{covers.map((cover) => (
						<motion.div
							key={cover.media.id}
							layout
							initial={{ opacity: 0, x: 28 }}
							animate={{ opacity: 1, x: 0 }}
							exit={{ opacity: 0, x: -28 }}
							transition={spring}
							style={{ display: 'flex' }}
						>
							<Cover media={cover.media} size={size} role={cover.role} seconds={mix?.seconds ?? 8} />
						</motion.div>
					))}
				</AnimatePresence>
			</Flex>

			<AnimatePresence initial={false} mode='wait'>
				{!outgoing && (
					<Flex
						key={media.id}
						as={motion.div}
						gap='4px'
						direction='column'
						minW={0}
						initial={{ y: -10, opacity: 0 }}
						animate={{ y: 0, opacity: 1 }}
						exit={{ y: 10, opacity: 0 }}
					>
						<Heading size={isOverlay ? 'xs' : isTight ? 'sm' : 'md'} noOfLines={isTight ? 1 : 2}>
							{media.name}
						</Heading>
						<Text fontSize={isOverlay || isTight ? 'sm' : undefined} noOfLines={1}>
							{media.album && (
								<>
									<EntityLink id={media.album.id}>{media.album.name}</EntityLink>
									{' - '}
								</>
							)}
							<EntityLink id={media.artist.id ?? ''}>{media.artist.name}</EntityLink>
						</Text>
					</Flex>
				)}
			</AnimatePresence>
			{isOverlay && <Spacer />}
		</Flex>
	);
}
