'use client';

import { Box, Center, Flex, Heading, Spacer } from '@chakra-ui/react';
import { atom, useAtom, useAtomValue, useSetAtom } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { viewEnterAfter, viewLeave } from '../../util/motion';
import { currentPageAtom } from '../../atoms/PageAtom';
import { pageImageAtom } from '../../atoms/PageImageAtom';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import type { Song } from '../../types/content/Song';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { videoModeAtom } from '../../atoms/VideoModeAtom';
import { visualizerModeAtom } from '../../atoms/VisualizerModeAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { defaultMediaControls, isSidePanelClosedAtom, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { useDebounce } from '../../hooks/useDebounce';
import { useIsWide } from '../../hooks/useIsWide';
import { useNav } from '../../hooks/useNav';
import { usePageUrlSync } from '../../hooks/usePageUrl';
import { isLocalId } from '../../util/localFiles';
import FullLogoIcon from '../icons/FullLogoIcon';
import HomeShelves from '../layout/HomeShelves';
import Navbar from '../layout/Navbar';
import SearchView from '../layout/SearchView';
import LocalFilesHost from '../general/LocalFilesHost';
import PageTransition from '../general/PageTransition';
import MiniPlayer from '../general/MiniPlayer';
import PageView from '../pages/PageView';
import { loadLater } from '../../util/loadLater';

// Every look's drawing code comes with it, so it is fetched once the app is up.
const [VisualizerView, preloadVisualizer] = loadLater(() => import('../general/VisualizerView'));

// The player and what goes with it: nothing of it shows until there is a song, so it doesn't hold up the first screen.
const [Controls, preloadControls] = loadLater(() => import('../layout/Controls'));
const [LeftMenu, preloadLeftMenu] = loadLater(() => import('../layout/LeftMenu'));
const [VideoView, preloadVideo] = loadLater(() => import('../general/VideoView'));

const currentMediaIdAtom = selectAtom(currentMediaAtom, (media) => media?.id ?? null);

const hasVideoFileAtom = atom((get) => !!(get(currentMediaAtom) as Song | null)?.video);
const hasPlaylistAtom = atom((get) => Object.keys(get(currentPlaylistAtom)).length > 0);

export default function IndexScreen() {
	const [discordActivityStatus] = useAtom(discordActivityStatusAtom);
	const [searchInput, setSearchInput] = useState<string>('');
	// Only which song and whether the panel is closed: the whole screen hangs off this component.
	const currentMediaId = useAtomValue(currentMediaIdAtom);
	const hasMedia = !!currentMediaId;
	const [page] = useAtom(currentPageAtom);
	const setPageImage = useSetAtom(pageImageAtom);
	// The background keeps the last page's picture while the next one loads (going from an album to another, or between
	// artists), and lets go of it once no page with a picture is open.
	useEffect(() => {
		if (!page || page.kind === 'library') setPageImage(null);
	}, [page, setPageImage]);
	const { clear: clearPage } = useNav();
	usePageUrlSync(!discordActivityStatus.isActivity);
	const isSidePanelClosed = useAtomValue(isSidePanelClosedAtom);
	const setMediaControls = useSetAtom(mediaControlsAtom);
	const hasPlaylist = useAtomValue(hasPlaylistAtom);
	useEffect(() => {
		for (const preload of [preloadControls, preloadLeftMenu, preloadVideo, preloadVisualizer]) preload();
	}, []);
	// From the first song or queue on it stays, to animate its way out.
	const hasPanel = hasMedia || hasPlaylist;
	const [hadPanel, setHadPanel] = useState(false);
	useEffect(() => {
		if (hasPanel) setHadPanel(true);
	}, [hasPanel]);
	// What was asked for outright (Enter, or a suggestion picked), which is searched for at once.
	const [wantedSearch, setWantedSearch] = useState('');
	const pausedSearchInput = useDebounce(searchInput, 250);
	const settledSearchInput = wantedSearch === searchInput ? searchInput : pausedSearchInput;
	// Typing waits for a pause before searching; emptying the box (the X, or the logo) leaves the results at once,
	// or they would flash up on the way to Home.
	const debouncedSearchInput = searchInput ? settledSearchInput : '';
	const hadMediaRef = useRef(false);
	const isLg = useIsWide();
	const videoMode = useAtomValue(videoModeAtom);
	const visualizerMode = useAtomValue(visualizerModeAtom);
	// A file from this device has a video only if it is a video file.
	const hasVideoFile = useAtomValue(hasVideoFileAtom);
	const showVideo = videoMode && hasMedia && (!isLocalId(currentMediaId) || hasVideoFile);
	const showVisualizer = visualizerMode && hasMedia;
	// Either one takes the place of the pages.
	const coversPage = showVideo || showVisualizer;
	// The song whose video has been asked for. Its video stays loaded, out of sight, until another song plays.
	const [videoFor, setVideoFor] = useState<string | null>(null);
	const keepVideo = showVideo || (!!currentMediaId && videoFor === currentMediaId);
	useEffect(() => {
		if (showVideo) setVideoFor(currentMediaId);
	}, [showVideo, currentMediaId]);
	const closeSidePanel = () =>
		setMediaControls((controls) => ({ ...(controls ?? defaultMediaControls), isSidePanelClosed: true }));

	// Opening a page or searching puts the full-screen panel of a narrow window out of the way. Resizing alone leaves
	// the panel as it was, so these two don't run when only the width changes.
	useEffect(() => {
		if (page && isLg === false) {
			closeSidePanel();
		}
	}, [page]);

	// On phones the queue panel fills the whole screen, so keep it closed when playback starts
	// (the navbar button still opens it) instead of hiding the page the person was browsing.
	useEffect(() => {
		if (hasMedia && !hadMediaRef.current && isLg === false) {
			closeSidePanel();
		}
		hadMediaRef.current = hasMedia;
	}, [hasMedia, isLg]);

	useEffect(() => {
		if (debouncedSearchInput && isLg === false) {
			closeSidePanel();
		}
	}, [debouncedSearchInput]);

	// In a narrow window the queue panel covers the page, and the video with it.
	useEffect(() => {
		if ((showVideo || showVisualizer) && isLg === false) closeSidePanel();
	}, [showVideo, showVisualizer]);

	// Opening a search leaves whatever page was showing.
	useEffect(() => {
		if (debouncedSearchInput) clearPage();
	}, [debouncedSearchInput]);

	const isPageShown = isLg || (!hasMedia && !hasPlaylist) || isSidePanelClosed;

	// Which view is showing, so moving between Home, search and pages animates (but typing more of a search doesn't).
	const transitionKey = page ? `${page.kind}:${page.id}` : debouncedSearchInput ? 'search' : 'home';

	return (
		<Flex w='100%' h='100%' direction='column' overflow='hidden'>
			<LocalFilesHost />
			<Navbar searchInput={searchInput} setSearchInput={setSearchInput} onSearch={setWantedSearch} />
			{!discordActivityStatus.isOverlay && (
				<Flex w='100%' h='100%' maxH='100%' overflow='hidden' position='relative'>
					{/* While the queue covers it in a narrow window the page stays where it is, only out of sight, so it keeps
					    its scroll position and any loaded video. */}
					<Box
						{...(isPageShown
							? { position: 'relative', flex: 1 }
							: { position: 'absolute', inset: 0, visibility: 'hidden', opacity: 0, pointerEvents: 'none' })}
						minW={0}
						h='100%'
					>
						{/* The page stays under the video, so it is where it was left when the video is put away. It comes and goes
						    the way a change of page does. */}
						<motion.div
							initial={false}
							animate={
								coversPage
									? { opacity: 0, y: -8, transition: viewLeave, transitionEnd: { visibility: 'hidden' } }
									: { opacity: 1, y: 0, visibility: 'inherit', transition: viewEnterAfter }
							}
							style={{ width: '100%', height: '100%', pointerEvents: coversPage ? 'none' : 'auto' }}
							aria-hidden={coversPage}
						>
							<PageTransition id={transitionKey}>
								{page ? (
									<PageView page={page} />
								) : debouncedSearchInput ? (
									<SearchView query={debouncedSearchInput} />
								) : (
									<HomeShelves />
								)}
							</PageTransition>
						</motion.div>
						{keepVideo && <VideoView isShown={showVideo} />}
						{/* Comes and goes the way the video does. */}
						<AnimatePresence>{showVisualizer && <VisualizerView key='visualizer' />}</AnimatePresence>
					</Box>
					{(hasPanel || hadPanel) && <LeftMenu />}
				</Flex>
			)}
			<Spacer />
			<MiniPlayer />
			{hasMedia ? (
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
