import { Flex, useToast } from '@chakra-ui/react';
import { useAtom, useSetAtom, useStore } from 'jotai';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import ReactPlayer from 'react-player';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { defaultMediaControls, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { upNextAtom } from '../../atoms/UpNextAtom';
import { api } from '../../util/api';
import { roomPlayback, roomPosition } from '../../util/roomSync';
import MediaSlider from '../layout/MediaSlider';
import { canReadAudio, listenTo } from '../../util/audioLevels';
import { player } from '../../util/playerElement';
import { hasRequestedSyncRef, isHostAtom, socket } from './AppFlow';

export default memo(function MediaPlayer() {
	const [songURL, setSongURL] = useState<string | undefined>(undefined);
	const playerRef = useRef<any>(null);
	const [isHost] = useAtom(isHostAtom);
	const toast = useToast();
	const [mediaControls, setMediaControls] = useAtom(mediaControlsAtom);
	const [currentMedia, setCurrentMedia] = useAtom(currentMediaAtom);
	const setCurrentSeconds = useSetAtom(currentSecondsAtom);
	const setupCountRef = useRef(0);
	const [pendingPlayback, setPendingPlayback] = useState(false);
	const [discordActivityStatus] = useAtom(discordActivityStatusAtom);
	const [currentPlaylist, setCurrentPlaylist] = useAtom(currentPlaylistAtom);
	const [upNext, setUpNext] = useAtom(upNextAtom);

	const patchControls = useCallback(
		(patch: Partial<typeof defaultMediaControls>) =>
			setMediaControls((prev) => ({ ...(prev ?? defaultMediaControls), ...patch })),
		[setMediaControls]
	);

	const store = useStore();
	const lastCorrection = useRef(0);

	// The host's player decides for itself; a guest's copies what the room last said about this song.
	const shouldPlay = useCallback(
		() => store.get(isHostAtom) || roomPlayback.mediaId !== store.get(currentMediaAtom)?.id || roomPlayback.isPlaying,
		[store]
	);

	const followHost = useCallback(() => {
		const audio = playerRef.current;
		if (store.get(isHostAtom) || !audio || !(audio.readyState > 0)) return;
		if (roomPlayback.mediaId !== store.get(currentMediaAtom)?.id) return;

		// Small differences are left alone, and so is a seek that was only just made: chasing them would stutter.
		const target = roomPosition();
		const allowed = roomPlayback.isPlaying ? 1.2 : 0.4;
		if (Math.abs(audio.currentTime - target) > allowed && Date.now() - lastCorrection.current > 2000) {
			lastCorrection.current = Date.now();
			audio.currentTime = target;
		}

		if (roomPlayback.isPlaying && audio.paused) audio.play?.()?.catch?.(() => {});
		if (!roomPlayback.isPlaying && !audio.paused) audio.pause?.();
	}, [store]);

	useEffect(() => {
		window.addEventListener('harmony-sync', followHost);
		return () => window.removeEventListener('harmony-sync', followHost);
	}, [followHost]);

	// The length in YouTube's listing isn't always that of the audio that plays, so once the audio says how long it
	// is, that is the length shown, seeked by and used to pick lyrics.
	const applyRealDuration = useCallback(() => {
		const audio = playerRef.current as HTMLMediaElement | null;
		const media = store.get(currentMediaAtom);
		const seconds = Math.round(audio?.duration ?? 0);
		if (!media || !Number.isFinite(seconds) || seconds <= 0 || Math.abs(seconds - media.duration) <= 1) return;
		// Right after a change of song the element can still hold the previous one.
		if (!audio?.currentSrc.startsWith('blob:') && !audio?.currentSrc.includes(media.id)) return;

		setCurrentMedia({ ...media, duration: seconds });
		const queue = store.get(currentPlaylistAtom);
		const queued = queue[media.id];
		if (queued) setCurrentPlaylist({ ...queue, [media.id]: { ...queued, duration: seconds } });
	}, [store, setCurrentMedia, setCurrentPlaylist]);

	// What Discord shows: the song, and while it plays how far along it is, worked out from the audio itself (not from when it
	// was asked for, which is earlier than when it starts). Paused, it shows no progress, as Discord would keep counting.
	// Sent once things settle: a change of song pauses and plays in quick succession, and Discord limits how often it listens.
	const activityTimer = useRef<number>();
	const sendActivity = useCallback(() => {
		window.clearTimeout(activityTimer.current);
		activityTimer.current = window.setTimeout(() => {
			const media = store.get(currentMediaAtom);
			const audio = playerRef.current as HTMLMediaElement | null;
			if (!media || !audio) return;
			const playing = !audio.paused && !audio.ended && audio.readyState >= 3;
			const length = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : media.duration;
			const start = Math.round(Date.now() - audio.currentTime * 1000);

			const activity = {
				type: 2,
				instance: true,
				details: media.name,
				state: media.album?.name ? `${media.album.name} - ${media.artist.name}` : media.artist.name,
				assets: { large_image: media.thumbnail },
				...(playing ? { timestamps: length > 0 ? { start, end: Math.round(start + length * 1000) } : { start } } : {})
			};
			if (window.discordSDK) void window.discordSDK.commands.setActivity({ activity }).catch(() => {});
			if ('api' in window) {
				// @ts-expect-error Desktop API
				window.api.setActivity(activity);
			}
		}, 800);
	}, [store]);
	useEffect(() => () => window.clearTimeout(activityTimer.current), []);

	const mediaPlayerSetup = useCallback(async () => {
		console.log('mediaPlayerSetup called', { currentMedia });
		if (!currentMedia) {
			return null;
		}

		const currentSetup = ++setupCountRef.current;

		if (songURL) {
			URL.revokeObjectURL(songURL);
			setSongURL(undefined);
		}

		setCurrentSeconds(0);

		if (discordActivityStatus.isActivity) {
			const res = await api.getMediaStream(currentMedia.id).catch(() => null);

			if (currentSetup !== setupCountRef.current) {
				if (res) {
					res.body?.cancel();
				}
				return;
			}

			if (!res) {
				setMediaControls((prev) => ({
					...(prev ?? defaultMediaControls),
					isLoading: false,
					isPlaying: false
				}));

				setCurrentMedia(null);

				toast({
					status: 'error',
					variant: 'subtle',
					position: 'top',
					title: 'Unable to get media information. Please try again later.'
				});

				return;
			}

			const blob = await res.blob().catch(() => null);

			if (currentSetup !== setupCountRef.current) {
				return;
			}

			if (!blob) {
				setMediaControls((prev) => ({
					...(prev ?? defaultMediaControls),
					isLoading: false,
					isPlaying: false
				}));

				setCurrentMedia(null);

				toast({
					status: 'error',
					variant: 'subtle',
					position: 'top',
					title: 'Media not available. Please try again later.'
				});

				return;
			}

			const newURL = URL.createObjectURL(blob);
			setSongURL(newURL);
		} else {
			setSongURL(api.getStreamURL(currentMedia.id));
		}

		// Still loading: the player says when the audio can actually start.
		setMediaControls((prev) => ({ ...(prev ?? defaultMediaControls), isPlaying: shouldPlay() }));

		if ('mediaSession' in navigator) {
			navigator.mediaSession.metadata = new MediaMetadata({
				title: currentMedia.name,
				artist: currentMedia.artist.name,
				album: currentMedia.album?.name,
				artwork: currentMedia.thumbnail
					? [
							{
								src: currentMedia.thumbnail,
								sizes: '250x250',
								type: 'image/png'
							}
						]
					: []
			});
		}
	}, [currentMedia?.id, setCurrentMedia]);

	useEffect(() => {
		if (currentMedia) {
			setMediaControls((prev) => ({
				...(prev ?? defaultMediaControls),
				isLoading: true,
				isPlaying: false
			}));
			mediaPlayerSetup();
		}
		return () => {
			if (songURL) {
				URL.revokeObjectURL(songURL);
			}
		};
	}, [currentMedia?.id]);

	useEffect(() => {
		if (!mediaControls) {
			setMediaControls({
				...defaultMediaControls,
				isLoading: !!currentMedia
			});
		}
	}, []);

	// Suggestions for when the playlist runs out: fetched when there are none left that aren't already in it.
	const hasPlaylist = Object.keys(currentPlaylist).length > 0;
	const hasSuggestion = upNext.some((media) => !currentPlaylist[media.id]);

	useEffect(() => {
		if (!hasPlaylist) {
			if (upNext.length > 0) setUpNext([]);
			return;
		}
		const seed = currentMedia ?? Object.values(currentPlaylist)[0];
		if (hasSuggestion || !seed) return;

		let cancelled = false;
		api.content.getUpNext(seed.id).then((results) => {
			const fresh = (results || []).filter((media: { id: string }) => !currentPlaylist[media.id]);
			if (!cancelled && fresh.length > 0) setUpNext(fresh);
		});
		return () => {
			cancelled = true;
		};
	}, [hasPlaylist, hasSuggestion, currentMedia?.id]);

	useEffect(() => {
		if (pendingPlayback && songURL) {
			setMediaControls((prev) => ({ ...(prev ?? defaultMediaControls), isPlaying: true }));
			setPendingPlayback(false);
		}
	}, [pendingPlayback, songURL, setMediaControls]);

	useEffect(() => {
		function handleHarmonySeek(e: any) {
			if (typeof e.detail?.seconds === 'number' && playerRef.current) {
				if (typeof playerRef.current.seekTo === 'function') {
					playerRef.current.seekTo(e.detail.seconds, 'seconds');
				} else if ('currentTime' in playerRef.current) {
					playerRef.current.currentTime = e.detail.seconds;
				}
			}
		}
		window.addEventListener('harmony-seek', handleHarmonySeek);
		return () => {
			window.removeEventListener('harmony-seek', handleHarmonySeek);
		};
	}, []);

	const seekTo = useCallback(
		(to: number) => {
			if (!playerRef.current) return;
			if (typeof playerRef.current.seekTo === 'function') {
				playerRef.current.seekTo(to, 'seconds');
			} else if ('currentTime' in playerRef.current) {
				playerRef.current.currentTime = to;
			}
		},
		[playerRef]
	);

	// A listener follows the host, so the keyboard's media keys and the system's media controls must not play, pause or
	// seek their copy. Left alone, the browser does that itself; a handler that does nothing stops it.
	useEffect(() => {
		if (isHost || !('mediaSession' in navigator)) return;

		const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
			try {
				navigator.mediaSession.setActionHandler(action, handler);
			} catch {
				// An action this browser doesn't have needs no blocking.
			}
		};
		const actions: MediaSessionAction[] = ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto'];
		for (const action of actions) set(action, () => {});
		return () => {
			for (const action of actions) set(action, null);
		};
	}, [isHost]);

	// With the screen off a phone may hold back React's renders, so the audio element is told what to do by its own
	// events: a new song starts by itself once it can, and the system's media controls always know the state.
	const warmedRef = useRef<string | null>(null);
	const warmNext = useCallback(
		(seconds: number) => {
			const media = store.get(currentMediaAtom);
			const audio = playerRef.current as HTMLMediaElement | null;
			if (!media || !audio || !(audio.duration > 0) || audio.duration - seconds > 20) return;
			const queue = Object.keys(store.get(currentPlaylistAtom));
			const nextId = queue[queue.indexOf(media.id) + 1];
			if (!nextId || warmedRef.current === nextId) return;
			warmedRef.current = nextId;
			// Lets the server work out the next song's stream now, so it starts at once when this one ends.
			const probe = new Audio();
			probe.preload = 'metadata';
			probe.src = api.getStreamURL(nextId);
			setTimeout(() => {
				probe.removeAttribute('src');
				probe.load();
			}, 8000);
		},
		[store]
	);

	useEffect(() => {
		if (!('mediaSession' in navigator)) return;
		navigator.mediaSession.playbackState = mediaControls?.isPlaying ? 'playing' : 'paused';
	}, [mediaControls?.isPlaying]);

	const currentPlaylistIdArray = [...Object.keys(currentPlaylist)];
	const currentMediaIndex = currentMedia && currentPlaylistIdArray.indexOf(currentMedia.id);

	/** The next song of the playlist, or the next suggestion once it runs out. False when there is neither. */
	function playNext(): boolean {
		if (currentPlaylistIdArray.length > 0 && typeof currentMediaIndex === 'number' && currentMediaIndex >= 0) {
			const nextId = currentPlaylistIdArray[currentMediaIndex + 1];
			const nextMedia = nextId ? currentPlaylist[nextId] : undefined;
			if (nextMedia) {
				setCurrentMedia(nextMedia);
				return true;
			}
		}

		// Carry on with the suggestions. What plays joins the playlist, so it stays there once it's over.
		const suggested = upNext.find((media) => !currentPlaylist[media.id]);
		if (!suggested) return false;
		setCurrentPlaylist({ ...currentPlaylist, [suggested.id]: suggested });
		setCurrentMedia(suggested);
		// It stays in the Up Next list: the panel shows only what the queue lacks, so the song leaves one list as it joins the
		// other. Taking it out here left it in neither for a moment, until the queue had drawn it.
		return true;
	}

	// Controls outside the page, such as the desktop app's tray menu. Kept in a ref so the listener, added once,
	// always acts on the current playlist.
	const commandRef = useRef<(command: unknown) => void>(() => {});
	commandRef.current = (command) => {
		// Only the host of a session controls playback.
		if (!isHost || !currentMedia) return;
		if (command === 'play-pause') patchControls({ isPlaying: !mediaControls?.isPlaying });
		if (command === 'next') playNext();
		if (command === 'previous') {
			const previousId = currentPlaylistIdArray[(currentMediaIndex ?? 0) - 1];
			const previous = previousId ? currentPlaylist[previousId] : undefined;
			if (previous) setCurrentMedia(previous);
		}
	};

	useEffect(() => {
		const onCommand = (event: Event) => commandRef.current((event as CustomEvent).detail);
		window.addEventListener('harmony-command', onCommand);

		// The keyboard's next and previous keys (and the system's media controls). Play and pause work on their own.
		const session = 'mediaSession' in navigator ? navigator.mediaSession : null;
		session?.setActionHandler('nexttrack', () => commandRef.current('next'));
		session?.setActionHandler('previoustrack', () => commandRef.current('previous'));

		return () => {
			window.removeEventListener('harmony-command', onCommand);
			session?.setActionHandler('nexttrack', null);
			session?.setActionHandler('previoustrack', null);
		};
	}, []);

	return (
		<Flex direction='column' w='100%' h='100%' gap='0px' maxH='100%'>
			<ReactPlayer
				wrapper='div'
				src={songURL}
				ref={playerRef}
				// Lets the sound wave read the audio; the streaming server allows it.
				crossOrigin={canReadAudio() ? 'anonymous' : undefined}
				width='0px'
				height='0px'
				style={{
					display: 'none',
					overflow: 'hidden'
				}}
				playing={mediaControls?.isPlaying ?? false}
				volume={mediaControls?.volume ?? 1}
				muted={mediaControls?.isMuted ?? false}
				loop={mediaControls?.isLooping ?? false}
				onTimeUpdate={(eOrState: any) => {
					const seconds =
						typeof eOrState?.target?.currentTime === 'number'
							? eOrState.target.currentTime
							: typeof eOrState?.playedSeconds === 'number'
								? eOrState.playedSeconds
								: undefined;
					if (typeof seconds === 'number') setCurrentSeconds(seconds);
				}}
				onProgress={(p: any) => {
					if (typeof p?.playedSeconds === 'number') setCurrentSeconds(p.playedSeconds);
				}}
				// Functional updates: these fire from the media element at any time, and spreading the value from the
				// last render could bring back a flag (like isLoading) that has since been cleared.
				onPlay={() => patchControls({ isPlaying: true })}
				onPause={() => {
					patchControls({ isPlaying: false, isBuffering: false });
					sendActivity();
				}}
				onEnded={() => {
					if (!playNext()) patchControls({ isPlaying: false });
				}}
				onSeeked={() => {
					const position =
						typeof playerRef.current.currentTime === 'number'
							? playerRef.current.currentTime
							: typeof playerRef.current.getCurrentTime === 'function'
								? playerRef.current.getCurrentTime()
								: 0;
					if (isHost) socket?.emit('seekTo', position);
					sendActivity();
				}}
				onWaiting={() => patchControls({ isBuffering: true })}
				onPlaying={() => {
					listenTo(playerRef.current);
					player.element = playerRef.current;
					// Also here, for a length that arrived before the song it belongs to was current.
					applyRealDuration();
					patchControls({ isBuffering: false, isLoading: false, isPlaying: true });
					sendActivity();
				}}
				// The first moment a newly loaded song can be moved. A paused room sends nothing more, so without this a
				// guest joining it would sit at the start.
				onDurationChange={() => {
					applyRealDuration();
					sendActivity();
				}}
				onLoadedMetadata={() => {
					player.element = playerRef.current;
					lastCorrection.current = 0;
					followHost();
				}}
				// Enough has arrived to play. A paused guest gets no "playing" event, so this ends the loading for them.
				onCanPlay={() => patchControls({ isBuffering: false, isLoading: false })}
				// Despite its name, this comes as soon as the audio starts being asked for.
				onReady={() => {
					patchControls({ isPlaying: shouldPlay() });
					// A newly loaded song starts at zero; move it to where the host is.
					lastCorrection.current = 0;
					followHost();
					if (!isHost && !hasRequestedSyncRef.current) {
						socket?.emit('requestSyncMedia');
						hasRequestedSyncRef.current = true;
					}
				}}
				onError={() => {
					patchControls({ isBuffering: false, isLoading: false, isPlaying: false });
					toast({
						status: 'error',
						variant: 'subtle',
						position: 'top',
						title: 'Unable to load media. Please try again later.'
					});
				}}
			/>
			<MediaSlider seekTo={seekTo} />
		</Flex>
	);
});
