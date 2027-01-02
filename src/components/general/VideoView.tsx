'use client';

import { Box, Center, CloseButton, IconButton, Image, Spinner, Text } from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtomValue, useSetAtom } from 'jotai';
import { MdFullscreen, MdFullscreenExit, MdPause, MdPlayArrow } from 'react-icons/md';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { viewEnterAfter, viewHidden, viewLeave } from '../../util/motion';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { defaultMediaControls, isBusyAtom, isPlayingAtom, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { mixSettledAtom, mixTransitionAtom } from '../../atoms/MixTransitionAtom';
import { videoModeAtom } from '../../atoms/VideoModeAtom';
import { videoThumbnailAtom } from '../../atoms/VideoThumbnailAtom';
import { api, getImageUrl, sizedImage } from '../../util/api';
import { isLocalId } from '../../util/localFiles';
import { localObjectURL, sharedURL } from '../../util/localLibrary';
import { player } from '../../util/playerElement';
import { canControlAtom, isHostAtom, sendControl } from './AppFlow';
import { PAGE_GAP } from './PageTransition';

// How far the picture may be from the sound before it is nudged back, and before it jumps there (seconds).
const NUDGE_AT = 0.08;
const JUMP_AT = 0.5;
// Up to this far ahead the picture waits for the sound; further off it jumps.
const HOLD_UP_TO = 4;
const HEAD_START = 0.4;
// How long after a song changes it can still turn out to be the start of a mix (ms).
const MIX_UNKNOWN_FOR = 250;
// How often a video that arrives unable to seek is loaded again before it is left as it is.
const RELOADS = 3;
// How long a resting mouse keeps the video's controls (and its pointer) up (ms).
const IDLE_AFTER = 2500;
// How far the mouse has to go to count as moved: a hand resting on it, or a desk that is nudged, doesn't (px).
const MOVED_BY = 8;

/** Whether the browser can jump around in this video. Now and then it loads one it can't, and jumping restarts it. */
const canSeek = (video: HTMLVideoElement) => video.seekable.length > 0 && video.seekable.end(video.seekable.length - 1) > 1;

/**
 * The picture of one song, without sound of its own: the audio player stays in charge, and this follows it (play,
 * pause, seeking, repeating, and a session's host).
 */
export function Picture({ id, poster }: Readonly<{ id: string; poster: string | undefined }>) {
	const ref = useRef<HTMLVideoElement>(null);
	const [state, setState] = useState<'loading' | 'buffering' | 'ready' | 'failed'>('loading');
	const [attempt, setAttempt] = useState(0);
	// A file from this device is played from the file itself, or, for what the host shares, from the server.
	const local = isLocalId(id);
	const source = useMemo(() => (local ? (localObjectURL(id) ?? sharedURL(id) ?? '') : api.getVideoURL(id)), [id, local]);
	// The sound is loading or has run dry: the picture waits for it, so it would stand still without saying why.
	const soundBusy = useAtomValue(isBusyAtom);
	// Read from the audio itself: after a seek it stalls for a moment without the player's flags saying so.
	const [soundStalled, setSoundStalled] = useState(false);

	useEffect(() => {
		const video = ref.current;
		if (!video) return;
		let jumpedAt = 0;

		const follow = () => {
			const audio = player.element;
			// Just after a change of song the player can still hold the previous one.
			const isThisSong =
				audio?.currentSrc.includes(id) || audio?.currentSrc.startsWith('blob:') || (local && !!audio?.currentSrc.includes('/shared/'));
			setSoundStalled(!!audio && !!isThisSong && (audio.seeking || audio.readyState < 3));
			if (!audio || !isThisSong || video.readyState < 1) return;

			const drift = video.currentTime - audio.currentTime;
			// Behind (or far out): jump well ahead of the sound, as fetching the picture takes a moment. Ahead by a
			// little is cured by waiting. Not too often, as a jump takes time to land.
			// A picture still buffering is left to it for a while: jumping again would throw away what has arrived.
			const settled = !video.seeking && (video.readyState >= 3 || Date.now() - jumpedAt > 8000);
			if ((drift < -JUMP_AT || drift > HOLD_UP_TO) && settled && canSeek(video) && Date.now() - jumpedAt > 2500) {
				jumpedAt = Date.now();
				video.currentTime = audio.currentTime + (audio.paused ? 0 : HEAD_START);
				return;
			}
			// Small gaps close by playing a little faster or slower; it is silent, so nothing is heard.
			video.playbackRate = Math.abs(drift) > NUDGE_AT ? 1 - Math.max(-0.2, Math.min(0.2, drift * 0.5)) : 1;

			const isAhead = drift > JUMP_AT / 2;
			if (audio.paused || audio.readyState < 3 || isAhead) video.pause();
			// Playing a finished video starts it over, so a shorter one stays on its last frame.
			else if (video.paused && !video.ended) video.play().catch(() => {});
		};

		const timer = setInterval(follow, 200);
		return () => clearInterval(timer);
	}, [id, attempt, local]);

	return (
		<>
			{/* The song's thumbnail, until the picture arrives. Not the video's own poster, which can't keep quiet about which
			    page asks for it: Google's image hosts then turn down the large size. */}
			{poster && (state === 'loading' || state === 'failed') && (
				<Image src={poster} alt='' referrerPolicy='no-referrer' position='absolute' inset={0} w='100%' h='100%' objectFit='contain' />
			)}
			<video
				// A new element and address for each try.
				key={attempt}
				ref={ref}
				src={attempt && !local ? `${source}?try=${attempt}` : source}
				muted
				playsInline
				disableRemotePlayback
				preload='auto'
				onLoadedData={(event) => {
					if (!canSeek(event.currentTarget) && attempt < RELOADS) {
						setState('loading');
						setAttempt(attempt + 1);
					} else setState('ready');
				}}
				onError={() => setState('failed')}
				// Running out of picture mid-way, or jumping to catch up with the sound, shows the spinner rather than a frozen frame.
				onWaiting={() => setState((current) => (current === 'ready' ? 'buffering' : current))}
				onSeeking={() => setState((current) => (current === 'ready' ? 'buffering' : current))}
				onPlaying={() => setState((current) => (current === 'buffering' ? 'ready' : current))}
				onSeeked={() => setState((current) => (current === 'buffering' ? 'ready' : current))}
				onCanPlay={() => setState((current) => (current === 'buffering' ? 'ready' : current))}
				// Over the thumbnail.
				style={{ position: 'relative', width: '100%', height: '100%', objectFit: 'contain' }}
			/>
			{(state !== 'ready' || soundBusy || soundStalled) && (
				// The song's thumbnail shows under the spinner while it loads, a little dimmed so the spinner reads over it.
				<Center position='absolute' inset={0} bg={state === 'failed' ? '#000000B3' : '#00000066'}>
					{state === 'failed' ? <Text>No video for this song.</Text> : <Spinner size='xl' aria-label='Loading video' />}
				</Center>
			)}
		</>
	);
}

/**
 * What shows over the video when it is pointed at (or tapped, on a touch screen): a button to pause and play it, for
 * whoever controls playback, and the close button the side panel has, in the same corner.
 */
function Controls() {
	const isPlaying = useAtomValue(isPlayingAtom);
	const isHost = useAtomValue(isHostAtom);
	// The host, or a guest given control (whose pause goes to the host's player).
	const canControl = useAtomValue(canControlAtom);
	const setControls = useSetAtom(mediaControlsAtom);
	const setVideoMode = useSetAtom(videoModeAtom);
	const [shown, setShown] = useState(false);
	// Whether the browser can make the picture full screen (an iPhone's can't), and whether it is.
	const [canFullscreen, setCanFullscreen] = useState(false);
	const [isFull, setIsFull] = useState(false);
	useEffect(() => {
		setCanFullscreen(!!document.documentElement.requestFullscreen);
		const onChange = () => setIsFull(!!document.fullscreenElement);
		document.addEventListener('fullscreenchange', onChange);
		return () => document.removeEventListener('fullscreenchange', onChange);
	}, []);
	const hideLater = useRef<number>();
	const idleTimer = useRef<number>();
	// Whether the mouse is at rest over the video: the controls and the pointer go, and come back when it moves.
	const [resting, setResting] = useState(false);

	const anchor = useRef<{ x: number; y: number } | null>(null);
	const wake = (event?: React.PointerEvent) => {
		if (event) anchor.current = { x: event.clientX, y: event.clientY };
		setShown(true);
		setResting(false);
		window.clearTimeout(idleTimer.current);
		idleTimer.current = window.setTimeout(() => setResting(true), IDLE_AFTER);
	};
	useEffect(
		() => () => {
			window.clearTimeout(idleTimer.current);
			window.clearTimeout(hideLater.current);
		},
		[]
	);

	const toggle = () =>
		isHost
			? setControls((controls) => ({ ...(controls ?? defaultMediaControls), isPlaying: !controls?.isPlaying }))
			: sendControl({ type: isPlaying ? 'pause' : 'play' });

	return (
		<Box
			position='absolute'
			inset={0}
			// A touch has no pointer to rest on the video, so a tap brings the controls up for a few seconds.
			onPointerEnter={(event) => event.pointerType === 'mouse' && wake(event)}
			onPointerMove={(event) => {
				if (event.pointerType !== 'mouse') return;
				// Small shakes of the pointer leave it resting; the distance is from where it last woke the controls.
				const from = anchor.current;
				if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) < MOVED_BY) return;
				wake(event);
			}}
			onPointerLeave={(event) => {
				if (event.pointerType !== 'mouse') return;
				window.clearTimeout(idleTimer.current);
				setShown(false);
				setResting(false);
			}}
			onClick={(event) => {
				window.clearTimeout(hideLater.current);
				if ((event as unknown as PointerEvent).pointerType === 'touch' || !window.matchMedia('(hover: hover)').matches) {
					setShown(true);
					setResting(false);
					hideLater.current = window.setTimeout(() => setShown(false), 3000);
				} else if (canControl) toggle();
			}}
			cursor={shown && resting ? 'none' : canControl ? 'pointer' : 'default'}
			opacity={shown && !resting ? 1 : 0}
			transition='opacity 0.2s'
			// Dimmed enough to read the buttons over any picture, and no more.
			bg='linear-gradient(to bottom, #00000099 0%, #00000033 30%, #00000033 70%, #00000066 100%)'
		>
			<CloseButton
				position='absolute'
				top='8px'
				right='8px'
				aria-label='Close video'
				title='Close video'
				onClick={(event) => {
					event.stopPropagation();
					setVideoMode(false);
				}}
			/>
			{canFullscreen && (
				<IconButton
					position='absolute'
					bottom='8px'
					right='8px'
					variant='ghost'
					size='sm'
					aria-label={isFull ? 'Leave full screen' : 'Full screen video'}
					icon={isFull ? <MdFullscreenExit size={24} /> : <MdFullscreen size={24} />}
					onClick={(event) => {
						event.stopPropagation();
						if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
						else (event.currentTarget.closest('[data-video-pill]') as HTMLElement | null)?.requestFullscreen?.().catch(() => {});
					}}
				/>
			)}
			{canControl && (
				<Center position='absolute' inset={0} pointerEvents='none'>
					<IconButton
						pointerEvents='auto'
						isRound
						size='lg'
						bg='#00000080'
						_hover={{ bg: '#000000B3' }}
						aria-label={isPlaying ? 'Pause' : 'Play'}
						icon={isPlaying ? <MdPause fontSize='30px' /> : <MdPlayArrow fontSize='30px' />}
						onClick={(event) => {
							event.stopPropagation();
							toggle();
						}}
					/>
				</Center>
			)}
		</Box>
	);
}

/**
 * Video mode: the playing song's video, where the pages usually are. Out of sight it stays loaded and in step, so
 * showing it again is instant. It comes and goes the way a page does.
 */
export default memo(function VideoView({ isShown }: Readonly<{ isShown: boolean }>) {
	const current = useAtomValue(currentMediaAtom);
	const mix = useAtomValue(mixTransitionAtom);
	const settled = useAtomValue(mixSettledAtom);
	// The song whose video shows. While one song is mixed into the next it stays with the one going until the player bar
	// has finished showing the mix (as its cover, name and slider do), and then changes to the coming one. A mix is only
	// known a moment after the song changes, so a change waits that moment: switching at once and going back would show the
	// new video, then the old, then the new again.
	const [media, setMedia] = useState(current);
	useEffect(() => {
		if (!media || !current || media.id === current.id) {
			if (media !== current) setMedia(current);
			return;
		}
		if (mix && mix.to.id === current.id && !settled) return;
		const timer = window.setTimeout(() => setMedia(current), mix ? 0 : MIX_UNKNOWN_FOR);
		return () => window.clearTimeout(timer);
	}, [current, mix, settled, media]);
	const setThumbnail = useSetAtom(videoThumbnailAtom);

	// While the video is on screen the background takes the colours of the video's own thumbnail, which is often
	// not the song's cover. The 16:9 size has no black bars to muddy them.
	useEffect(() => {
		if (!isShown || !media?.id || isLocalId(media.id)) return;
		setThumbnail(`https://i.ytimg.com/vi/${media.id}/mqdefault.jpg`);
		return () => setThumbnail(null);
	}, [isShown, media?.id, setThumbnail]);

	return (
		<motion.div
			initial={viewHidden}
			animate={
				isShown
					? { opacity: 1, y: 0, visibility: 'inherit', transition: viewEnterAfter }
					: { opacity: 0, y: -8, transition: viewLeave, transitionEnd: { visibility: 'hidden' } }
			}
			// The same room around it as a page has.
			style={{
				position: 'absolute',
				inset: 0,
				paddingRight: PAGE_GAP,
				paddingTop: '20px',
				paddingBottom: '10px',
				pointerEvents: isShown ? 'auto' : 'none'
			}}
			aria-hidden={!isShown}
		>
			{/* 20px on each side in a narrow window, like the bars above and below: the padding adds the rest. */}
			<Box w='100%' h='100%' pl='20px' pr={{ base: '8px', lg: PAGE_GAP }}>
				{/* The pill fills the room a page has, black, and the whole picture fits in it, whatever its shape. */}
				<Box
					data-video-pill
					position='relative'
					w='100%'
					h='100%'
					display='flex'
					alignItems='center'
					justifyContent='center'
					bg='#000000'
					borderRadius='10px'
					overflow='hidden'
					sx={{ containerType: 'size', '&:fullscreen': { borderRadius: 0 } }}
				>
				<Box
					position='relative'
					overflow='hidden'
					w='100%'
					h='100%'
				>
					{/* A new song's video fades in over the last one, which fades out under it. */}
					<AnimatePresence initial={false}>
						{media && (
							<motion.div
								key={media.id}
								initial={{ opacity: 0, scale: 1.04 }}
								animate={{ opacity: 1, scale: 1, transition: { duration: 0.45, ease: 'easeOut' } }}
								exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.35, ease: 'easeIn' } }}
								style={{ position: 'absolute', inset: 0 }}
							>
								<Picture id={media.id} poster={media.thumbnail ? getImageUrl(sizedImage(media.thumbnail, 1200)) : undefined} />
							</motion.div>
						)}
					</AnimatePresence>
				</Box>
				{/* Over the whole pill, not only the picture: the dimming and the close button follow its edges. */}
				{media && <Controls />}
				</Box>
			</Box>
		</motion.div>
	);
});
