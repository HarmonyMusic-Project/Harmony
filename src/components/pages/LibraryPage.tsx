'use client';

import { Box, Button, Center, Flex, Heading, Spinner, Tab, TabList, Tabs, Text } from '@chakra-ui/react';
import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useState } from 'react';
import { accountAtom } from '../../atoms/AccountAtom';
import { useAccountActions } from '../../hooks/useAccountSync';
import { useScrollFade } from '../../hooks/useScrollFade';
import type { ShelfItem } from '../../util/api';
import { type LibraryTab, accountLibrary } from '../../util/account';
import { PAGE_GAP } from '../general/PageTransition';
import { ShelfCard } from '../layout/home/ShelfCard';
import HistoryList from './HistoryList';
import { BackButton } from './PageParts';

/** The library's own lists, and the account's history beside them. */
type TabId = LibraryTab | 'history';

const TABS: { id: TabId; title: string }[] = [
	{ id: 'playlists', title: 'Playlists' },
	{ id: 'albums', title: 'Albums' },
	{ id: 'artists', title: 'Artists' },
	{ id: 'history', title: 'History' }
];

// What YouTube Music keeps under the account's likes, which its playlist list doesn't spell out.
const LIKED_SONGS: ShelfItem = { type: 'PLAYLIST', id: 'LM', playlistId: 'LM', name: 'Liked songs', subtitle: 'Auto playlist', thumbnail: '' };

type State = { items: ShelfItem[]; continuation?: string; status: 'loading' | 'ready' | 'error' };

// Kept between visits, so coming back shows the lists at once; they refresh when the page opens.
const memory = new Map<LibraryTab, State>();

/** The account's library: its playlists, saved albums and artists it follows. */
export default function LibraryPage() {
	const account = useAtomValue(accountAtom);
	const { signIn } = useAccountActions();
	const [tab, setTab] = useState<TabId>('playlists');
	const [state, setState] = useState<State>(memory.get('playlists') ?? { items: [], status: 'loading' });
	const [loadingMore, setLoadingMore] = useState(false);
	const fade = useScrollFade<HTMLDivElement>({ axis: 'y', fade: 36 });

	const load = useCallback(async (which: LibraryTab) => {
		const kept = memory.get(which);
		setState(kept ?? { items: [], status: 'loading' });

		const page = await accountLibrary(which);
		if (!page) {
			setState((current) => (kept ? current : { items: [], status: 'error' }));
			return;
		}
		const items = which === 'playlists' ? [LIKED_SONGS, ...page.items.filter((item) => item.id !== 'LM')] : page.items;
		const next: State = { items, continuation: page.continuation, status: 'ready' };
		memory.set(which, next);
		setState(next);
	}, []);

	useEffect(() => {
		if (account.status === 'in' && tab !== 'history') void load(tab);
	}, [account.status, tab, load]);

	const loadMore = async () => {
		if (tab === 'history' || !state.continuation || loadingMore) return;
		setLoadingMore(true);
		const page = await accountLibrary(tab, state.continuation);
		setLoadingMore(false);
		if (!page) return;
		const next: State = { items: [...state.items, ...page.items], continuation: page.continuation, status: 'ready' };
		memory.set(tab, next);
		setState(next);
	};

	return (
		<Box ref={fade.ref} onScroll={fade.onScroll} style={fade.style} w='100%' h='100%' minW={0} overflowY='auto' overflowX='hidden' pb='40px'>
			<Flex direction='column' gap='20px' pl={{ base: '14px', md: '20px' }} pr={PAGE_GAP}>
				<Flex align='center' gap='12px'>
					<BackButton />
					<Heading size={{ base: 'lg', md: 'xl' }}>Library</Heading>
				</Flex>

				{account.status !== 'in' ? (
					<Center flexDirection='column' gap='12px' py='80px'>
						<Text opacity={0.7}>Sign in with Google to see your library.</Text>
						<Button bg='white' color='black' borderRadius='full' _hover={{ bg: '#E5E5E5' }} onClick={() => signIn()}>
							Sign in with Google
						</Button>
					</Center>
				) : (
					<>
						<Tabs index={TABS.findIndex((t) => t.id === tab)} onChange={(i) => setTab(TABS[i]!.id)} variant='unstyled'>
							<TabList gap='8px'>
								{TABS.map((t) => (
									<Tab key={t.id} borderRadius='full' px='16px' py='6px' bg='#FFFFFF10' _selected={{ bg: 'white', color: 'black' }}>
										{t.title}
									</Tab>
								))}
							</TabList>
						</Tabs>

						{tab === 'history' ? (
							<HistoryList />
						) : (
							<>
						{state.status === 'loading' && (
							<Center py='80px'>
								<Spinner size='xl' />
							</Center>
						)}
						{state.status === 'error' && (
							<Center flexDirection='column' gap='12px' py='80px'>
								<Heading size='md'>Couldn't load your library.</Heading>
								<Button onClick={() => load(tab)}>Try again</Button>
							</Center>
						)}
						{state.status === 'ready' && state.items.length === 0 && (
							<Center py='80px'>
								<Text opacity={0.7}>Nothing here yet.</Text>
							</Center>
						)}
						{state.status === 'ready' && state.items.length > 0 && (
							<Flex wrap='wrap' mx='-10px'>
								{state.items.map((item) => (
									<ShelfCard key={`${item.type}-${item.id}`} item={item} />
								))}
							</Flex>
						)}
						{state.continuation && (
							<Center>
								<Button variant='outline' borderRadius='full' isLoading={loadingMore} onClick={loadMore}>
									Show more
								</Button>
							</Center>
						)}
							</>
						)}
					</>
				)}
			</Flex>
		</Box>
	);
}
