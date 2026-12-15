'use client';

import { Box, Fade, ScaleFade } from '@chakra-ui/react';
import ColorThief from 'colorthief';
import { useAtom } from 'jotai';
import { useEffect, useState } from 'react';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { pageImageAtom } from '../../atoms/PageImageAtom';
import { getImageProxyURL } from '../../util/api';
import { loadingAtom } from '../../atoms/LoadingAtom';
import IndexLoadingScreen from '../screens/LoadingScreen';
import AppFlow from './AppFlow';
import Backdrop, { type Palette } from './Backdrop';

const DEFAULT_PALETTE: Palette = { a: '#FF0067', b: '#8877FF', c: '#FF0000' };

export default function AppWrapper({ children }: Readonly<{ children: any }>) {
	const [isLoading] = useAtom(loadingAtom);
	const [currentMedia] = useAtom(currentMediaAtom);
	const [pageImage] = useAtom(pageImageAtom);
	// An open artist / album / playlist page tints the background with its own image; otherwise the playing song does.
	const tintSource = pageImage ?? currentMedia?.thumbnail ?? null;
	const [palette, setPalette] = useState<Palette>(DEFAULT_PALETTE);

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
					<Fade in style={{ zIndex: -1, height: '100%' }}>
						<div
							style={{
								position: 'absolute',
								width: '100vw',
								height: '100vh',
								pointerEvents: 'none',
								overflow: 'hidden'
							}}
						>
							<Backdrop palette={palette} />
						</div>

						<Box
							h='100%'
							w='100%'
							style={{ background: '#00000010' }}
							backgroundSize='cover'
							backgroundRepeat='no-repeat'
							backgroundPosition='center center'
							color='#FFFFFF'
						>
							<Box h='100%' w='100%' style={{ scrollbarGutter: 'stable' }} bg='#00000010'>
								{isLoading ? (
									<IndexLoadingScreen isModalOpen={isModalOpen} />
								) : (
									<ScaleFade
										in={true}
										style={{ height: '100%', width: '100%' }}
										initialScale={0.8}
										transition={{ enter: { duration: 0.3 } }}
									>
										{children}
									</ScaleFade>
								)}
							</Box>
						</Box>
					</Fade>
				</Box>
			)}
		</AppFlow>
	);
}
