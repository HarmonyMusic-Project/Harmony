'use client';

import { Box, Center, Flex, Heading, Spacer, Spinner } from '@chakra-ui/react';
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
import type { SearchResult } from '../../types/SearchResult';
import { ContentType } from '../../types/content/ContentType';
import type { Media } from '../../types/content/Media';
import { api } from '../../util/api';
import { isHostAtom } from '../general/AppFlow';
import FullLogoIcon from '../icons/FullLogoIcon';
import ContentList from '../layout/ContentList';
import Controls from '../layout/Controls';
import Feed from '../layout/Feed';
import HomeShelves from '../layout/HomeShelves';
import LeftMenu from '../layout/LeftMenu';
import Navbar from '../layout/Navbar';
import PageTransition from '../general/PageTransition';
import PageView from '../pages/PageView';

export default function IndexScreen() {
	const [discordActivityStatus] = useAtom(discordActivityStatusAtom);
	const [searchInput, setSearchInput] = useState<string>('');
	const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null);
	const [searchMediaResults, setSearchMediaResults] = useState<Media[] | null>(null);
	const [isSearchLoading, setIsSearchLoading] = useState(false);
	const [currentMedia] = useAtom(currentMediaAtom);
	const [page] = useAtom(currentPageAtom);
	const { clear: clearPage } = useNav();
	usePageUrlSync(!discordActivityStatus.isActivity);
	const [mediaControls, setMediaControls] = useAtom(mediaControlsAtom);
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	const searchCountRef = useRef(0);
	const debouncedSearchInput = useDebounce(searchInput, 300);
	const [isHost] = useAtom(isHostAtom);
	const [showControls, setShowControls] = useState(true);
	const prevMediaIdRef = useRef<string | null>(null);
	const hadMediaRef = useRef(false);
	const isLg = useIsWide();

	useEffect(() => {
		if (page && !isLg) {
			setMediaControls({
				...(mediaControls ?? defaultMediaControls),
				isSidePanelClosed: true
			});
		}
	}, [page, isLg]);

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
		if (debouncedSearchInput && !isLg) {
			setMediaControls({
				...(mediaControls ?? defaultMediaControls),
				isSidePanelClosed: true
			});
		}
	}, [debouncedSearchInput, isLg]);

	useEffect(() => {
		const searchEffect = async () => {
			if (!debouncedSearchInput) {
				setSearchResults(null);
				setSearchMediaResults(null);
				setIsSearchLoading(false);
				return;
			}

			const currentSearchCount = ++searchCountRef.current;

			setIsSearchLoading(true);
			clearPage();

			const [results, songs] = await Promise.all([
				api.content.search(debouncedSearchInput),
				api.content.mediaSearch(debouncedSearchInput)
			]);

			if (currentSearchCount === searchCountRef.current) {
				if (!results) {
					setSearchResults(null);
					setSearchMediaResults(null);
				} else {
					setSearchResults(results);
					setSearchMediaResults(songs);
				}

				setIsSearchLoading(false);
			}
		};

		searchEffect();
	}, [debouncedSearchInput]);

	useEffect(() => {
		if (!isHost && currentMedia?.id && prevMediaIdRef.current && prevMediaIdRef.current !== currentMedia.id) {
			setShowControls(false);
			const timeout = setTimeout(() => setShowControls(true), 100);
			return () => clearTimeout(timeout);
		}
		prevMediaIdRef.current = currentMedia?.id || null;
	}, [currentMedia?.id, isHost]);

	const content = searchResults;

	// Which view is showing, so moving between Home, search and pages animates (but typing more of a search doesn't).
	const transitionKey = page ? `${page.kind}:${page.id}` : debouncedSearchInput ? 'search' : 'home';

	// The two-column search layout (song cards + results list) needs real width, so it is only used
	// when the queue panel isn't docked beside it. Otherwise a single list avoids three cramped
	// side-by-side scrollers.
	const hasQueue = Object.keys(currentPlaylist).length > 0 || !!currentMedia;
	const isPanelDocked = hasQueue && !mediaControls?.isSidePanelClosed;
	const showSongGrid = !!isLg && !isPanelDocked && !!searchMediaResults;
	// Songs are already in the grid there, so don't list them twice.
	const listItems = showSongGrid && content ? content.filter((item) => item.type !== ContentType.Song) : content;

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
								{isSearchLoading ? (
							<Center w='100%' h='100%'>
								<Spinner size='xl' thickness='4px' />
							</Center>
						) : page ? (
							<PageView page={page} />
						) : !searchResults && !searchMediaResults && !debouncedSearchInput ? (
							<HomeShelves />
						) : content && content.length > 0 ? (
							searchResults || searchMediaResults ? (
								showSongGrid ? (
									<Flex w='100%' minH={0}>
										{searchMediaResults && <Feed items={searchMediaResults} />}
										{searchResults && listItems && (
											<Box
												p='20px'
												w='380px'
												minW='320px'
												flexShrink={0}
												style={{
													mask: 'linear-gradient(to top, transparent 0%, #000000 5%, #000000 95%, transparent 100%)',
													maskMode: 'alpha'
												}}
												overflowY='auto'
											>
												<ContentList items={listItems} />
											</Box>
										)}
									</Flex>
								) : (
									searchResults && (
										<Box
											p={{ base: '14px', md: '20px' }}
											w='100%'
											style={{
												mask: 'linear-gradient(to top, transparent 0%, #000000 5%, #000000 95%, transparent 100%)',
												maskMode: 'alpha'
											}}
											overflowY='auto'
										>
											<ContentList items={content} />
										</Box>
									)
								)
							) : null
						) : (
							<Center w='100%' h='100%'>
								<Heading>Sorry, no results found.</Heading>
							</Center>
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
