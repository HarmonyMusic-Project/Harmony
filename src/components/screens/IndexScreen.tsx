'use client';

import { Center, Flex, Heading, Spacer } from '@chakra-ui/react';
import { useAtom } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { currentPageAtom } from '../../atoms/PageAtom';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { defaultMediaControls, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { useDebounce } from '../../hooks/useDebounce';
import { useIsWide } from '../../hooks/useIsWide';
import { useNav } from '../../hooks/useNav';
import { usePageUrlSync } from '../../hooks/usePageUrl';
import { isHostAtom } from '../general/AppFlow';
import FullLogoIcon from '../icons/FullLogoIcon';
import Controls from '../layout/Controls';
import HomeShelves from '../layout/HomeShelves';
import LeftMenu from '../layout/LeftMenu';
import Navbar from '../layout/Navbar';
import SearchView from '../layout/SearchView';
import PageTransition from '../general/PageTransition';
import PageView from '../pages/PageView';

export default function IndexScreen() {
	const [discordActivityStatus] = useAtom(discordActivityStatusAtom);
	const [searchInput, setSearchInput] = useState<string>('');
	const [currentMedia] = useAtom(currentMediaAtom);
	const [page] = useAtom(currentPageAtom);
	const { clear: clearPage } = useNav();
	usePageUrlSync(!discordActivityStatus.isActivity);
	const [mediaControls, setMediaControls] = useAtom(mediaControlsAtom);
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	const settledSearchInput = useDebounce(searchInput, 300);
	// Typing waits for a pause before searching; emptying the box (the X, or the logo) leaves the results at once,
	// or they would flash up on the way to Home.
	const debouncedSearchInput = searchInput ? settledSearchInput : '';
	const [isHost] = useAtom(isHostAtom);
	const [showControls, setShowControls] = useState(true);
	const prevMediaIdRef = useRef<string | null>(null);
	const hadMediaRef = useRef(false);
	const isLg = useIsWide();

	// Opening a page or searching puts the full-screen panel of a narrow window out of the way. Resizing alone leaves
	// the panel as it was, so these two don't run when only the width changes.
	useEffect(() => {
		if (page && isLg === false) {
			setMediaControls({
				...(mediaControls ?? defaultMediaControls),
				isSidePanelClosed: true
			});
		}
	}, [page]);

	// On phones the queue panel fills the whole screen, so keep it closed when playback starts
	// (the navbar button still opens it) instead of hiding the page the person was browsing.
	useEffect(() => {
		const hasMedia = !!currentMedia;
		if (hasMedia && !hadMediaRef.current && isLg === false) {
			setMediaControls({
				...(mediaControls ?? defaultMediaControls),
				isSidePanelClosed: true
			});
		}
		hadMediaRef.current = hasMedia;
	}, [currentMedia, isLg]);

	useEffect(() => {
		if (debouncedSearchInput && isLg === false) {
			setMediaControls({
				...(mediaControls ?? defaultMediaControls),
				isSidePanelClosed: true
			});
		}
	}, [debouncedSearchInput]);

	// Opening a search leaves whatever page was showing.
	useEffect(() => {
		if (debouncedSearchInput) clearPage();
	}, [debouncedSearchInput]);

	useEffect(() => {
		if (!isHost && currentMedia?.id && prevMediaIdRef.current && prevMediaIdRef.current !== currentMedia.id) {
			setShowControls(false);
			const timeout = setTimeout(() => setShowControls(true), 100);
			return () => clearTimeout(timeout);
		}
		prevMediaIdRef.current = currentMedia?.id || null;
	}, [currentMedia?.id, isHost]);

	// Which view is showing, so moving between Home, search and pages animates (but typing more of a search doesn't).
	const transitionKey = page ? `${page.kind}:${page.id}` : debouncedSearchInput ? 'search' : 'home';

	return (
		<Flex w='100%' h='100%' direction='column' overflow='hidden'>
			<Navbar searchInput={searchInput} setSearchInput={setSearchInput} />
			{!discordActivityStatus.isOverlay && (
				<Flex w='100%' h='100%' maxH='100%' overflow='hidden'>
					{(isLg ||
						(!currentMedia && Object.keys(currentPlaylist).length === 0) ||
						mediaControls?.isSidePanelClosed) &&
						(
							<PageTransition id={transitionKey}>
									{page ? (
										<PageView page={page} />
									) : debouncedSearchInput ? (
										<SearchView query={debouncedSearchInput} />
									) : (
										<HomeShelves />
									)}
							</PageTransition>
						)}
					<LeftMenu />
				</Flex>
			)}
			<Spacer />
			{currentMedia && showControls ? (
				<Controls />
			) : (
				discordActivityStatus.isOverlay && (
					<Center w='100%' h='100%'>
						<Flex direction='column' alignItems='center' gap='5px'>
							<FullLogoIcon width='auto' height='20px' color='#FFFFFF' />
							<Heading size='md'>Select a song to start.</Heading>
						</Flex>
					</Center>
				)
			)}
		</Flex>
	);
}
