import { Flex, Heading, Spacer, Text } from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtomValue, useSetAtom } from 'jotai';
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { mixSettledAtom, mixTransitionAtom } from '../../atoms/MixTransitionAtom';
import type { Media } from '../../types/content/Media';
import { getImageUrl } from '../../util/api';
import { isLocalId } from '../../util/localFiles';
import LocalBadge from '../general/content/LocalBadge';
import Image from '../general/FadeImage';
import { EntityLink, LinkedText, SongLink } from '../pages/EntityLinks';
import CoverBridge from './CoverBridge';

const spring = { type: 'spring', stiffness: 260, damping: 28 } as const;

/**
 * What a cover looks like: the song going, in a mix, is dimmed and greyed as it goes. The song that is playing is never
 * dimmed: an effect that takes seconds to wear off would leave it dark long after it had begun.
 */
const looks = {
	solo: { opacity: 1, filter: 'grayscale(0)' },
	out: { opacity: 0.4, filter: 'grayscale(0.9)' }
};

/**
 * How long, after a mix, the bar keeps the two places as they were, while the bridge finishes what it is doing (the last
 * pieces landing) instead of being cut off. The going cover has by then dissolved into the coming one, which then glides to
 * where the one song's cover sits.
 */
const FINALE_MS = 1400;
/** The same when the bridge has already finished (the coming cover is whole): there is nothing to wait for. */
const FINALE_QUICK_MS = 850;
const FINALE_QUICK_GLIDE_AFTER = 0.05;
/** How long into that the coming cover starts to glide left, once the last pieces are landing. */
const FINALE_GLIDE_AFTER = 0.65;

function CoverImage({ media, size }: { media: Media; size: number }) {
	return (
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
	);
}

function Cover({
	media,
	size,
	role,
	seconds,
	hidden
}: {
	media: Media;
	size: number;
	role: 'solo' | 'out';
	seconds: number;
	/** This copy of the cover is not shown: the mix's bridge is drawing it itself (breaking it up, or building it). */
	hidden: boolean;
}) {
	return (
		<motion.div
			// The mix's own pace: slow and even, over the whole of the overlap. Off it, a quick return to normal.
			initial={hidden ? { ...looks.solo, opacity: 0 } : looks.solo}
			animate={hidden ? { ...looks[role], opacity: 0 } : looks[role]}
			transition={
				hidden
					? { duration: role === 'solo' ? 0 : 0.1 }
					: role === 'solo'
						? { duration: 0.2 }
						: { duration: seconds, ease: 'easeInOut' }
			}
			style={{ width: size, height: size, borderRadius: 5, flexShrink: 0 }}
		>
			<CoverImage media={media} size={size} />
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
	onContextMenu,
	actions,
	onOpenVisualizer
}: {
	media: Media;
	isOverlay: boolean;
	isTight: boolean;
	onContextMenu: (event: MouseEvent) => void;
	/** Buttons beside the name (like and dislike). */
	actions?: ReactNode;
	/** Clicking the cover or the name opens the visualizer. */
	onOpenVisualizer?: () => void;
}) {
	const openProps = onOpenVisualizer
		? {
				role: 'button' as const,
				tabIndex: 0,
				title: 'Open visualizer',
				onClick: onOpenVisualizer,
				onKeyDown: (event: React.KeyboardEvent) => {
					if (event.key === 'Enter' || event.key === ' ') {
						event.preventDefault();
						onOpenVisualizer();
					}
				},
			}
		: {};
	const playing = useAtomValue(mixTransitionAtom);
	// The bar's own part of a mix is over as soon as the bridge has done (it is capped in length), though the audio goes on.
	const [visualDone, setVisualDone] = useState(false);
	useEffect(() => {
		if (!playing) setVisualDone(false);
	}, [playing]);
	// The slider shows the coming song from the same moment as the cover and the name.
	const setSettled = useSetAtom(mixSettledAtom);
	useEffect(() => {
		setSettled(visualDone);
		return () => setSettled(false);
	}, [visualDone, setSettled]);
	const mix = playing && !visualDone ? playing : null;
	const mixing = !!mix && mix.to.id === media.id;
	const size = isTight ? 48 : 60;
	// The space between the two covers during a mix, for the pieces to cross.
	const gapSize = isTight ? 32 : 44;
	const [bridgeReady, setBridgeReady] = useState(false);
	useEffect(() => {
		if (!mixing) setBridgeReady(false);
	}, [mixing]);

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

	// When a mix has just finished: the going cover has dissolved into the coming one, which stays where it is a moment.
	const previousMix = useRef(mix);
	// The last mix there was, for the bridge to finish with after the mix is over.
	const lastMix = useRef(mix);
	if (mix) lastMix.current = mix;
	const finaleRef = useRef<{ from: Media; until: number; quick: boolean } | null>(null);
	if (previousMix.current && !mix && previousMix.current.to.id === media.id) {
		finaleRef.current = {
			from: previousMix.current.from,
			// If the bridge has done, the coming cover is whole already: it glides at once. If the mix ended first, the last
			// pieces are still landing.
			quick: visualDone,
			until: Date.now() + (visualDone ? FINALE_QUICK_MS : FINALE_MS)
		};
	}
	if (mix) finaleRef.current = null;
	previousMix.current = mix;
	const finale = finaleRef.current && Date.now() < finaleRef.current.until ? finaleRef.current : null;
	useEffect(() => {
		if (!finale) return;
		const timer = setTimeout(() => redraw((n) => n + 1), Math.max(0, finale.until - Date.now()) + 20);
		return () => clearTimeout(timer);
	}, [finale]);

	const outgoing = mixing ? mix.from : holding;
	// Whose name is shown: the going song's through a mix (and for the moment before it is known to be one), else the song's.
	const titled = outgoing ?? media;
	// Through a mix the name only fades. An ordinary change of song keeps its own slide.
	const still = mixing || !!finale;
	// For the moment before it is known to be a mix, the song that was playing is only kept where it is, unchanged.
	// For that moment the new song's cover is not shown yet either: it comes in with the slide of a plain change of song, or,
	// if it turns out to be a mix, is built by the bridge. (Showing it beside the old one for a moment would make the row
	// jump as soon as the old one left.)
	const covers: { media: Media; role: 'solo' | 'out' }[] = mixing
		? [
				{ media: mix.from, role: 'out' },
				{ media, role: 'solo' }
			]
		: holding
			? [{ media: holding, role: 'solo' }]
			: [{ media, role: 'solo' }];

	return (
		<Flex
			// Where the whole group sits can change when the name does (on a phone it is centred, and a longer or shorter name moves
			// it): that move is animated, position only, rather than a jump.
			as={motion.div}
			{...({ layout: 'position' } as object)}
			w={isOverlay ? '100%' : undefined}
			onContextMenu={onContextMenu}
			maxW={isOverlay ? undefined : { base: '100%', md: '36%', xl: '32%' }}
			flex={{ base: undefined, sm: 1, md: 'initial' }}
			minW={0}
			gap='12px'
			alignItems='center'
		>
			<Flex
				position='relative'
				gap={finale ? '0px' : mixing ? `${gapSize}px` : '10px'}
				// While spread for a mix the row keeps the width of one cover: the extra covers reach out over the name's place rather
				// than pushing it along.
				w={mixing || finale ? `${size}px` : undefined}
				alignItems='center'
				flexShrink={0}
			>
				{finale ? (
					<>
						{/* The place the going cover was: it has dissolved, and now closes up so the coming cover glides to the left. */}
						<motion.div
							initial={{ width: size + gapSize }}
							animate={{ width: 0 }}
							transition={{
								delay: finale.quick ? FINALE_QUICK_GLIDE_AFTER : FINALE_GLIDE_AFTER,
								duration: 0.45,
								ease: [0.4, 0, 0.2, 1]
							}}
							style={{ height: size, flexShrink: 0 }}
						/>
						{/* The bridge is still building it from the pieces landing; its own picture comes in under it at the end. */}
						<motion.div
							initial={{ opacity: 0 }}
							animate={{ opacity: 1 }}
							transition={{ delay: finale.quick ? 0.3 : 0.85, duration: 0.3 }}
							style={{ width: size, height: size, flexShrink: 0 }}
						>
							<CoverImage media={media} size={size} />
						</motion.div>
					</>
				) : (
					<AnimatePresence initial={false} mode='popLayout'>
						{covers.map((cover) => (
							<motion.div
								key={cover.media.id}
								// Position only: a layout animation that also scales would squash the picture while it moves.
								layout='position'
								initial={{ opacity: 0, x: 28 }}
								animate={{ opacity: 1, x: 0 }}
								exit={{ opacity: 0, x: -28 }}
								transition={spring}
								style={{ display: 'flex', cursor: onOpenVisualizer ? 'pointer' : undefined }}
								{...openProps}
							>
								<Cover
									media={cover.media}
									size={size}
									role={cover.role}
									seconds={mix?.seconds ?? 8}
									hidden={cover.media.id === media.id ? mixing : mixing && bridgeReady}
								/>
							</motion.div>
						))}
					</AnimatePresence>
				)}
				{(mixing || finale) && lastMix.current && (
					<CoverBridge
						from={lastMix.current.from}
						to={lastMix.current.to}
						seconds={lastMix.current.seconds}
						ending={!mixing}
						width={size * 2 + gapSize}
						onReady={() => setBridgeReady(true)}
						onDone={() => setVisualDone(true)}
					/>
				)}
			</Flex>

			<AnimatePresence initial={false} mode='wait'>
				<motion.div
					key={titled.id}
					// Through a mix the name stays in its place and only fades: out with the going song, and in again, once the
					// coming cover is built, with the coming song. It never moves.
					initial={still ? { opacity: 0 } : { y: -6, opacity: 0 }}
					animate={mixing ? { y: 0, opacity: 0 } : { y: 0, opacity: 1 }}
					transition={
						mixing
							? { duration: 0.4, ease: 'easeOut' }
							: { delay: finale ? (finale.quick ? 0.4 : 0.7) : 0, duration: 0.25, ease: 'easeOut' }
					}
					exit={
						still
							? { opacity: 0, transition: { duration: 0.05 } }
							: { y: 6, opacity: 0, transition: { duration: 0.15, ease: 'easeIn' } }
					}
					style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '12px' }}
				>
					<Flex gap='4px' direction='column' minW={0}>
						<Heading size={isOverlay ? 'xs' : isTight ? 'sm' : 'md'} noOfLines={1} cursor={onOpenVisualizer ? 'pointer' : undefined} onClick={onOpenVisualizer}>
							<SongLink id={titled.id}>{titled.name}</SongLink>
						</Heading>
						<Text fontSize={isOverlay || isTight ? 'sm' : undefined} noOfLines={1}>
							{titled.album && (
								<>
									<EntityLink id={titled.album.id}>{titled.album.name}</EntityLink>
									{' - '}
								</>
							)}
							{titled.artists && titled.artists.length > 0 ? (
								// Each artist of the song is its own link (the ones with no page are found by name).
								<LinkedText text={titled.artist.name} links={titled.artists} namesAreArtists />
							) : (
								<EntityLink id={titled.artist.id ?? ''}>{titled.artist.name}</EntityLink>
							)}
							{isLocalId(titled.id) && <LocalBadge ml='8px' verticalAlign='middle' />}
						</Text>
					</Flex>
					{/* Like and dislike come and go with the name. */}
					{actions}
				</motion.div>
			</AnimatePresence>
			{isOverlay && <Spacer />}
		</Flex>
	);
}
