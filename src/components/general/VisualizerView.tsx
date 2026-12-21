'use client';

import {
	Badge,
	Box,
	Button,
	CloseButton,
	Flex,
	Heading,
	IconButton,
	Menu,
	MenuButton,
	MenuItem,
	MenuList,
	Popover,
	PopoverBody,
	PopoverContent,
	PopoverTrigger,
	Portal,
	Slider,
	SliderFilledTrack,
	SliderThumb,
	SliderTrack,
	Switch,
	Text
} from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { type CSSProperties, lazy, type RefObject, Suspense, useEffect, useMemo, useRef, useState } from 'react';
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
	MdScience,
	MdMyLocation,
	MdOpacity,
	MdStar,
	MdDonutLarge,
	MdEqualizer,
	MdExpandMore,
	MdTune,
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
import { viewEnterAfter, viewHidden, viewLeave } from '../../util/motion';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { isPlayingAtom } from '../../atoms/MediaControlAtom';
import { paletteAtom } from '../../atoms/PaletteAtom';
import {
	BETA_STYLE,
	visualizerBetaEnabledAtom,
	visualizerModeAtom,
	visualizerOptionsAtom,
	visualizerStyleAtom
} from '../../atoms/VisualizerModeAtom';
import { VisualizerErrorBoundary } from '../../features/visualizer-beta/ui/VisualizerErrorBoundary';
import { getImageUrl } from '../../util/api';
import { menuSurface } from '../../util/surface';
import {
	Analyser,
	type Frame,
	LOOKS,
	lookById,
	makeColors,
	type Opt,
	optionsOf,
	PALETTES,
	resolveOptions,
	type Tone,
	toneOf
} from '../../util/visualizers';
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

/** The BETA's stage is its own chunk: it is only fetched when someone picks it. */
const BetaStage = lazy(() => import('../../features/visualizer-beta'));

/** What the switcher goes through: Auto, then each look. */
const CHOICES = ['auto', ...LOOKS.map((look) => look.id)];

/**
 * A cover that never shows empty. A new picture is loaded and decoded first, and only then fades in over the one that was
 * there, so a song change (or a slow picture) leaves the last cover up instead of a blank.
 */
function CoverArt({ src, style }: Readonly<{ src: string | null; style?: CSSProperties }>) {
	const [shown, setShown] = useState<{ now: string | null; before: string | null }>({ now: null, before: null });
	useEffect(() => {
		if (!src) {
			setShown((was) => ({ now: null, before: was.now }));
			return;
		}
		let cancelled = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		// A picture that fails (the image host rate-limits now and then) is never shown: the last cover stays up and the
		// load is tried again a little later.
		const attempt = (tries: number) => {
			const image = new Image();
			image.src = src;
			const ready = () => {
				if (!cancelled) setShown((was) => (was.now === src ? was : { now: src, before: was.now }));
			};
			const failed = () => {
				if (!cancelled && tries < 4) timer = setTimeout(() => attempt(tries + 1), 1500 * (tries + 1));
			};
			if (image.decode) void image.decode().then(ready, failed);
			else {
				image.onload = ready;
				image.onerror = failed;
			}
		};
		attempt(0);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [src]);

	const fill: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', ...style };
	return (
		<div style={{ position: 'relative', width: '100%', height: '100%' }}>
			{shown.before && shown.before !== shown.now && <img key={shown.before} src={shown.before} alt='' style={fill} />}
			{shown.now && (
				<motion.img
					key={shown.now}
					src={shown.now}
					alt=''
					initial={{ opacity: 0, scale: 0.94 }}
					animate={{ opacity: 1, scale: 1 }}
					transition={{ duration: 0.5, ease: 'easeOut' }}
					style={fill}
				/>
			)}
		</div>
	);
}

/**
 * The canvas, and the cover in its middle for the looks that have one. One loop draws whichever look is chosen from the
 * same analysis of the sound, so changing look is only changing what is drawn.
 */
function Stage({
	playing,
	style,
	mediaId,
	smallCover,
	options
}: Readonly<{
	playing: boolean;
	style: string;
	mediaId: string;
	smallCover: RefObject<HTMLDivElement>;
	options: Record<string, Record<string, unknown>>;
}>) {
	// The cover's colours, the same ones the background is made of; they change as the song does.
	const palette = useAtomValue(paletteAtom);
	const tones = useMemo(() => [toneOf(palette.a), toneOf(palette.b), toneOf(palette.c)], [palette]);
	const tonesRef = useRef(tones);
	tonesRef.current = tones;
	const canvas = useRef<HTMLCanvasElement>(null);
	const cover = useRef<HTMLDivElement>(null);
	const live = useRef({ playing, style, mediaId, options });
	live.current = { playing, style, mediaId, options };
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

		// The looks' options, worked out again only when what was chosen changes; and the colours of the palettes.
		let resolvedFor: unknown;
		let resolvedLook = '';
		let o: any = {};
		const customColors = new Map<string, ReturnType<typeof makeColors>>();
		// The cover's colours as they are drawn: they glide to the new song's rather than jumping.
		let blended: Tone[] | null = null;
		let blendedColors = makeColors(tonesRef.current);
		// Time as the look sees it: it runs faster or slower with the Speed option.
		let clock = 0;

		const frame = (now: number) => {
			raf = requestAnimationFrame(frame);
			// 60 a second and a little over is plenty: a 120 or 165 Hz screen would have it draw two or three times as much.
			if (now - last < 10) return;
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			const t = (now - started) / 1000;
			const { playing: isPlaying, style: chosen, mediaId: id, options: allOptions } = live.current;

			// Auto: one look for a while, then the next.
			if (chosen === 'auto' && t - autoSince > AUTO_EVERY) {
				autoSince = t;
				const index = LOOKS.findIndex((look) => look.id === autoLook.current);
				autoLook.current = LOOKS[(index + 1) % LOOKS.length]!.id;
			}
			const look = lookById(chosen === 'auto' ? autoLook.current : chosen);
			if (resolvedLook !== look.id || resolvedFor !== allOptions[look.id]) {
				resolvedLook = look.id;
				resolvedFor = allOptions[look.id];
				o = resolveOptions(look, allOptions[look.id]);
			}
			clock += dt * o.speed;
			const hit = analyser.step(clock, dt, isPlaying, reduced, o.sensitivity);

			// A look that remembers things starts afresh when it is chosen and for each song.
			const key = `${look.id}:${id}`;
			const fresh = key !== shown;
			if (fresh) {
				shown = key;
				lookState = look.create?.();
			}

			// The cover: in the middle, small beside the name, or not at all, as chosen (Auto is what the look suits).
			const wantsMiddle = o.cover === 'center' || (o.cover === 'default' && look.cover);
			const wantsSmall = o.cover === 'small' || (o.cover === 'default' && !look.cover);
			box.style.opacity = wantsMiddle ? '1' : '0';
			if (smallCover.current) smallCover.current.style.opacity = wantsSmall ? '1' : '0';
			box.style.transform = reduced || !wantsMiddle ? 'none' : `scale(${1 + analyser.bass * 0.07})`;

			if (look.trail && !fresh) {
				// What was drawn fades rather than going at once, which leaves a trail behind whatever moves.
				ctx.globalCompositeOperation = 'destination-out';
				ctx.fillStyle = `rgba(0,0,0,${1 - look.trail ** Math.min(4, dt * 60)})`;
				ctx.fillRect(0, 0, width, height);
				ctx.globalCompositeOperation = 'source-over';
			} else ctx.clearRect(0, 0, width, height);

			const target = tonesRef.current;
			if (!blended) {
				blended = target.map((tone) => ({ ...tone }));
				blendedColors = makeColors(blended);
			} else {
				const k = 1 - Math.exp(-dt * 3);
				let moving = false;
				blended.forEach((tone, i) => {
					const to = target[i]!;
					let dh = to.h - tone.h;
					if (dh > 180) dh -= 360;
					if (dh < -180) dh += 360;
					if (Math.abs(dh) + Math.abs(to.s - tone.s) + Math.abs(to.l - tone.l) < 0.05) return;
					moving = true;
					tone.h = (tone.h + dh * k + 360) % 360;
					tone.s += (to.s - tone.s) * k;
					tone.l += (to.l - tone.l) * k;
				});
				if (moving) blendedColors = makeColors(blended);
			}
			let colors = blendedColors;
			if (o.colors !== 'cover' && PALETTES[o.colors]) {
				let custom = customColors.get(o.colors);
				if (!custom) {
					custom = makeColors(PALETTES[o.colors]!);
					customColors.set(o.colors, custom);
				}
				colors = custom;
			}
			// Turned on its side: the look draws as if across, on a canvas that has been turned.
			const sideways = look.rotatable && o.orientation === 'vertical';
			const data: Frame = {
				ctx,
				w: sideways ? height : width,
				h: sideways ? width : height,
				t: clock,
				dt: dt * o.speed,
				bands: analyser.bands,
				peaks: analyser.peaks,
				wave: analyser.wave,
				bass: analyser.bass,
				mid: analyser.mid,
				treble: analyser.treble,
				beat: analyser.beat,
				hit,
				playing: isPlaying,
				o,
				...colors
			};
			ctx.save();
			if (sideways) {
				ctx.translate(width, 0);
				ctx.rotate(Math.PI / 2);
			}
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
					<CoverArt
						src={media?.thumbnail ? getImageUrl(media.thumbnail) : null}
						style={{ borderRadius: '50%', boxShadow: '0 8px 40px #00000080' }}
					/>
				</Box>
			</Box>
		</Box>
	);
}

/** How many decimals a slider's value is written with. */
const decimals = (step: number) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);

/** One option's control: a slider, a switch, or a row of choices. */
function OptionRow({ opt, value, onChange }: Readonly<{ opt: Opt; value: unknown; onChange: (value: number | boolean | string) => void }>) {
	if (opt.type === 'toggle') {
		return (
			<Flex align='center' justify='space-between' gap='12px'>
				<Text fontSize='sm'>{opt.label}</Text>
				<Switch isChecked={!!value} onChange={(event) => onChange(event.target.checked)} aria-label={opt.label} />
			</Flex>
		);
	}
	if (opt.type === 'range') {
		const current = typeof value === 'number' ? value : opt.value;
		return (
			<Box>
				<Flex justify='space-between' mb='2px'>
					<Text fontSize='sm'>{opt.label}</Text>
					<Text fontSize='sm' opacity={0.7} sx={{ fontVariantNumeric: 'tabular-nums' }}>
						{current.toFixed(decimals(opt.step))}
					</Text>
				</Flex>
				<Slider aria-label={opt.label} colorScheme='gray' min={opt.min} max={opt.max} step={opt.step} value={current} onChange={onChange} focusThumbOnChange={false}>
					<SliderTrack>
						<SliderFilledTrack />
					</SliderTrack>
					<SliderThumb />
				</Slider>
			</Box>
		);
	}
	return (
		<Box>
			<Text fontSize='sm' mb='4px'>
				{opt.label}
			</Text>
			<Flex wrap='wrap' gap='4px'>
				{opt.choices.map((choice) => (
					<Button
						key={choice.value}
						size='xs'
						variant='ghost'
						bg={value === choice.value ? '#FFFFFF2E' : '#FFFFFF0D'}
						aria-pressed={value === choice.value}
						onClick={() => onChange(choice.value)}
					>
						{choice.label}
					</Button>
				))}
			</Flex>
		</Box>
	);
}

/** The panel of options for the look that is showing: its own first, then the ones every look has. */
function OptionsPanel({ lookId }: Readonly<{ lookId: string }>) {
	const [all, setAll] = useAtom(visualizerOptionsAtom);
	if (lookId === 'auto') {
		return (
			<Text fontSize='sm' opacity={0.8}>
				Auto uses each look's own settings. Pick a look to change them.
			</Text>
		);
	}
	const look = lookById(lookId);
	const saved = all[look.id];
	const values = resolveOptions(look, saved);
	const own = look.options ?? [];
	const shared = optionsOf(look).filter((opt) => !own.some((o) => o.id === opt.id));
	const set = (id: string, value: number | boolean | string) =>
		setAll((previous) => ({ ...previous, [look.id]: { ...previous[look.id], [id]: value } }));
	const group = (title: string, list: Opt[]) =>
		list.length > 0 && (
			<Flex direction='column' gap='10px'>
				<Text fontSize='xs' textTransform='uppercase' letterSpacing='0.08em' opacity={0.6}>
					{title}
				</Text>
				{list.map((opt) => (
					<OptionRow key={opt.id} opt={opt} value={values[opt.id]} onChange={(value) => set(opt.id, value)} />
				))}
			</Flex>
		);

	return (
		<Flex direction='column' gap='16px'>
			<Flex align='center' justify='space-between'>
				<Heading size='sm'>{look.label}</Heading>
				<Button
					size='xs'
					variant='ghost'
					isDisabled={!saved || Object.keys(saved).length === 0}
					onClick={() => setAll((previous) => ({ ...previous, [look.id]: {} }))}
				>
					Reset
				</Button>
			</Flex>
			{group(`${look.label} settings`, own)}
			{group('Every look', shared)}
		</Flex>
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
	const betaEnabled = useAtomValue(visualizerBetaEnabledAtom);
	// The BETA is not one of the looks (Auto never rotates to it); a stored choice of it falls back when the flag is off.
	const beta = betaEnabled && style === BETA_STYLE;
	const current = beta ? BETA_STYLE : CHOICES.includes(style) ? style : 'ring';

	const smallCover = useRef<HTMLDivElement>(null);
	const options = useAtomValue(visualizerOptionsAtom);
	const label = beta ? 'Visualizer BETA' : current === 'auto' ? 'Auto' : lookById(current).label;
	const CurrentIcon = beta ? MdScience : (ICONS[current] ?? MdDonutLarge);

	// The classic stage sets the small cover's opacity; while it is not mounted the BETA keeps it hidden.
	useEffect(() => {
		if (beta && smallCover.current) smallCover.current.style.opacity = '0';
	}, [beta]);

	return (
		<motion.div
			initial={viewHidden}
			animate={{ opacity: 1, y: 0, transition: viewEnterAfter }}
			exit={{ opacity: 0, y: -8, transition: viewLeave }}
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
					{media &&
							(beta ? (
								<VisualizerErrorBoundary
									fallback={
										<Text position='absolute' inset={0} display='grid' placeItems='center' fontSize='sm' opacity={0.7}>
											Visualizer BETA could not load. Pick another look.
										</Text>
									}
								>
									<Suspense fallback={null}>
										<BetaStage />
									</Suspense>
								</VisualizerErrorBoundary>
							) : (
								<Stage playing={playing} style={current} mediaId={media.id} smallCover={smallCover} options={options} />
							))}
					<Flex position='absolute' top='10px' left='10px' align='center' gap='2px'>
					<Menu isLazy placement='bottom-start'>
						{/* A ghost button, like the ones in the player bar. */}
						<MenuButton
							as={Button}
							variant='ghost'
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
								{betaEnabled && (
									<MenuItem
										onClick={() => setStyle(BETA_STYLE)}
										aria-checked={beta}
										gridColumn='1 / -1'
										bg={beta ? '#FFFFFF26' : '#FFFFFF0D'}
										_hover={{ bg: beta ? '#FFFFFF33' : '#FFFFFF1A' }}
										_focus={{ bg: beta ? '#FFFFFF33' : '#FFFFFF1A' }}
										borderRadius='10px'
										border='1px solid'
										borderColor={beta ? '#FFFFFF66' : 'transparent'}
										p='10px 6px'
										display='flex'
										alignItems='center'
										justifyContent='center'
										gap='10px'
									>
										<MdScience size={20} />
										<Text fontSize='13px' fontWeight='semibold' lineHeight='1.1'>
											Visualizer
										</Text>
										<Badge fontSize='10px'>BETA</Badge>
									</MenuItem>
								)}
							</MenuList>
						</Portal>
					</Menu>
					<Popover isLazy placement='bottom-start' gutter={8}>
						<PopoverTrigger>
							<IconButton variant='ghost' aria-label='Look settings' title='Look settings' icon={<MdTune size={20} />} />
						</PopoverTrigger>
						<Portal>
							<PopoverContent {...menuSurface} w='min(340px, calc(100vw - 24px))' zIndex={20}>
								<PopoverBody maxH='min(70vh, 560px)' overflowY='auto' p='14px'>
									{beta ? (
											<Text fontSize='sm' opacity={0.8}>
												Visualizer BETA has no settings yet.
											</Text>
										) : (
											<OptionsPanel lookId={current} />
										)}
								</PopoverBody>
							</PopoverContent>
						</Portal>
					</Popover>
					</Flex>
					<CloseButton
						position='absolute'
						top='10px'
						right='10px'
						aria-label='Close visualizer'
						title='Close visualizer'
						onClick={() => setMode(false)}
					/>
					{media && (
						<Flex position='absolute' left={0} right={0} bottom='18px' px='24px' justify='center' align='center' gap='14px' pointerEvents='none'>
							{/* The small cover: seen while the look has none in the middle. */}
							<Box ref={smallCover} flexShrink={0} transition='opacity 0.35s' opacity={0}>
								<Box w='52px' h='52px'>
									<CoverArt
										src={media.thumbnail ? getImageUrl(media.thumbnail) : null}
										style={{ borderRadius: 8, boxShadow: '0 4px 18px #00000080' }}
									/>
								</Box>
							</Box>
							{/* The name and artist leave and come in with the song, as the player bar's do. */}
							<Box minW={0} textAlign='left'>
								<AnimatePresence initial={false} mode='wait'>
									<motion.div
										key={media.id}
										initial={{ opacity: 0, y: 8 }}
										animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease: 'easeOut' } }}
										exit={{ opacity: 0, y: -8, transition: { duration: 0.16, ease: 'easeIn' } }}
									>
										<Heading size='md' noOfLines={1}>
											{media.name}
										</Heading>
										<Text noOfLines={1} opacity={0.8}>
											<Box as='span' pointerEvents='auto'>
												<EntityLink id={media.artist.id ?? ''}>{media.artist.name}</EntityLink>
											</Box>
										</Text>
									</motion.div>
								</AnimatePresence>
							</Box>
						</Flex>
					)}
				</Box>
			</Box>
		</motion.div>
	);
}
