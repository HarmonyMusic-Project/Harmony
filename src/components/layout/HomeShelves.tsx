'use client';

import { Box, Button, Center, Flex, Heading, Text } from '@chakra-ui/react';
import { useAtomValue, useStore } from 'jotai';
import { Fragment, memo, useCallback, useEffect, useRef, useState } from 'react';
import { accountAtom } from '../../atoms/AccountAtom';
import { listeningAtom, moodsAtom } from '../../atoms/ListeningAtom';
import { useForYou } from '../../hooks/useForYou';
import { useScrollFade } from '../../hooks/useScrollFade';
import { accountBridge } from '../../util/account';
import { type Home, type Shelf, api } from '../../util/api';
import { recordListen, topSeeds } from '../../util/listening';
import { rankChips, rankShelves, songsFirst } from '../../util/taste';
import { PAGE_GAP } from '../general/PageTransition';
import { CardShelfSkeleton, ChipsSkeleton, SongShelfSkeleton } from '../pages/Skeletons';
import LocalShelf from './home/LocalShelf';
import { hiddenScrollbar } from './home/ShelfCard';
import ShelfSectionView from './home/ShelfSection';
import { isSongShelf } from './home/ShelfSection';

const STALE_AFTER_MS = 5 * 60 * 1000;
const LEAD_SHELVES = 2;

// Survives HomeShelves unmounting (opening an album, searching), so coming back is instant
// instead of re-showing skeletons; stale data is refreshed in the background.
// `key` says whose feed it is: the account's own is never shown to a signed-out visitor, nor the other way round.
const memory: { home: Home | null; chip: string | null; at: number; key: 'in' | 'out' } = {
	home: null,
	chip: null,
	at: 0,
	key: 'out'
};

/** The kinds of the first shelves of a feed ("s" a shelf of songs, "c" of cards, a capital if it has a line above its title), kept for the next load's placeholders to match. */
const SHAPE_KEY = 'harmony-home-shape';

// The last feed is also kept between launches, so opening the app shows it at once while a fresh one loads.
const STORAGE_KEY = 'harmony-home';

function storedHome(): Home | null {
	try {
		const home = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Home | null;
		return home && Array.isArray(home.shelves) && home.shelves.length > 0 ? home : null;
	} catch {
		return null;
	}
}

// A shelf only draws again when its own data changes: loading more shelves, or the "loading" row at the bottom coming and going,
// would otherwise draw every shelf on the page again, each time, while it is being scrolled.
const ShelfSection = memo(ShelfSectionView);

function Greeting() {
	// Computed after mount: the server-rendered page has no idea of the visitor's date or timezone.
	const [now, setNow] = useState<Date | null>(null);
	useEffect(() => setNow(new Date()), []);

	const hour = now?.getHours() ?? 12;
	const greeting =
		hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

	return (
		<Box minH='52px'>
			<Text fontSize='sm' opacity={0.65} minH='20px'>
				{now?.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
			</Text>
			<Heading size={{ base: 'lg', md: 'xl' }}>{greeting}</Heading>
		</Box>
	);
}

export default memo(function HomeShelves() {
	const account = useAtomValue(accountAtom);
	const store = useStore();
	// In the desktop app the feed waits to hear whether there is an account, so it isn't fetched twice.
	const waiting = account.status === 'unknown' && !!accountBridge();
	const key = account.status === 'in' ? 'in' : 'out';
	const [home, setHome] = useState<Home | null>(memory.home);
	const [activeChip, setActiveChip] = useState<string | null>(memory.chip);
	const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(memory.home ? 'ready' : 'loading');
	const [loadingMore, setLoadingMore] = useState(false);
	const sentinel = useRef<HTMLDivElement>(null);
	const requestId = useRef(0);
	const chipsFade = useScrollFade();
	// Vertical: the top edge only fades once you've scrolled, so the first shelf isn't dimmed at rest.
	const vFade = useScrollFade({ axis: 'y', fade: 36 });
	// An account's feed is already its own, and a mood asks for something in particular.
	const { shelves: forYou, pending: forYouPending } = useForYou(!waiting && key === 'out' && !activeChip);

	const load = useCallback(async (params: string | null, background = false) => {
		const id = ++requestId.current;
		if (!background) setStatus('loading');
		const data = await api.content.getHome({ params: params ?? undefined });
		if (id !== requestId.current) return;

		if (!data) {
			// A failed background refresh keeps showing what we already have.
			if (!background) setStatus('error');
			return;
		}

		// The public feed is put in this listener's order as it arrives, so nothing moves once it is on screen.
		// An account's feed is already ordered for its owner.
		const own = memory.key === 'out';
		const chips = own && !params ? rankChips(data.chips, store.get(moodsAtom), Date.now()) : data.chips;
		const history = store.get(listeningAtom);
		const ranked = own ? rankShelves(data.shelves, history, Date.now()) : data.shelves;
		// With nothing played yet there are no shelves made for this listener, so the feed's own songs open the page.
		const opensWithSongs = own && !params && topSeeds(history, Date.now(), 1).length === 0;
		const next = {
			...data,
			// Keep the chip row when a mood is picked: its response doesn't include one.
			chips: params || chips.length === 0 ? (memory.home?.chips ?? chips) : chips,
			shelves: opensWithSongs ? songsFirst(ranked, isSongShelf) : ranked
		};
		Object.assign(memory, { home: next, chip: params, at: Date.now() });
		setHome(next);
		setStatus('ready');
		// The account's feed isn't kept between launches: it is personal, and a different account may open the app.
		if (!params && memory.key === 'out') {
			try {
				localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
				localStorage.setItem(
					SHAPE_KEY,
					next.shelves
						.slice(0, 3)
						.map((shelf) => {
							const kind = isSongShelf(shelf) ? 's' : 'c';
							// A capital for a shelf with a small line above its title, which is that much taller.
							return shelf.subtitle ? kind.toUpperCase() : kind;
						})
						.join('')
				);
			} catch {
				// Storage full or blocked: the next launch just loads from the network.
			}
		}
	}, []);

	useEffect(() => {
		if (waiting) return;
		if (memory.key !== key) {
			// Signed in or out since the feed was fetched.
			Object.assign(memory, { home: null, chip: null, at: 0, key });
			setHome(null);
			setActiveChip(null);
		}
		if (!memory.home) {
			// Read after mount: the statically built page can't know what this visitor saw last time.
			const stored = key === 'in' ? null : storedHome();
			if (stored) {
				Object.assign(memory, { home: stored, chip: null, at: 0 });
				setHome(stored);
				setStatus('ready');
			}
			load(null, !!stored);
		} else if (Date.now() - memory.at > STALE_AFTER_MS) load(memory.chip, true);
	}, [load, key, waiting]);

	// Kept in refs, so loading more doesn't hand the observer below a new function each time it starts and ends.
	const homeRef = useRef(home);
	homeRef.current = home;
	const loadingMoreRef = useRef(false);

	const loadMore = useCallback(async () => {
		const continuation = homeRef.current?.continuation;
		if (!continuation || loadingMoreRef.current) return;

		const id = requestId.current;
		loadingMoreRef.current = true;
		setLoadingMore(true);
		try {
			const next = await api.content.getHome({ continuation });
			if (id === requestId.current && next) {
				// Only what has just arrived is reordered: the shelves already there stay put.
				const more =
					memory.key === 'out'
						? rankShelves(next.shelves, store.get(listeningAtom), Date.now())
						: next.shelves;
				setHome((prev) => {
					if (!prev) return prev;
					const merged = { ...prev, shelves: [...prev.shelves, ...more], continuation: next.continuation };
					memory.home = merged;
					return merged;
				});
			}
		} finally {
			loadingMoreRef.current = false;
			setLoadingMore(false);
		}
	}, []);

	useEffect(() => {
		const el = sentinel.current;
		if (!el || status !== 'ready') return;

		const observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && loadMore(), {
			rootMargin: '400px'
		});
		observer.observe(el);
		return () => observer.disconnect();
		// Watched again when more has arrived (a fresh look, so it goes on loading while the end is still close).
	}, [loadMore, status, home?.continuation]);

	const feed = status === 'ready' ? (home?.shelves ?? []) : [];
	// How many of the feed's shelves come before the local files: none when there are recommendations above them already.
	const lead = forYou.length > 0 || forYouPending ? 0 : LEAD_SHELVES;

	return (
		<Flex direction='column' w='100%' h='100%' minW={0} minH={0}>
			<Box
				w='100%'
				flex='1'
				minH={0}
				overflowY='auto'
				overflowX='hidden'
				pl={{ base: '14px', md: '20px' }}
				pr={PAGE_GAP}
				pb='40px'
				display='flex'
				flexDirection='column'
				gap='28px'
				ref={vFade.ref}
				onScroll={vFade.onScroll}
				style={vFade.style}
			>
				<Greeting />

				{home && home.chips.length > 0 && (
					<Flex
						gap='8px'
						overflowX='auto'
						flexShrink={0}
						aria-label='Moods'
						ref={chipsFade.ref}
						onScroll={chipsFade.onScroll}
						style={chipsFade.style}
						sx={hiddenScrollbar}
					>
						{/* First of all, the way back from a mood: the Home page as it opens, recommendations and all. */}
						{[{ title: 'Made for you', params: null }, ...home.chips].map((chip) => (
							<Button
								key={chip.params ?? ''}
								size='sm'
								flexShrink={0}
								borderRadius='full'
								aria-pressed={activeChip === chip.params}
								variant={activeChip === chip.params ? 'solid' : 'outline'}
								onClick={() => {
									// Picking the one already showing changes nothing.
									if (activeChip === chip.params) return;
									setActiveChip(chip.params);
									if (chip.params) {
										const mood = { id: chip.title, name: chip.title, artistId: null };
										store.set(moodsAtom, (list) => recordListen(list, mood, 1, Date.now()));
									}
									load(chip.params);
								}}
							>
								{chip.title}
							</Button>
						))}
					</Flex>
				)}

				{/* Where the chips will be, so above the recommendations. */}
				{status === 'loading' && !home && <ChipsSkeleton />}

				{forYou.map((shelf) => (
					<ShelfSection key={`for-you-${shelf.title}`} shelf={shelf} />
				))}

				{/* Their place, until they are first made: two song shelves, the first with a line above its title. */}
				{forYouPending && (
					<>
						<Box flexShrink={0} pt='18px'>
							<SongShelfSkeleton />
						</Box>
						<SongShelfSkeleton />
					</>
				)}

				{status === 'loading' && (
					<>
						{/* The same kinds of shelf as last time (a script in the page's head says which), so what replaces them doesn't push the page. */}
						{[0, 1].map((slot) => (
							<Fragment key={slot}>
								<Box
									className={`shelf-sk shelf-sk-${slot}-song`}
									display='none'
									flexShrink={0}
									pt={`var(--shelf-sk-${slot}, 0px)`}
								>
									<SongShelfSkeleton />
								</Box>
								<Box
									className={`shelf-sk shelf-sk-${slot}-card`}
									flexShrink={0}
									pt={`var(--shelf-sk-${slot}, 0px)`}
								>
									<CardShelfSkeleton />
								</Box>
							</Fragment>
						))}
					</>
				)}

				{status === 'error' && (
					<Center flexDirection='column' gap='12px' py='80px'>
						<Heading size='md'>Couldn't load your feed.</Heading>
						<Button onClick={() => load(activeChip)}>Try again</Button>
					</Center>
				)}

				{feed.slice(0, lead).map((shelf, i) => (
					<ShelfSection key={`${shelf.title}-${i}`} shelf={shelf} />
				))}

				{/* After the music to discover, not before it. Also there when the feed fails: these play without a connection. */}
				{status !== 'loading' && !activeChip && <LocalShelf />}

				{feed.slice(lead).map((shelf, i) => (
					<ShelfSection key={`${shelf.title}-${i + lead}`} shelf={shelf} />
				))}

				{status === 'ready' && home?.shelves.length === 0 && (
					<Center py='80px'>
						<Heading size='md'>Nothing here yet.</Heading>
					</Center>
				)}

				<div ref={sentinel} style={{ height: 1, flexShrink: 0 }} />
				{loadingMore && <CardShelfSkeleton />}
			</Box>
		</Flex>
	);
});
