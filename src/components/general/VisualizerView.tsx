'use client';

import { Box, Button, CloseButton, Heading, Menu, MenuButton, MenuItem, MenuList, Portal, Text } from '@chakra-ui/react';
import { motion } from 'framer-motion';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useEffect, useMemo, useRef } from 'react';
import type { IconType } from 'react-icons';
import {
	MdApps,
	MdAutoAwesome,
	MdAutorenew,
	MdBolt,
	MdBubbleChart,
	MdCelebration,
	MdGrain,
	MdGraphicEq,
	MdHexagon,
	MdHub,
	MdLocalFireDepartment,
	MdMyLocation,
	MdOpacity,
	MdStar,
	MdDonutLarge,
	MdEqualizer,
	MdExpandMore,
	MdFilterVintage,
	MdFlashOn,
	MdGesture,
	MdLandscape,
	MdLightMode,
	MdPublic,
	MdRadar,
	MdShowChart,
	MdStackedBarChart,
	MdStars,
	MdTrackChanges,
	MdVerticalAlignCenter,
	MdWaves,
	MdWbSunny
} from 'react-icons/md';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { isPlayingAtom } from '../../atoms/MediaControlAtom';
import { paletteAtom } from '../../atoms/PaletteAtom';
import { visualizerModeAtom, visualizerStyleAtom } from '../../atoms/VisualizerModeAtom';
import { getImageUrl } from '../../util/api';
import { menuSurface } from '../../util/surface';
import { Analyser, type Frame, LOOKS, lookById, makeColors, toneOf } from '../../util/visualizers';
import { EntityLink } from '../pages/EntityLinks';
import { PAGE_GAP } from './PageTransition';

/** Auto moves on to another look this often (seconds). */
const AUTO_EVERY = 20;
/** The picture on each look's tile. */
const ICONS: Record<string, IconType> = {
	auto: MdAutorenew,
	ring: MdDonutLarge,
	bars: MdEqualizer,
	mirror: MdVerticalAlignCenter,
	scope: MdShowChart,
	mountain: MdLandscape,
	aurora: MdWaves,
	orbit: MdPublic,
	bloom: MdFilterVintage,
	pulse: MdRadar,
	sparks: MdAutoAwesome,
	matrix: MdApps,
	tunnel: MdTrackChanges,
	warp: MdStars,
	helix: MdGesture,
	spectrogram: MdStackedBarChart,
	synthwave: MdWbSunny,
	blobs: MdBubbleChart,
	sunburst: MdLightMode,
	lasers: MdFlashOn,
	rain: MdGrain,
	fireworks: MdCelebration,
	fountain: MdOpacity,
	radar: MdMyLocation,
	lightning: MdBolt,
	loudness: MdGraphicEq,
	star: MdStar,
	flames: MdLocalFireDepartment,
	network: MdHub,
	hive: MdHexagon
};

/** What the switcher goes through: Auto, then each look. */
const CHOICES = ['auto', ...LOOKS.map((look) => look.id)];

/**
 * The canvas, and the cover in its middle for the looks that have one. One loop draws whichever look is chosen from the
 * same analysis of the sound, so changing look is only changing what is drawn.
 */
function Stage({ playing, style, mediaId }: Readonly<{ playing: boolean; style: string; mediaId: string }>) {
	// The cover's colours, the same ones the background is made of; they change as the song does.
	const palette = useAtomValue(paletteAtom);
	const colors = useMemo(() => makeColors([toneOf(palette.a), toneOf(palette.b), toneOf(palette.c)]), [palette]);
	const colorsRef = useRef(colors);
	colorsRef.current = colors;
	const canvas = useRef<HTMLCanvasElement>(null);
	const cover = useRef<HTMLDivElement>(null);
	const live = useRef({ playing, style, mediaId });
	live.current = { playing, style, mediaId };
	// Which look Auto is showing, shared with the label that says so.
	const autoLook = useRef(LOOKS[0]!.id);

	useEffect(() => {
		const el = canvas.current;
		const box = cover.current;
		const ctx = el?.getContext('2d');
		if (!el || !box || !ctx) return;

		let width = 0;
		let height = 0;
		const resize = () => {
			const ratio = window.devicePixelRatio || 1;
			width = el.clientWidth;
			height = el.clientHeight;
			el.width = Math.round(width * ratio);
			el.height = Math.round(height * ratio);
			ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		};
		resize();
		const observer = new ResizeObserver(resize);
		observer.observe(el);

		const analyser = new Analyser();
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const started = performance.now();
		let last = started;
		let raf = 0;
		let shown = '';
		let lookState: unknown;
		let autoSince = 0;

		const frame = (now: number) => {
			raf = requestAnimationFrame(frame);
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			const t = (now - started) / 1000;
			const { playing: isPlaying, style: chosen, mediaId: id } = live.current;
			const hit = analyser.step(t, dt, isPlaying, reduced);

			// Auto: one look for a while, then the next.
			if (chosen === 'auto' && t - autoSince > AUTO_EVERY) {
				autoSince = t;
				const index = LOOKS.findIndex((look) => look.id === autoLook.current);
				autoLook.current = LOOKS[(index + 1) % LOOKS.length]!.id;
			}
			const look = lookById(chosen === 'auto' ? autoLook.current : chosen);
			// A look that remembers things starts afresh when it is chosen and for each song.
			const key = `${look.id}:${id}`;
			const fresh = key !== shown;
			if (fresh) {
				shown = key;
				lookState = look.create?.();
			}

			box.style.opacity = look.cover ? '1' : '0';
			box.style.transform = reduced || !look.cover ? 'none' : `scale(${1 + analyser.bass * 0.07})`;

			if (look.trail && !fresh) {
				// What was drawn fades rather than going at once, which leaves a trail behind whatever moves.
				ctx.globalCompositeOperation = 'destination-out';
				ctx.fillStyle = `rgba(0,0,0,${1 - look.trail ** Math.min(4, dt * 60)})`;
				ctx.fillRect(0, 0, width, height);
				ctx.globalCompositeOperation = 'source-over';
			} else ctx.clearRect(0, 0, width, height);
			const data: Frame = {
				ctx,
				w: width,
				h: height,
				t,
				dt,
				bands: analyser.bands,
				peaks: analyser.peaks,
				wave: analyser.wave,
				bass: analyser.bass,
				mid: analyser.mid,
				treble: analyser.treble,
				beat: analyser.beat,
				hit,
				playing: isPlaying,
				...colorsRef.current
			};
			ctx.save();
			look.draw(data, lookState);
			ctx.restore();
		};
		raf = requestAnimationFrame(frame);

		return () => {
			cancelAnimationFrame(raf);
			observer.disconnect();
		};
	}, []);

	const media = useAtomValue(currentMediaAtom);

	return (
		<Box position='absolute' inset={0}>
			<canvas ref={canvas} style={{ width: '100%', height: '100%', display: 'block' }} />
			<Box position='absolute' inset={0} display='flex' alignItems='center' justifyContent='center' pointerEvents='none'>
				{/* Sized from the room there is, so a ring round it always fits. It fades out for the looks without one. */}
				<Box
					ref={cover}
					w='min(26cqmin, 360px)'
					h='min(26cqmin, 360px)'
					willChange='transform, opacity'
					transition='opacity 0.35s'
				>
					{media?.thumbnail && (
						<motion.img
							key={media.id}
							src={getImageUrl(media.thumbnail)}
							alt=''
							initial={{ opacity: 0 }}
							animate={{ opacity: 1 }}
							transition={{ duration: 0.4 }}
							style={{
								width: '100%',
								height: '100%',
								objectFit: 'cover',
								borderRadius: '50%',
								boxShadow: '0 8px 40px #00000080'
							}}
						/>
					)}
				</Box>
			</Box>
		</Box>
	);
}

/**
 * Visualizer mode: the playing song drawn as moving shapes, in the look chosen (or all of them in turn, in Auto), with its
 * name below, where the pages usually are. It comes and goes the way a page does, and the background keeps the cover's
 * colours behind it.
 */
export default function VisualizerView() {
	const media = useAtomValue(currentMediaAtom);
	const playing = useAtomValue(isPlayingAtom);
	const setMode = useSetAtom(visualizerModeAtom);
	const [style, setStyle] = useAtom(visualizerStyleAtom);
	const current = CHOICES.includes(style) ? style : 'ring';

	const label = current === 'auto' ? 'Auto' : lookById(current).label;
	const CurrentIcon = ICONS[current] ?? MdDonutLarge;

	return (
		<motion.div
			initial={{ opacity: 0, y: 14 }}
			animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: 'easeOut', delay: 0.16 } }}
			exit={{ opacity: 0, y: -8, transition: { duration: 0.16, ease: 'easeOut' } }}
			// The same room around it as a page has.
			style={{ position: 'absolute', inset: 0, paddingRight: PAGE_GAP, paddingTop: '20px', paddingBottom: '10px' }}
		>
			<Box w='100%' h='100%' pl='20px' pr={{ base: '8px', lg: PAGE_GAP }}>
				<Box
					position='relative'
					w='100%'
					h='100%'
					bg='#00000052'
					borderRadius='10px'
					overflow='hidden'
					sx={{ containerType: 'size' }}
				>
					{media && <Stage playing={playing} style={current} mediaId={media.id} />}
					<Menu isLazy placement='bottom-start'>
						{/* A ghost button, like the ones in the player bar. */}
						<MenuButton
							as={Button}
							variant='ghost'
							position='absolute'
							top='10px'
							left='10px'
							leftIcon={<CurrentIcon size={20} />}
							rightIcon={<MdExpandMore size={20} />}
							aria-label='Look'
						>
							{label}
						</MenuButton>
						<Portal>
							<MenuList
								{...menuSurface}
								zIndex={20}
								p='8px'
								w='min(372px, calc(100vw - 24px))'
								maxH='min(80vh, 580px)'
								overflowY='auto'
								display='grid'
								gridTemplateColumns='repeat(3, 1fr)'
								gap='6px'
							>
								{CHOICES.map((choice) => {
									const Icon = ICONS[choice] ?? MdDonutLarge;
									const selected = choice === current;
									return (
										<MenuItem
											key={choice}
											onClick={() => setStyle(choice)}
											aria-checked={selected}
											gridColumn={choice === 'auto' ? '1 / -1' : undefined}
											bg={selected ? '#FFFFFF26' : '#FFFFFF0D'}
											_hover={{ bg: selected ? '#FFFFFF33' : '#FFFFFF1A' }}
											_focus={{ bg: selected ? '#FFFFFF33' : '#FFFFFF1A' }}
											borderRadius='10px'
											border='1px solid'
											borderColor={selected ? '#FFFFFF66' : 'transparent'}
											p='10px 6px'
											display='flex'
											flexDirection={choice === 'auto' ? 'row' : 'column'}
											alignItems='center'
											justifyContent='center'
											gap={choice === 'auto' ? '10px' : '6px'}
										>
											<Icon size={choice === 'auto' ? 20 : 26} />
											<Text fontSize='13px' fontWeight='semibold' lineHeight='1.1'>
												{choice === 'auto' ? 'Auto: a new look every 20 seconds' : lookById(choice).label}
											</Text>
										</MenuItem>
									);
								})}
							</MenuList>
						</Portal>
					</Menu>
					<CloseButton
						position='absolute'
						top='10px'
						right='10px'
						aria-label='Close visualizer'
						title='Close visualizer'
						onClick={() => setMode(false)}
					/>
					{media && (
						<Box position='absolute' left={0} right={0} bottom='18px' px='24px' textAlign='center' pointerEvents='none'>
							<Heading size='md' noOfLines={1}>
								{media.name}
							</Heading>
							<Text noOfLines={1} opacity={0.8}>
								<Box as='span' pointerEvents='auto'>
									<EntityLink id={media.artist.id ?? ''}>{media.artist.name}</EntityLink>
								</Box>
							</Text>
						</Box>
					)}
				</Box>
			</Box>
		</motion.div>
	);
}
