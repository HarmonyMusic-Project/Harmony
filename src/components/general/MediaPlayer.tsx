import { Flex, useToast } from '@chakra-ui/react';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactPlayer from 'react-player';
import { automixOnAtom } from '../../atoms/AutomixOnAtom';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { mixFromSecondsAtom, mixTransitionAtom } from '../../atoms/MixTransitionAtom';
import { defaultMediaControls, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { LYRICS_TAB, sidebarTabAtom } from '../../atoms/SidebarTabAtom';
import { upNextAtom } from '../../atoms/UpNextAtom';
import type { Media } from '../../types/content/Media';
import { canActAsAccount, reportPlay } from '../../util/account';
import { api } from '../../util/api';
import {
	MIX_SECONDS,
	type BeatMix,
	analysisOf,
	beatMix,
	canFade,
	crossfade,
	planFade,
	planMix,
	prepare,
	study
} from '../../util/automix';
import { isLocalId } from '../../util/localFiles';
import { learnShared, localObjectURL, sharedURL } from '../../util/localLibrary';
import { lyricsQuery, prefetchLyrics } from '../../util/lyricsPrefetch';
import { roomPlayback, roomPosition } from '../../util/roomSync';
import MediaSlider from '../layout/MediaSlider';
import { canReadAudio, listenTo, refreshVolume, setLevelSource } from '../../util/audioLevels';
import { levelOf } from '../../util/volumeCurve';
import { player } from '../../util/playerElement';
import { canControlAtom, hasRequestedSyncRef, isHostAtom, sendControl, socket } from './AppFlow';

/** Where a song's sound comes from: the streaming server, or, for a file from this device, an address for the file itself. */
const playbackURL = (id: string) => (isLocalId(id) ? (localObjectURL(id) ?? sharedURL(id) ?? '') : api.getStreamURL(id));

/** One of the two audio elements. One plays the song; the other is made ready with the next, so they can overlap. */
type Deck = { url?: string; mediaId?: string };
/** The next song, once made ready on the deck that isn't playing. */
type Armed = { id: string; deck: number };
/** How long before the next song takes over it is made ready for the Lyrics tab. */
const PREFETCH_SECONDS = 10;
/** How long before the end of a song Automix fetches the next: early enough for a slow answer, or a second try. */
const ARM_SECONDS = 120;
/** With this little left, a next song that hasn't arrived whole is streamed instead, so it can at least start on time. */
const LATE_SECONDS = 25;
/** How long to leave a next song that couldn't be fetched before trying again. */
const REARM_AFTER = 8000;
/** How long a picked song may take to load while the one before plays on. */
const HANDOVER_WAIT = 4000;
/** How many seconds a song may stand still, when it should be playing, before it is loaded again. */
const STUCK_SECONDS = 15;
/** How often a song is loaded again before it is given up on, and how many in a row are passed over before stopping. */
const MAX_RELOADS = 2;
const MAX_PASSED_OVER = 3;
/** For how long after the last song ended suggestions that arrive late still carry on from it. */
const CARRY_ON_FOR = 30_000;

export default memo(function MediaPlayer() {
	const [decks, setDecks] = useState<Deck[]>([{}, {}]);
	const decksRef = useRef(decks);
	decksRef.current = decks;
	const [active, setActiveState] = useState(0);
	const activeRef = useRef(0);
	const setActive = useCallback((index: number) => {
		activeRef.current = index;
		setActiveState(index);
	}, []);
	// The deck that is fading out while the other fades in.
	const [fadingDeck, setFadingDeckState] = useState<number | null>(null);
	const fadingRef = useRef<number | null>(null);
	const setFadingDeck = useCallback((index: number | null) => {
		fadingRef.current = index;
		setFadingDeckState(index);
	}, []);
	const deckRefs = useRef<any[]>([null, null]);
	// Everything below reads "the player" as whichever deck is playing now.
	const playerRef = useMemo(
		() =>
			({
				get current() {
					return deckRefs.current[activeRef.current];
				}
			}) as { current: any },
		[]
	);
	const songURL = decks[active]?.url;
	const [isHost] = useAtom(isHostAtom);
	const toast = useToast();
	const [mediaControls, setMediaControls] = useAtom(mediaControlsAtom);
	const [currentMedia, setCurrentMedia] = useAtom(currentMediaAtom);
	const setCurrentSeconds = useSetAtom(currentSecondsAtom);
	const setMixTransition = useSetAtom(mixTransitionAtom);
	const setMixFromSeconds = useSetAtom(mixFromSecondsAtom);
	// The song that was playing before this one, for the player bar to show while it is mixed away.
	const previousMediaRef = useRef<Media | null>(null);
	const leavingRef = useRef<Media | null>(null);
	const setupCountRef = useRef(0);
	const [pendingPlayback, setPendingPlayback] = useState(false);
	const [discordActivityStatus] = useAtom(discordActivityStatusAtom);
	const [currentPlaylist, setCurrentPlaylist] = useAtom(currentPlaylistAtom);
	const [upNext, setUpNext] = useAtom(upNextAtom);

	const patchControls = useCallback(
		(patch: Partial<typeof defaultMediaControls>) =>
			setMediaControls((prev) => ({
				...(prev ?? defaultMediaControls),
				...patch
			})),
		[setMediaControls]
	);

	const store = useStore();
	const lastCorrection = useRef(0);

	/**
	 * Whether the deck being heard holds the song the app shows. While a picked song loads on the other deck it doesn't: what
	 * the deck then reports (its time, its length, its end) is about the song before, and says nothing of the current one.
	 */
	const isDeckCurrent = useCallback(() => {
		const id = store.get(currentMediaAtom)?.id;
		return !!id && decksRef.current[activeRef.current]?.mediaId === id;
	}, [store]);

	// The host's player decides for itself; a guest's copies what the room last said about this song.
	const shouldPlay = useCallback(
		() => store.get(isHostAtom) || roomPlayback.mediaId !== store.get(currentMediaAtom)?.id || roomPlayback.isPlaying,
		[store]
	);

	const followHost = useCallback(() => {
		const audio = playerRef.current;
		if (store.get(isHostAtom) || !audio || !(audio.readyState > 0)) return;
		if (roomPlayback.mediaId !== store.get(currentMediaAtom)?.id) return;
		// While the next song is being brought in, the player still holds the one going: it is not to be moved to the next one's place.
		if (decksRef.current[activeRef.current]?.mediaId !== roomPlayback.mediaId) return;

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
		if (!isDeckCurrent()) return;
		if (!audio?.currentSrc.startsWith('blob:') && !audio?.currentSrc.includes(media.id)) return;

		setCurrentMedia({ ...media, duration: seconds });
		const queue = store.get(currentPlaylistAtom);
		const queued = queue[media.id];
		if (queued)
			setCurrentPlaylist({
				...queue,
				[media.id]: { ...queued, duration: seconds }
			});
	}, [store, isDeckCurrent, setCurrentMedia, setCurrentPlaylist]);

	// What Discord shows: the song, and while it plays how far along it is, worked out from the audio itself (not from when it
	// was asked for, which is earlier than when it starts). Paused, it shows no progress, as Discord would keep counting.
	// Sent once things settle: a change of song pauses and plays in quick succession, and Discord limits how often it listens.
	const activityTimer = useRef<number>();
	const sendActivity = useCallback(() => {
		window.clearTimeout(activityTimer.current);
		activityTimer.current = window.setTimeout(() => {
			const media = store.get(currentMediaAtom);
			const audio = playerRef.current as HTMLMediaElement | null;
			// While the song loads elsewhere there is no telling where it is: this is asked for again once it comes in.
			if (!media || !audio || !isDeckCurrent()) return;
			const playing = !audio.paused && !audio.ended && audio.readyState >= 3;
			const length = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : media.duration;
			const start = Math.round(Date.now() - audio.currentTime * 1000);

			const activity = {
				type: 2,
				instance: true,
				details: media.name,
				state: media.album?.name ? `${media.album.name} - ${media.artist.name}` : media.artist.name,
				// A cover from a file on this device is an address only this window can open.
				assets: { large_image: isLocalId(media.id) ? undefined : media.thumbnail },
				...(playing
					? {
							timestamps: length > 0 ? { start, end: Math.round(start + length * 1000) } : { start }
						}
					: {})
			};
			if (window.discordSDK) void window.discordSDK.commands.setActivity({ activity }).catch(() => {});
			if ('api' in window) {
				// @ts-expect-error Desktop API
				window.api.setActivity(activity);
			}
		}, 800);
	}, [store, isDeckCurrent]);
	useEffect(() => () => window.clearTimeout(activityTimer.current), []);

	// react-player starts its audio without catching a refusal, so every skip that stops a song just as it starts logs
	// an "interrupted by a call to pause()" error. It is only the song changing: nothing to report.
	useEffect(() => {
		const quiet = (event: PromiseRejectionEvent) => {
			const reason = event.reason as { name?: string; message?: string } | undefined;
			if (reason?.name === 'AbortError' && /play\(\) request was interrupted/.test(reason.message ?? '')) event.preventDefault();
		};
		window.addEventListener('unhandledrejection', quiet);
		return () => window.removeEventListener('unhandledrejection', quiet);
	}, []);

	const publishMetadata = useCallback((media: NonNullable<typeof currentMedia>) => {
		if (!('mediaSession' in navigator)) return;
		navigator.mediaSession.metadata = new MediaMetadata({
			title: media.name,
			artist: media.artist.name,
			album: media.album?.name,
			artwork: media.thumbnail ? [{ src: media.thumbnail, sizes: '250x250', type: 'image/png' }] : []
		});
	}, []);

	/** What the deck that is playing is given to play. */
	const setActiveURL = useCallback(
		(url: string | undefined, mediaId?: string) =>
			setDecks((prev) =>
				prev.map((deck, i) => (i === activeRef.current ? { url, mediaId: url ? mediaId : undefined } : deck))
			),
		[]
	);

	// Automix (see util/automix.ts). Near the end of a song the next one is fetched whole onto the idle deck ("armed") and
	// read; then it is started under the end of this one, beatmatched if the music allows, and the volumes cross. The
	// songs change in the app the moment the next one comes in.
	const armedRef = useRef<Armed | null>(null);
	const armingRef = useRef<string | null>(null);
	// The overlap going on (and, for a beatmatched one, the easing back to the song's own tempo after it).
	const mixRef = useRef<{ finish: () => void; cancel?: () => void } | null>(null);
	// While one is, the volume and speed of the decks are the engine's: they are not reset by the player on each render.
	const mixingRef = useRef(false);
	// The deck whose time the player bar shows, while it shows a mix: that of the song going.
	const shownMixRef = useRef<{ deck: number } | null>(null);
	const [, redraw] = useState(0);
	/** The song that ended with nothing to follow it, and when. */
	const ranOutRef = useRef<{ id: string; at: number } | null>(null);
	const triggeredRef = useRef<string | null>(null);
	const watchRef = useRef<ReturnType<typeof setInterval>>();
	/** The moment being watched for, and the song it is in. */
	const watchedRef = useRef<{ id: string; moment: number } | null>(null);
	const stopWatching = useCallback(() => {
		clearInterval(watchRef.current);
		watchRef.current = undefined;
		watchedRef.current = null;
	}, []);
	/** Stops the download of the next song. */
	const armAbortRef = useRef<AbortController | null>(null);
	/** The next song that couldn't be had, when, and whether that was by streaming it. */
	const armFailedRef = useRef<{ id: string; at: number; streamed: boolean } | null>(null);
	const studiedRef = useRef<string | null>(null);
	const discordRef = useRef(false);
	discordRef.current = discordActivityStatus.isActivity;

	// What the slider and the mute button ask for, for the desktop app on Linux (see util/audioLevels.ts).
	const controlsRef = useRef(mediaControls);
	controlsRef.current = mediaControls;
	useEffect(() => {
		setLevelSource(() => {
			if (controlsRef.current?.isMuted) return 0;
			return mixingRef.current ? null : levelOf(controlsRef.current?.volume ?? 1);
		});
	}, []);
	useEffect(() => {
		refreshVolume();
	}, [mediaControls?.volume, mediaControls?.isMuted]);

	const endMix = useCallback((hard: boolean) => {
		const mix = mixRef.current;
		if (!mix) return;
		if (hard && mix.cancel) mix.cancel();
		else mix.finish();
	}, []);

	const freeDeck = useCallback((index: number) => {
		const element = deckRefs.current[index] as HTMLMediaElement | null;
		try {
			element?.pause();
		} catch {
			// Nothing to stop.
		}
		const url = decksRef.current[index]?.url;
		if (!url) return;
		setDecks((prev) => prev.map((deck, i) => (i === index ? {} : deck)));
		// Once the element has let go of it.
		if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 1500);
	}, []);

	/** Ends an overlap at once, with nothing left of it: the song going is stopped and its deck is free for another. */
	const abandonMix = useCallback(() => {
		endMix(true);
		shownMixRef.current = null;
		setMixTransition(null);
		const going = fadingRef.current;
		setFadingDeck(null);
		if (going !== null && going !== activeRef.current) freeDeck(going);
	}, [endMix, setMixTransition, setFadingDeck, freeDeck]);

	const discardArmed = useCallback(() => {
		armingRef.current = null;
		armAbortRef.current?.abort();
		armAbortRef.current = null;
		const armed = armedRef.current;
		armedRef.current = null;
		if (armed && armed.deck !== activeRef.current && decksRef.current[armed.deck]?.mediaId === armed.id)
			freeDeck(armed.deck);
	}, [freeDeck]);

	/** Puts the next song on the idle deck, where it loads and waits. */
	const armWith = useCallback((id: string, url: string) => {
		const deck = 1 - activeRef.current;
		setDecks((prev) => prev.map((d, i) => (i === deck ? { url, mediaId: id } : d)));
		armedRef.current = { id, deck };
	}, []);

	/** Makes the next song ready. `late` if there is no more time to fetch it whole: it is streamed. */
	const arm = useCallback(
		(id: string, late: boolean) => {
			if (armedRef.current?.id === id && armedRef.current.deck === 1 - activeRef.current) return;
			if (armingRef.current === id && !late) return;
			const failed = armFailedRef.current?.id === id ? armFailedRef.current : null;
			if (failed && Date.now() - failed.at < REARM_AFTER && (failed.streamed || !late)) return;

			discardArmed();
			if (late) {
				const url = playbackURL(id);
				if (url) armWith(id, url);
				return;
			}
			const stop = new AbortController();
			armingRef.current = id;
			armAbortRef.current = stop;
			void prepare(id, stop.signal).then((result) => {
				if (stop.signal.aborted || armAbortRef.current !== stop) {
					if (result) URL.revokeObjectURL(result.url);
					return;
				}
				armingRef.current = null;
				armAbortRef.current = null;
				if (result) armWith(id, result.url);
				else armFailedRef.current = { id, at: Date.now(), streamed: false };
			});
		},
		[discardArmed, armWith]
	);

	/**
	 * Brings in the song made ready. False if it isn't there to bring in, and the song loads as usual. `play` is whether it is
	 * to start playing (not if the listener paused while it was on its way).
	 */
	const startArmed = useCallback(
		(armed: Armed, media: NonNullable<typeof currentMedia>, play = true) => {
			const outIndex = activeRef.current;
			const inIndex = armed.deck;
			const outgoing = deckRefs.current[outIndex] as HTMLMediaElement | null;
			const incoming = deckRefs.current[inIndex] as HTMLMediaElement | null;
			if (inIndex === outIndex || !incoming || decksRef.current[inIndex]?.mediaId !== media.id) return false;
			// A song that failed to load would be silence, with nothing to say so.
			if (incoming.error) return false;
			const ready = incoming.readyState >= 3;

			// An easing back to tempo from an earlier mix is cut short: the outgoing song must be at its own speed.
			abandonMix();
			// Muted, a mix has no volume to make: its graph (see mixOutput.ts) can't hear the mute that the elements do.
			const level = () => {
				const controls = store.get(mediaControlsAtom);
				return controls?.isMuted ? 0 : levelOf(controls?.volume ?? 1);
			};
			const willPlay = play && shouldPlay();
			const outPlaying = !!outgoing && !outgoing.paused && !outgoing.ended && outgoing.duration > 0;
			const seconds = MIX_SECONDS;
			const outAnalysis = analysisOf(decksRef.current[outIndex]?.mediaId ?? '');
			const inAnalysis = analysisOf(media.id);
			const now = outgoing?.currentTime ?? 0;
			const mix = planMix(outAnalysis, inAnalysis, seconds, outgoing?.duration ?? 0);

			// Beatmatched only if the song is reached at the moment planned for it (or a little after: it then comes in
			// part-way through); a skip, or a mix started too late to be made right, is a plain, quick fade instead.
			const beat: BeatMix | null =
				mix.kind === 'beat' &&
				outPlaying &&
				willPlay &&
				ready &&
				now >= mix.startAt - 0.6 &&
				now <= mix.startAt + mix.overlap * 0.5
					? mix
					: null;
			const fadeMix = mix.kind === 'fade' ? mix : planFade(outAnalysis, inAnalysis, seconds, outgoing?.duration ?? 0);
			const natural = outPlaying && now >= fadeMix.startAt - 4;
			// Never longer than what is left of the song: after a seek to near the end, the fade is what remains of it.
			const remaining = outPlaying ? outgoing.duration - now : 0;
			const fade = beat ? 0 : outPlaying && willPlay && ready ? Math.min(natural ? fadeMix.overlap : 1.2, Math.max(0.8, remaining)) : 0;

			// A skip starts the song from its beginning; the end of the one before can bring it in past a long quiet intro.
			const startOffset = (natural ? fadeMix.from : undefined) ?? Math.min(inAnalysis?.firstAudible ?? 0, 8);

			armedRef.current = null;
			mixingRef.current = !!beat || fade > 0;
			const endOfFade = () => {
				shownMixRef.current = null;
				setMixTransition(null);
				setFadingDeck(null);
				freeDeck(outIndex);
			};
			const settled = () => {
				mixRef.current = null;
				mixingRef.current = false;
				redraw((n) => n + 1);
			};

			if (beat && outgoing) {
				// Placed, sped to the outgoing tempo and silent; played just below, once it is the active deck.
				mixRef.current = beatMix(
					outgoing,
					incoming,
					beat,
					level,
					() => {
						shownMixRef.current = null;
						setMixTransition(null);
						setFadingDeck(null);
						freeDeck(outIndex);
					},
					() => {
						mixRef.current = null;
						mixingRef.current = false;
						shownMixRef.current = null;
						setMixTransition(null);
						redraw((n) => n + 1);
					}
				);
				setFadingDeck(outIndex);
			} else {
				try {
					incoming.currentTime = startOffset;
				} catch {
					// It starts from the beginning.
				}
				incoming.volume = fade > 0 ? 0 : level();
				if (fade > 0 && outgoing) {
					setFadingDeck(outIndex);
					mixRef.current = crossfade(outgoing, incoming, fade, level, fadeMix.trims, endOfFade, settled);
				} else {
					freeDeck(outIndex);
				}
			}

			// The player bar shows both songs for the length of a real overlap (not for a quick fade after a skip).
			const leaving = leavingRef.current;
			const overlap = beat ? beat.overlap : fade;
			if (leaving && leaving.id === decksRef.current[outIndex]?.mediaId && overlap >= 1.5) {
				shownMixRef.current = { deck: outIndex };
				setMixFromSeconds(now);
				// Its length as the audio gave it: the copy kept from before may still hold the listing's.
				const length = outgoing && Number.isFinite(outgoing.duration) ? Math.round(outgoing.duration) : leaving.duration;
				setMixTransition({ from: { ...leaving, duration: length }, to: media, seconds: overlap, bpm: beat?.bpm });
			}

			setActive(inIndex);
			if (willPlay) void incoming.play()?.catch(() => {});

			// What the player's events would have done: this deck has been loaded and ready while idle, so none will come.
			setCurrentSeconds(incoming.currentTime);
			publishMetadata(media);
			listenTo(incoming);
			player.element = incoming;
			lastCorrection.current = 0;
			applyRealDuration();
			// If it isn't ready after all, its own events say when it is.
			patchControls({
				isBuffering: false,
				isLoading: !ready,
				isPlaying: willPlay
			});
			sendActivity();
			followHost();
			return true;
		},
		[
			store,
			shouldPlay,
			setActive,
			setFadingDeck,
			freeDeck,
			abandonMix,
			setMixTransition,
			setMixFromSeconds,
			setCurrentSeconds,
			publishMetadata,
			applyRealDuration,
			patchControls,
			sendActivity,
			followHost
		]
	);

	/** The song after this one: the next in the playlist, or else the next suggestion. */
	const nextAfter = useCallback(
		(id: string) => {
			const queue = store.get(currentPlaylistAtom);
			const ids = Object.keys(queue);
			const at = ids.indexOf(id);
			const next = at >= 0 ? queue[ids[at + 1] ?? ''] : undefined;
			return next ?? store.get(upNextAtom).find((media) => !queue[media.id]);
		},
		[store]
	);

	/** Run as the song plays: reads it, makes the next one ready, and (for the host) starts that one when its moment comes. */
	const automixTick = useCallback(() => {
		const seconds = MIX_SECONDS;
		if (!store.get(automixOnAtom) || !canFade() || discordRef.current) return;
		const media = store.get(currentMediaAtom);
		const element = playerRef.current as HTMLMediaElement | null;
		if (!media || !element || element.paused || !(element.duration > 0) || mixRef.current || !isDeckCurrent()) return;
		if (store.get(mediaControlsAtom)?.isLooping) return stopWatching();

		const remaining = element.duration - element.currentTime;
		// This song has no copy of its own to be read from (it started streaming), so it is fetched once more, early.
		if (remaining <= ARM_SECONDS + 30 && !analysisOf(media.id) && studiedRef.current !== media.id) {
			studiedRef.current = media.id;
			void study(media.id);
		}
		// Early enough for a slow first fetch of the next song (the server may have to prepare it) to be done in time.
		if (remaining > ARM_SECONDS) return stopWatching();

		const next = nextAfter(media.id);
		if (!next) return stopWatching();
		arm(next.id, remaining <= LATE_SECONDS);

		if (!store.get(isHostAtom) || triggeredRef.current === media.id) return;
		const analysis = analysisOf(media.id);
		// Waits for this song to have been read, if there is time to.
		if (!analysis && studiedRef.current === media.id && remaining > seconds + 8) return;

		// The next song never waits for the end of the file: where this one's sound ends, the silence after it is not played.
		let moment = analysis ? analysis.lastAudible - 0.05 : Number.POSITIVE_INFINITY;
		const armed = armedRef.current;
		const waiting = armed?.id === next.id ? (deckRefs.current[armed.deck] as HTMLMediaElement | null) : null;
		// Only a song that can play is mixed in: one still loading is left until this one's sound ends.
		if (waiting && !waiting.error && waiting.readyState >= 3) {
			const mix = planMix(analysis, analysisOf(next.id), seconds, element.duration);
			if (mix.startAt - (mix.kind === 'beat' ? 0.04 : 0) < moment) moment = mix.startAt - (mix.kind === 'beat' ? 0.04 : 0);
		}
		if (!Number.isFinite(moment)) return;

		const trigger = () => {
			stopWatching();
			triggeredRef.current = media.id;
			commandRef.current('next');
		};
		if (element.currentTime >= moment) return trigger();
		if (element.currentTime < moment - 1.2) return stopWatching();

		// The last moment is watched closely: the position it is watched for is the one that would otherwise be missed.
		watchedRef.current = { id: media.id, moment };
		watchRef.current ??= setInterval(() => {
			const playing = playerRef.current as HTMLMediaElement | null;
			const watched = watchedRef.current;
			if (!watched || !playing || playing.paused || store.get(currentMediaAtom)?.id !== watched.id || !isDeckCurrent()) {
				stopWatching();
			} else if (playing.currentTime >= watched.moment) {
				trigger();
			}
		}, 8);
	}, [store, playerRef, nextAfter, arm, isDeckCurrent, stopWatching]);

	// Turned off by the listener: an overlap going on is finished, and nothing is kept ready for the next song.
	const automix = useAtomValue(automixOnAtom);
	useEffect(() => {
		if (automix) return;
		endMix(false);
		discardArmed();
		stopWatching();
	}, [automix, endMix, discardArmed, stopWatching]);

	// Paused: the overlap is over at once.
	useEffect(() => {
		if (!mediaControls?.isPlaying) endMix(false);
	}, [mediaControls?.isPlaying, endMix]);
	useEffect(
		() => () => {
			clearInterval(watchRef.current);
			armAbortRef.current?.abort();
			mixRef.current?.cancel?.();
		},
		[]
	);

	/**
	 * Brings in a song loading on the idle deck once it can play, the song going playing on until then. If that takes too
	 * long, or the song going is over first, it takes its place there and goes on loading: it is not asked for again.
	 */
	const bringInWhenReady = (deck: number, media: NonNullable<typeof currentMedia>, setup: number) => {
		// The song going is not stopped to load the next.
		patchControls({ isPlaying: true });
		setCurrentSeconds(0);
		const began = performance.now();
		const poll = setInterval(() => {
			// Another song was chosen meanwhile, and its own setup has taken over.
			if (setup !== setupCountRef.current) return clearInterval(poll);
			const loading = decksRef.current[deck]?.mediaId === media.id;
			const element = loading ? (deckRefs.current[deck] as HTMLMediaElement | null) : null;
			const going = playerRef.current as HTMLMediaElement | null;
			const failed = !!element?.error;
			const ready = !!element && element.readyState >= 3;
			const over = !going || going.paused || going.ended || !!going.error;
			if (!failed && !ready && !over && performance.now() - began < HANDOVER_WAIT) return;
			clearInterval(poll);
			// Paused by the listener while it was on its way: it comes in paused.
			const play = store.get(mediaControlsAtom)?.isPlaying ?? true;
			if (!startArmed({ id: media.id, deck }, media, play)) void setupRef.current(false);
		}, 50);
	};

	// When the song playing breaks off, never starts, or can't be played: it is loaded again where it was, and if that doesn't
	// help the next one is played, instead of the music stopping there.
	const troubleRef = useRef<{ id: string; reloads: number; at: number; play: boolean } | null>(null);
	const passedOverRef = useRef(0);
	const recoverRef = useRef<() => void>(() => {});
	recoverRef.current = () => {
		const media = store.get(currentMediaAtom);
		const element = playerRef.current as HTMLMediaElement | null;
		if (!media || !element || !isDeckCurrent()) return;

		const id = media.id;
		const before = troubleRef.current?.id === id ? troubleRef.current : null;
		const trouble = {
			id,
			reloads: before?.reloads ?? 0,
			at: element.currentTime || before?.at || 0,
			play: !!store.get(mediaControlsAtom)?.isPlaying
		};
		troubleRef.current = trouble;

		const reload = () => {
			if (troubleRef.current !== trouble || store.get(currentMediaAtom)?.id !== id || !isDeckCurrent()) return;
			const url = decksRef.current[activeRef.current]?.url ?? '';
			if (discordRef.current) void setupRef.current(false);
			// A copy that can't be played is not worth loading again: the song is streamed.
			else if (url.startsWith('blob:')) setActiveURL(playbackURL(id), id);
			else {
				const audio = playerRef.current as HTMLMediaElement;
				audio.load();
				if (trouble.play) void audio.play()?.catch(() => {});
			}
		};

		// A file from this device doesn't get better by being read again.
		if (!isLocalId(id)) {
			if (!navigator.onLine) {
				patchControls({ isLoading: true, isBuffering: false });
				window.addEventListener('online', reload, { once: true });
				return;
			}
			if (trouble.reloads < MAX_RELOADS) {
				trouble.reloads++;
				patchControls({ isLoading: true, isBuffering: false });
				setTimeout(reload, trouble.reloads === 1 ? 250 : 2000);
				return;
			}
		}

		patchControls({ isBuffering: false, isLoading: false, isPlaying: false });
		toast({
			status: 'error',
			variant: 'subtle',
			position: 'top',
			title: isLocalId(id)
				? "This file can't be played. Its format may not be supported by this browser."
				: 'Unable to load media. Please try again later.'
		});
		// Several in a row is not the songs' fault: it stops there rather than run through the queue.
		if (trouble.play && ++passedOverRef.current <= MAX_PASSED_OVER) commandRef.current('next');
	};

	// Pressing play on a song that had been given up on tries it again.
	useEffect(() => {
		if (!mediaControls?.isPlaying || !(playerRef.current as HTMLMediaElement | null)?.error) return;
		if (troubleRef.current && troubleRef.current.reloads < MAX_RELOADS) return;
		troubleRef.current = null;
		recoverRef.current();
	}, [mediaControls?.isPlaying]);

	// A download can also just stop, with no error to tell of it: the song should be playing, but stands still.
	useEffect(() => {
		let id: string | undefined;
		let at = -1;
		let still = 0;
		const timer = setInterval(() => {
			const media = store.get(currentMediaAtom);
			const element = playerRef.current as HTMLMediaElement | null;
			const due =
				!!media && !!element && isDeckCurrent() && !!store.get(mediaControlsAtom)?.isPlaying && shouldPlay() && !element.ended && !element.error;
			if (!due || media.id !== id || element.currentTime !== at) {
				id = media?.id;
				at = element?.currentTime ?? -1;
				still = 0;
				return;
			}
			still++;
			if (element.paused) {
				// It was asked to play and didn't (the request can be lost as songs change over).
				if (still % 3 === 0 && element.readyState >= 2) void element.play()?.catch(() => {});
			} else if (still >= STUCK_SECONDS) {
				still = 0;
				recoverRef.current();
			}
		}, 1000);
		return () => clearInterval(timer);
	}, [store, playerRef, isDeckCurrent, shouldPlay]);

	const setupRef = useRef<(onDemand?: boolean) => Promise<unknown>>(async () => {});
	const mediaPlayerSetup = useCallback(async (onDemand = true) => {
		console.log('mediaPlayerSetup called', { currentMedia });
		if (!currentMedia) {
			return null;
		}

		const currentSetup = ++setupCountRef.current;

		// The next song is ready on the other deck: it comes in, and nothing needs loading.
		const armed = armedRef.current;
		if (armed?.id === currentMedia.id && store.get(automixOnAtom) && !discordActivityStatus.isActivity && canFade()) {
			// A listener of a session is told the next song by the host, a little before or after its own copy of the playing
			// one gets to the moment of the mix (they are held together only to within a second). The mix is laid on the
			// listener's own audio, so it waits for that moment, as long as it is near, instead of coming in early.
			const heardNow = playerRef.current as HTMLMediaElement | null;
			if (!store.get(isHostAtom) && heardNow && !heardNow.paused && !heardNow.ended) {
				const outId = decksRef.current[activeRef.current]?.mediaId ?? '';
				const mix = planMix(analysisOf(outId), analysisOf(currentMedia.id), MIX_SECONDS, heardNow.duration);
				const wait = mix.kind === 'beat' ? mix.startAt - 0.04 - heardNow.currentTime : 0;
				if (wait > 0.02 && wait <= 3) {
					// The song going plays on while this waits.
					patchControls({ isPlaying: true });
					const began = performance.now();
					const poll = setInterval(() => {
						if (currentSetup !== setupCountRef.current) {
							clearInterval(poll);
							return;
						}
						const playing = playerRef.current as HTMLMediaElement | null;
						const due = !playing || playing.paused || playing.ended || playing.currentTime >= mix.startAt - 0.04;
						if (!due && performance.now() - began < 3500) return;
						clearInterval(poll);
						if (!startArmed(armed, currentMedia)) void setupRef.current(false);
					}, 8);
					return;
				}
			}
			const waiting = deckRefs.current[armed.deck] as HTMLMediaElement | null;
			const canPlay = !!waiting && waiting.readyState >= 3;
			if ((canPlay || !heardNow || heardNow.paused || heardNow.ended) && startArmed(armed, currentMedia)) return;
			// Nearly there: the song going plays on until it is, as for any other song that is picked (below).
			if (!canPlay && waiting && !waiting.error && heardNow && !heardNow.paused) {
				armedRef.current = null;
				bringInWhenReady(armed.deck, currentMedia, currentSetup);
				return;
			}
		}

		const heard = playerRef.current as HTMLMediaElement | null;
		// The song asked for is the one being heard (another was picked, and this one again before that had loaded).
		if (heard && isDeckCurrent() && !heard.error && !heard.ended) {
			discardArmed();
			freeDeck(1 - activeRef.current);
			setCurrentSeconds(heard.currentTime);
			patchControls({ isLoading: heard.readyState < 3, isBuffering: false, isPlaying: shouldPlay() });
			publishMetadata(currentMedia);
			sendActivity();
			return;
		}

		// A song picked while another plays (a skip, or any song that isn't the next): it loads on the other deck while this
		// one plays on, and comes in with a short fade once it can play, instead of a cut.
		if (
			onDemand &&
			store.get(automixOnAtom) &&
			canFade() &&
			!discordActivityStatus.isActivity &&
			heard &&
			decksRef.current[activeRef.current]?.mediaId &&
			!heard.paused &&
			!heard.ended &&
			heard.readyState >= 3 &&
			heard.currentTime > 0.5 &&
			shouldPlay()
		) {
			const id = currentMedia.id;
			learnShared(currentMedia);
			const url = playbackURL(id);
			if (url) {
				// First, for the deck to load on may still be playing out the song before in a mix.
				abandonMix();
				discardArmed();
				const idle = 1 - activeRef.current;
				setDecks((prev) => prev.map((deck, i) => (i === idle ? { url, mediaId: id } : deck)));
				bringInWhenReady(idle, currentMedia, currentSetup);
				return;
			}
		}

		abandonMix();
		discardArmed();
		freeDeck(1 - activeRef.current);

		if (songURL) {
			URL.revokeObjectURL(songURL);
			setActiveURL(undefined);
		}

		setCurrentSeconds(0);

		if (discordActivityStatus.isActivity && !isLocalId(currentMedia.id)) {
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
			setActiveURL(newURL, currentMedia.id);
		} else {
			learnShared(currentMedia);
			const url = playbackURL(currentMedia.id);
			if (!url) {
				// A local song whose file is no longer held (it left the queue while loading).
				setMediaControls((prev) => ({ ...(prev ?? defaultMediaControls), isLoading: false, isPlaying: false }));
				return;
			}
			setActiveURL(url, currentMedia.id);
		}

		// Still loading: the player says when the audio can actually start.
		setMediaControls((prev) => ({
			...(prev ?? defaultMediaControls),
			isPlaying: shouldPlay()
		}));

		publishMetadata(currentMedia);
	}, [currentMedia?.id, setCurrentMedia]);
	setupRef.current = mediaPlayerSetup;

	useEffect(() => {
		leavingRef.current = previousMediaRef.current;
		// A song brought back later (or seeked to its end again) is mixed out again.
		triggeredRef.current = null;
		studiedRef.current = null;
		troubleRef.current = null;
		ranOutRef.current = null;
		stopWatching();
		previousMediaRef.current = currentMedia;
		if (currentMedia) {
			setMediaControls((prev) => ({
				...(prev ?? defaultMediaControls),
				isLoading: true,
				isPlaying: false
			}));
			mediaPlayerSetup();
		}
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
		// YouTube has no suggestions for a file from this device: its queue ends where it ends.
		if (seed && isLocalId(seed.id)) {
			if (upNext.length > 0) setUpNext([]);
			return;
		}
		// In a shared session the host's suggestions are the ones that count; a guest receives them rather than fetching its own.
		if (hasSuggestion || !seed || !store.get(isHostAtom)) return;

		let cancelled = false;
		let again: ReturnType<typeof setTimeout> | undefined;
		// With none for this song that aren't in the queue already, the songs before it are asked about; and if there was no
		// answer, they all are again a little later. Without a next song the music would just stop.
		const seeds = [seed, ...Object.values(store.get(currentPlaylistAtom)).reverse()]
			.map((media) => media.id)
			.filter((id, i, all) => !isLocalId(id) && all.indexOf(id) === i)
			.slice(0, 4);
		const ask = async (attempt: number) => {
			let unanswered = false;
			for (const id of seeds) {
				const results = await api.content.getUpNext(id).catch(() => null);
				if (cancelled) return;
				if (!results) unanswered = true;
				const queue = store.get(currentPlaylistAtom);
				const fresh = (results || []).filter((media: { id: string }) => !queue[media.id]);
				if (fresh.length > 0) return setUpNext(fresh);
			}
			if (unanswered && attempt < 5) again = setTimeout(() => void ask(attempt + 1), attempt * 5000);
		};
		void ask(1);
		return () => {
			cancelled = true;
			clearTimeout(again);
		};
	}, [hasPlaylist, hasSuggestion, currentMedia?.id]);

	useEffect(() => {
		if (pendingPlayback && songURL) {
			setMediaControls((prev) => ({
				...(prev ?? defaultMediaControls),
				isPlaying: true
			}));
			setPendingPlayback(false);
		}
	}, [pendingPlayback, songURL, setMediaControls]);

	useEffect(() => {
		function handleHarmonySeek(e: any) {
			// A guest given control moves the host's player; theirs follows it.
			if (!store.get(isHostAtom)) {
				if (store.get(canControlAtom) && typeof e.detail?.seconds === 'number')
					sendControl({ type: 'seek', seconds: e.detail.seconds });
				return;
			}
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

	// A song heard for a few seconds is added to the account's history, as YouTube Music's own player does. Once for each song.
	const reportedRef = useRef<string | null>(null);
	const heard = useCallback(
		(seconds: number) => {
			const id = store.get(currentMediaAtom)?.id;
			if (!id || isLocalId(id) || seconds < 10 || reportedRef.current === id || !canActAsAccount()) return;
			reportedRef.current = id;
			void reportPlay(id);
		},
		[store]
	);

	// The latest seek asked for: an earlier one's second look is dropped if a newer one has been made.
	const lastSeek = useRef(0);
	const seekTo = useCallback(
		(to: number) => {
			if (!store.get(isHostAtom)) {
				if (store.get(canControlAtom)) sendControl({ type: 'seek', seconds: to });
				return;
			}
			const mine = ++lastSeek.current;
			const apply = () => {
				if (!playerRef.current) return;
				if (typeof playerRef.current.seekTo === 'function') {
					playerRef.current.seekTo(to, 'seconds');
				} else if ('currentTime' in playerRef.current) {
					playerRef.current.currentTime = to;
				}
			};
			apply();
			// A seek made while the audio is still busy (loading, or just switched) can be dropped, and the song carries on from
			// where it was. A moment later, if it isn't near where it was asked to go, it is asked once more.
			setTimeout(() => {
				const audio = playerRef.current as HTMLMediaElement | null;
				if (mine !== lastSeek.current || !audio || mixingRef.current || !(audio.duration > 0)) return;
				const wanted = Math.min(to, audio.duration);
				const drift = audio.currentTime - wanted;
				// Playing on from the place it was sent to puts it a little past it; being far from it either way is a dropped seek.
				if (drift < -1.5 || drift > (audio.paused ? 1.5 : 4)) apply();
			}, 350);
		},
		[playerRef, store]
	);

	// A listener follows the host, so the keyboard's media keys and the system's media controls must not play, pause or
	// seek their copy. Left alone, the browser does that itself; a handler that does nothing stops it. A guest given
	// control has play and pause sent to the host instead.
	const canControl = useAtomValue(canControlAtom);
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
		if (canControl) {
			set('play', () => sendControl({ type: 'play' }));
			set('pause', () => sendControl({ type: 'pause' }));
			set('seekto', (details) => {
				if (typeof details.seekTime === 'number') sendControl({ type: 'seek', seconds: details.seekTime });
			});
		}
		return () => {
			for (const action of actions) set(action, null);
		};
	}, [isHost, canControl]);

	// With the screen off a phone may hold back React's renders, so the audio element is told what to do by its own
	// events: a new song starts by itself once it can, and the system's media controls always know the state.
	const warmedRef = useRef<string | null>(null);
	/** Lets the server work out a song's stream ahead of time, so it starts at once when its turn comes. */
	const warmStream = useCallback((id: string) => {
		if (isLocalId(id) || warmedRef.current === id) return;
		warmedRef.current = id;
		const probe = new Audio();
		probe.preload = 'metadata';
		// Asked for the way the player asks: a copy the browser kept from a request without CORS can't be played by it.
		if (canReadAudio()) probe.crossOrigin = 'anonymous';
		probe.src = api.getStreamURL(id);
		// Let go of as soon as the song has answered, for the player's own requests for it not to wait behind this one.
		const letGo = () => {
			clearTimeout(timer);
			probe.removeAttribute('src');
			probe.load();
		};
		const timer = setTimeout(letGo, 8000);
		probe.addEventListener('loadedmetadata', letGo, { once: true });
	}, []);

	// The next song is looked up while this one plays. With the Lyrics tab open, its lyrics are too, shortly before it takes over.
	const prepareNext = useCallback(
		(seconds: number) => {
			const media = store.get(currentMediaAtom);
			const audio = playerRef.current as HTMLMediaElement | null;
			const controls = store.get(mediaControlsAtom);
			if (!media || !audio || !(audio.duration > 0) || controls?.isLooping) return;
			const next = nextAfter(media.id);
			if (!next) return;
			// The slow part of a first play is the server finding the song: done early, a skip starts at once, and so does
			// the fetching of the next song when its time comes.
			if (seconds > 15 && armedRef.current?.id !== next.id && armingRef.current !== next.id) warmStream(next.id);
			if (controls?.isSidePanelClosed || store.get(sidebarTabAtom) !== LYRICS_TAB) return;

			// With automix the next song comes in before this one ends, where the overlap starts.
			const mixes = store.get(automixOnAtom) && canFade() && !discordRef.current;
			const takesOver = mixes
				? Math.min(audio.duration, planMix(analysisOf(media.id), analysisOf(next.id), MIX_SECONDS, audio.duration).startAt)
				: audio.duration;
			if (takesOver - seconds > PREFETCH_SECONDS) return;

			prefetchLyrics(next.id, lyricsQuery(next.id, next.name, next.artist.name, next.album?.name, next.duration));
		},
		[store, playerRef, nextAfter, warmStream]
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

	// The suggestions can arrive after the last song has ended: the music then carries on with them.
	useEffect(() => {
		const ranOut = ranOutRef.current;
		if (!isHost || !ranOut || ranOut.id !== currentMedia?.id || Date.now() - ranOut.at > CARRY_ON_FOR) return;
		if (playNext()) ranOutRef.current = null;
	}, [upNext]);

	// Controls outside the page, such as the desktop app's tray menu. Kept in a ref so the listener, added once,
	// always acts on the current playlist.
	const commandRef = useRef<(command: unknown) => void>(() => {});
	commandRef.current = (command) => {
		// The host's player is the session's. A guest given control asks it; the others can't.
		if (!isHost) {
			if (!canControl) return;
			if (command === 'play-pause') sendControl({ type: mediaControls?.isPlaying ? 'pause' : 'play' });
			if (command === 'next' || command === 'previous') sendControl({ type: command });
			return;
		}
		if (!currentMedia) return;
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

	// Both decks are always there; what the one that is not playing does is ignored, so the player's state only ever
	// follows the song that is current.
	const renderDeck = (index: number) => {
		const mine = () => activeRef.current === index;
		const only =
			<A extends unknown[]>(handler: (...args: A) => void) =>
			(...args: A) => {
				if (mine()) handler(...args);
			};
		/** For what is said about the current song: not while another one is still being heard on this deck. */
		const ofCurrent =
			<A extends unknown[]>(handler: (...args: A) => void) =>
			(...args: A) => {
				if (mine() && isDeckCurrent()) handler(...args);
			};
		const isActive = active === index;

		return (
			<ReactPlayer
				key={index}
				wrapper='div'
				src={decks[index]?.url}
				ref={(element: any) => {
					deckRefs.current[index] = element;
				}}
				// Lets the sound wave read the audio; the streaming server allows it.
				crossOrigin={canReadAudio() ? 'anonymous' : undefined}
				preload='auto'
				width='0px'
				height='0px'
				style={{
					display: 'none',
					overflow: 'hidden'
				}}
				// The deck fading out goes on playing until its fade is done.
				playing={isActive ? (mediaControls?.isPlaying ?? false) : fadingDeck === index}
				// The player sets these on every render; during an overlap they are the engine's, so it is told their present values.
				volume={
					mixingRef.current && deckRefs.current[index] ? deckRefs.current[index].volume : levelOf(mediaControls?.volume ?? 1)
				}
				playbackRate={mixingRef.current && deckRefs.current[index] ? deckRefs.current[index].playbackRate : 1}
				muted={mediaControls?.isMuted ?? false}
				loop={isActive && (mediaControls?.isLooping ?? false)}
				onTimeUpdate={(eOrState: any) => {
					const seconds =
						typeof eOrState?.target?.currentTime === 'number'
							? eOrState.target.currentTime
							: typeof eOrState?.playedSeconds === 'number'
								? eOrState.playedSeconds
								: undefined;
					if (typeof seconds === 'number') {
						if (mine()) {
							if (isDeckCurrent()) {
								setCurrentSeconds(seconds);
								heard(seconds);
								// Playing well again, past where it had broken off.
								if (seconds > 3) passedOverRef.current = 0;
								if (troubleRef.current && seconds > troubleRef.current.at + 10) troubleRef.current = null;
							}
						}
						// The bar shows the song going while it is mixed away: its time goes to the slider.
						else if (shownMixRef.current?.deck === index) setMixFromSeconds(seconds);
					}
					if (mine() && isDeckCurrent()) {
						automixTick();
						if (typeof seconds === 'number') prepareNext(seconds);
					}
				}}
				onProgress={ofCurrent((p: any) => {
					if (typeof p?.playedSeconds === 'number') setCurrentSeconds(p.playedSeconds);
				})}
				// Functional updates: these fire from the media element at any time, and spreading the value from the
				// last render could bring back a flag (like isLoading) that has since been cleared.
				onPlay={only(() => patchControls({ isPlaying: true }))}
				onPause={only(() => {
					// The end of a song is told as a pause too, but the listener hasn't paused anything.
					if ((playerRef.current as HTMLMediaElement | null)?.ended) return;
					patchControls({ isPlaying: false, isBuffering: false });
					sendActivity();
				})}
				// Not for a song that was already being left: the next one is on its way, and would be passed over.
				onEnded={ofCurrent(() => {
					if (playNext()) return;
					if (currentMedia) ranOutRef.current = { id: currentMedia.id, at: Date.now() };
					patchControls({ isPlaying: false, isBuffering: false });
					sendActivity();
				})}
				onSeeked={ofCurrent(() => {
					const element = playerRef.current;
					const position =
						typeof element.currentTime === 'number'
							? element.currentTime
							: typeof element.getCurrentTime === 'function'
								? element.getCurrentTime()
								: 0;
					if (isHost) socket?.emit('seekTo', position);
					sendActivity();
				})}
				onWaiting={ofCurrent(() => patchControls({ isBuffering: true }))}
				onPlaying={ofCurrent(() => {
					listenTo(playerRef.current);
					player.element = playerRef.current;
					// Also here, for a length that arrived before the song it belongs to was current.
					applyRealDuration();
					patchControls({
						isBuffering: false,
						isLoading: false,
						isPlaying: true
					});
					sendActivity();
				})}
				// The first moment a newly loaded song can be moved. A paused room sends nothing more, so without this a
				// guest joining it would sit at the start.
				onDurationChange={only(() => {
					applyRealDuration();
					sendActivity();
				})}
				onLoadedMetadata={ofCurrent(() => {
					player.element = playerRef.current;
					lastCorrection.current = 0;
					// Loaded again after breaking off: from where it was.
					const trouble = troubleRef.current;
					if (isHost && trouble && trouble.id === currentMedia?.id && trouble.at > 1) playerRef.current.currentTime = trouble.at;
					followHost();
				})}
				// Enough has arrived to play. A paused guest gets no "playing" event, so this ends the loading for them.
				onCanPlay={ofCurrent(() => patchControls({ isBuffering: false, isLoading: false }))}
				// Despite its name, this comes as soon as the audio starts being asked for.
				onReady={ofCurrent(() => {
					const trouble = troubleRef.current;
					const held = !!trouble && trouble.id === currentMedia?.id && !trouble.play;
					patchControls({ isPlaying: shouldPlay() && !held });
					// A newly loaded song starts at zero; move it to where the host is.
					lastCorrection.current = 0;
					followHost();
					if (!isHost && !hasRequestedSyncRef.current) {
						socket?.emit('requestSyncMedia');
						hasRequestedSyncRef.current = true;
					}
				})}
				onError={() => {
					if (mine()) {
						if (isDeckCurrent()) recoverRef.current();
						return;
					}
					// The next song, made ready, turned out not to load: it is tried again shortly.
					const armed = armedRef.current;
					if (armed?.deck !== index) return;
					armFailedRef.current = { id: armed.id, at: Date.now(), streamed: true };
					discardArmed();
				}}
			/>
		);
	};

	return (
		<Flex direction='column' w='100%' h='100%' gap='0px' maxH='100%'>
			{renderDeck(0)}
			{renderDeck(1)}
			<MediaSlider seekTo={seekTo} />
		</Flex>
	);
});
