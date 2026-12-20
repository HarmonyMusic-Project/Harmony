'use client';

import { Box, Fade } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import ColorThief from 'colorthief';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useEffect, useState } from 'react';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { loadingAtom } from '../../atoms/LoadingAtom';
import { mixSettledAtom, mixTintAtom, mixTransitionAtom } from '../../atoms/MixTransitionAtom';
import { pageImageAtom } from '../../atoms/PageImageAtom';
import { videoThumbnailAtom } from '../../atoms/VideoThumbnailAtom';
import { paletteAtom } from '../../atoms/PaletteAtom';
import { visualizerModeAtom } from '../../atoms/VisualizerModeAtom';
import { fullscreenPlayerAtom } from '../../atoms/LyricsStyleAtom';
import { useAccountSync } from '../../hooks/useAccountSync';
import { getImageProxyURL } from '../../util/api';
import IndexLoadingScreen from '../screens/LoadingScreen';
import AppFlow from './AppFlow';
import ArtBackdrop from './ArtBackdrop';
import Backdrop, { type Palette } from './Backdrop';
import EntityContextMenu from './EntityContextMenu';
import ButtonTooltips from './ButtonTooltips';
import FullscreenPlayer from './FullscreenPlayer';
import Hotkeys from './Hotkeys';
import DownloadModal from './DownloadModal';
import ListeningTracker from './ListeningTracker';
import SaveToPlaylistModal from './SaveToPlaylistModal';
import SongContextMenu from './SongContextMenu';

const DEFAULT_PALETTE: Palette = { a: '#FF0067', b: '#8877FF', c: '#FF0000' };

const popIn = keyframes`from { opacity: 0; transform: scale(0.8); } to { opacity: 1; transform: none; }`;

export default function AppWrapper({ children }: Readonly<{ children: any }>) {
	const [isLoading] = useAtom(loadingAtom);
	const [currentMedia] = useAtom(currentMediaAtom);
	const [pageImage] = useAtom(pageImageAtom);
	const [videoThumbnail] = useAtom(videoThumbnailAtom);
	// Through a mix the background glides to the coming song's colours over the length of the player bar's transition,
	// starting with it, so the two finish together (it would otherwise change the moment the song does, ahead of the cover).
	const [mix] = useAtom(mixTransitionAtom);
	const [tint] = useAtom(mixTintAtom);
	const [settled] = useAtom(mixSettledAtom);
	const tintMedia = mix && mix.to.id === currentMedia?.id && tint === null && !settled ? mix.from : currentMedia;
	// An open artist / album / playlist page tints the background with its own image; otherwise the playing song does.
	// The visualizer is the song's own, so the background is the song's colours whatever page is open under it.
	// Both are read every render (a hook can't be skipped by `||`).
	const visualizerOn = useAtomValue(visualizerModeAtom);
	const fullscreenOn = useAtomValue(fullscreenPlayerAtom);
	const visualizer = (visualizerOn && !!currentMedia) || fullscreenOn;
	const tintSource = visualizer
		? (tintMedia?.thumbnail ?? null)
		: (videoThumbnail ?? pageImage ?? tintMedia?.thumbnail ?? null);
	const [palette, setPalette] = useState<Palette>(DEFAULT_PALETTE);
	// Shared, so what draws over the background (the visualizer) uses the same colours.
	const setSharedPalette = useSetAtom(paletteAtom);
	useEffect(() => setSharedPalette(palette), [palette, setSharedPalette]);
	useAccountSync();

	useEffect(() => {
		if (!tintSource) {
			setPalette(DEFAULT_PALETTE);
			return;
		}

		let cancelled = false;
		const img = new Image();
		img.crossOrigin = 'anonymous';

		const handleLoad = () => {
			if (cancelled) return;
			try {
				const colors = new ColorThief().getPalette(img, 3);
				const [p0, p1, p2] = colors ?? [];
				if (p0 && p1 && p2) {
					setPalette({
						a: `rgb(${p0[0]}, ${p0[1]}, ${p0[2]})`,
						b: `rgb(${p1[0]}, ${p1[1]}, ${p1[2]})`,
						c: `rgb(${p2[0]}, ${p2[1]}, ${p2[2]})`
					});
					return;
				}
			} catch {
				// fall through to the default colours
			}
			setPalette(DEFAULT_PALETTE);
		};
		// An image that can't be loaded (offline, rate-limited, no CORS) shouldn't leave the previous song's colours behind.
		let viaProxy = false;
		const handleError = () => {
			if (cancelled) return;
			// Some thumbnail hosts send no CORS headers, which blocks reading their pixels: retry through the API once.
			if (!viaProxy) {
				viaProxy = true;
				img.src = getImageProxyURL(tintSource);
				return;
			}
			setPalette(DEFAULT_PALETTE);
		};

		img.addEventListener('load', handleLoad);
		img.addEventListener('error', handleError);
		img.src = tintSource;

		return () => {
			cancelled = true;
			img.removeEventListener('load', handleLoad);
			img.removeEventListener('error', handleError);
		};
	}, [tintSource]);

	return (
		<AppFlow>
			{({ isModalOpen }: { isModalOpen: boolean }) => (
				<Box h='100%' w='100%'>
					<SongContextMenu />
					<EntityContextMenu />
					<SaveToPlaylistModal />
					<DownloadModal />
					<ButtonTooltips />
					<Hotkeys />
					<ListeningTracker />
					<FullscreenPlayer />
					<Fade in style={{ zIndex: -1, height: '100%' }}>
						<div
							// Pinned to the screen as it is now. Sized in vh it was the height with a phone's address bar hidden,
							// taller than what is shown, which made the whole page scroll a little and the bar come and go.
							style={{
								position: 'fixed',
								inset: 0,
								pointerEvents: 'none',
								overflow: 'hidden'
							}}
						>
							<Backdrop palette={palette} fadeMs={tint ?? undefined} />
							<ArtBackdrop src={tintSource} active fadeMs={tint ?? undefined} />
							<div
								style={{
									position: 'absolute',
									inset: 0,
									background: 'linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.4) 50%)'
								}}
							/>
						</div>

						<Box
							h='100%'
							w='100%'
							style={{ background: '#00000010' }}
							// Above the fixed background explicitly. Left to paint order, a background with its own filter and
							// transform (the cover) could be drawn over the header in Firefox.
							position='relative'
							zIndex={1}
							backgroundSize='cover'
							backgroundRepeat='no-repeat'
							backgroundPosition='center center'
							color='#FFFFFF'
						>
							<Box h='100%' w='100%' style={{ scrollbarGutter: 'stable' }} bg='#00000010'>
								{isLoading ? (
									<IndexLoadingScreen isModalOpen={isModalOpen} />
								) : (
									// A CSS animation rather than a scripted one: the app renders its first screen during these
									// 300ms, which made a scripted zoom stutter, while this one runs on the GPU regardless.
									<Box
										h='100%'
										w='100%'
										animation={`${popIn} 0.3s cubic-bezier(0, 0, 0.2, 1) backwards`}
									>
										{children}
									</Box>
								)}
							</Box>
						</Box>
					</Fade>
				</Box>
			)}
		</AppFlow>
	);
}
