'use client';

import { Box, Button, Center, Flex, Heading, Spinner, Text } from '@chakra-ui/react';
import { useCallback, useEffect, useState } from 'react';
import type { HistorySection } from '../../types/pages';
import { accountHistory } from '../../util/account';
import TrackTable from './TrackTable';

type State = { sections: HistorySection[]; continuation?: string; status: 'loading' | 'ready' | 'error' };

// Kept between visits, so coming back shows it at once; it refreshes when the tab opens.
let memory: State | undefined;

/** What the account has played, newest first, in the groups YouTube Music puts it in. */
export default function HistoryList() {
	const [state, setState] = useState<State>(memory ?? { sections: [], status: 'loading' });
	const [loadingMore, setLoadingMore] = useState(false);

	const load = useCallback(async () => {
		const kept = memory;
		setState(kept ?? { sections: [], status: 'loading' });
		const page = await accountHistory();
		if (!page) {
			setState((current) => (kept ? current : { sections: [], status: 'error' }));
			return;
		}
		memory = { sections: page.sections, continuation: page.continuation, status: 'ready' };
		setState(memory);
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	const loadMore = async () => {
		if (!state.continuation || loadingMore) return;
		setLoadingMore(true);
		const page = await accountHistory(state.continuation);
		setLoadingMore(false);
		if (!page) return;
		// A group can carry on into the next page (the rest of "This week"), so a title already there is added to.
		const sections = [...state.sections];
		for (const section of page.sections) {
			const same = sections.find((existing) => existing.title === section.title);
			if (same) same.tracks = [...same.tracks, ...section.tracks];
			else sections.push(section);
		}
		memory = { sections, continuation: page.continuation, status: 'ready' };
		setState(memory);
	};

	if (state.status === 'loading') {
		return (
			<Center py='80px'>
				<Spinner size='xl' />
			</Center>
		);
	}
	if (state.status === 'error') {
		return (
			<Center flexDirection='column' gap='12px' py='80px'>
				<Heading size='md'>Couldn't load your history.</Heading>
				<Button onClick={() => void load()}>Try again</Button>
			</Center>
		);
	}
	if (state.sections.length === 0) {
		return (
			<Center py='80px'>
				<Text opacity={0.7}>Nothing played yet.</Text>
			</Center>
		);
	}

	return (
		<Flex direction='column' gap='24px'>
			{state.sections.map((section) => (
				<Box key={section.title}>
					<Heading size='md' mb='10px'>
						{section.title}
					</Heading>
					<TrackTable tracks={section.tracks} showThumb showAlbum />
				</Box>
			))}
			{state.continuation && (
				<Center>
					<Button
						variant='outline'
						borderRadius='full'
						isLoading={loadingMore}
						onClick={() => void loadMore()}
					>
						Show more
					</Button>
				</Center>
			)}
		</Flex>
	);
}
