import {
	Box,
	Button,
	Modal,
	ModalBody,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Text
} from '@chakra-ui/react';
import type { DiscordSDK } from '@discord/embedded-app-sdk';
import { useAtom, useStore, useAtomValue, useSetAtom } from 'jotai';
import { atom } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { MdArrowForward } from 'react-icons/md';
import { automixAtom, automixSessionAtom } from '../../atoms/AutomixAtom';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { upNextAtom } from '../../atoms/UpNextAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { hostIDAtom } from '../../atoms/HostIDAtom';
import { loadingAtom } from '../../atoms/LoadingAtom';
import { defaultMediaControls, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { accountAtom } from '../../atoms/AccountAtom';
import { defaultRoleAtom, participantsAtom, type Role } from '../../atoms/ParticipantsAtom';
import { sessionAtom } from '../../atoms/SessionAtom';
import { userIDAtom } from '../../atoms/UserIDAtom';
import type { Media } from '../../types/content/Media';
import { guestName } from '../../util/guestName';
import { api, setIsDiscordActivity } from '../../util/api';
import { discordLibrary, isDiscord } from '../../util/discord';
import { setRoomPlayback } from '../../util/roomSync';
import { WireClient } from '../../util/wire';
import { offerDesktopApp } from '../../util/desktopHandoff';
import OpenInApp from './OpenInApp';
import LogoIcon from '../icons/LogoIcon';

const clientId = process.env['NEXT_PUBLIC_DISCORD_CLIENT_ID'] ?? '';

let discordSDK: DiscordSDK | null = null;
let socket: WireClient | null = null;

/** Sets up Discord's SDK, once. Only called inside Discord. */
async function setupDiscord() {
	const library = await discordLibrary;
	if (!library) return null;
	if (!discordSDK) {
		discordSDK = new library.DiscordSDK(clientId);
		window.discordSDK = discordSDK;
	}
	return library;
}

export const isHostAtom = atom<boolean>(false);

/** What this player may do in its session: on its own, or as the host, everything. */
export const myRoleAtom = atom<Role | 'host'>((get) => {
	if (get(isHostAtom)) return 'host';
	const me = get(participantsAtom).find((p) => p.id === get(userIDAtom));
	return me?.role ?? get(defaultRoleAtom);
});

/** Whether this player can play, pause, seek, skip and reorder: the host's own player, or a guest given control. */
export const canControlAtom = atom((get) => {
	const role = get(myRoleAtom);
	return role === 'host' || role === 'control';
});

/** Whether this player can add songs to the queue. */
export const canQueueAtom = atom((get) => get(myRoleAtom) !== 'listen');

/**
 * What a guest given a role can ask the host's player to do. The host's player is the one the session hears, so the
 * request goes to it, and the result comes back to everyone as the host's next sync.
 */
export type ControlCommand =
	| { type: 'play' }
	| { type: 'pause' }
	| { type: 'seek'; seconds: number }
	| { type: 'next' }
	| { type: 'previous' }
	| { type: 'playNow'; media: Media }
	| { type: 'playList'; list: Media[]; start?: number; shuffle?: boolean }
	| { type: 'playNext'; media: Media }
	| { type: 'setOrder'; ids: string[] }
	| { type: 'remove'; id: string }
	| { type: 'loop'; value: boolean }
	| { type: 'automix'; value: boolean };

/** Asks the host's player to do something. The server drops it if this guest's role doesn't allow it. */
export function sendControl(command: ControlCommand) {
	socket?.emit('control', command);
}

/** This tab's own key, so the role the host gave it is kept when its connection drops and comes back. */
function clientKey(): string {
	try {
		let key = sessionStorage.getItem('harmony-client-key');
		if (!key) {
			key = crypto.randomUUID();
			sessionStorage.setItem('harmony-client-key', key);
		}
		return key;
	} catch {
		return fallbackKey;
	}
}
const fallbackKey = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);

// Derived from the controls, so a component reading one only re-renders when that value changes (not on
// every volume-slider tick or buffering flag).
const isPlayingAtom = atom((get) => get(mediaControlsAtom)?.isPlaying);
const isLoopingAtom = atom((get) => get(mediaControlsAtom)?.isLooping);

const hasRequestedSyncRef = { current: false };

/** Starting, joining and leaving a listening session. Filled in by AppFlow, which owns the connection. */
export const session = {
	start: (): string => '',
	join: (_code: string): void => {},
	leave: (): void => {}
};

function generateRoomId() {
	return Math.random().toString(36).substring(2, 10);
}

export default function AppFlow({ children }: Readonly<{ children: any }>) {
	const setDiscordActivityStatus = useSetAtom(discordActivityStatusAtom);
	const setIsLoading = useSetAtom(loadingAtom);
	const setParticipants = useSetAtom(participantsAtom);
	const setCurrentMedia = useSetAtom(currentMediaAtom);
	const [currentMedia] = useAtom(currentMediaAtom);
	const isPlaying = useAtomValue(isPlayingAtom);
	const isLooping = useAtomValue(isLoopingAtom);
	const automix = useAtomValue(automixAtom);
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	// The playback time ticks several times a second and the root never renders it, so it is tracked in a ref
	// (kept current through the store) instead of a subscription that would re-render the whole app.
	const store = useStore();
	const [isHost] = useAtom(isHostAtom);
	const isHostRef = useRef(isHost);
	const setIsHost = useSetAtom(isHostAtom);
	const setMediaControls = useSetAtom(mediaControlsAtom);
	const setCurrentSeconds = useSetAtom(currentSecondsAtom);
	const setCurrentPlaylist = useSetAtom(currentPlaylistAtom);
	const [isModalOpen, setIsModalOpen] = useState(false);
	const [, setAutoplayRequested] = useState(false);
	const [userID, setUserID] = useAtom(userIDAtom);
	const userIDRef = useRef(userID);
	const hasJoinedRef = useRef(false);
	const setHostID = useSetAtom(hostIDAtom);
	const setSession = useSetAtom(sessionAtom);
	// The session code, readable from event handlers.
	const roomRef = useRef<string | null>(null);
	// How the current session was entered: made here, joined from the menu, or opened by its link.
	const entryRef = useRef<'start' | 'join' | 'link'>('link');
	const discordAuthRef = useRef<any>(undefined);
	useEffect(() => {
		userIDRef.current = userID;
	}, [userID]);
	useEffect(() => {
		isHostRef.current = isHost;
	}, [isHost]);

	/** Tells the room where this (host) player is. */
	function emitState(requesterId?: string) {
		const controls = store.get(mediaControlsAtom);
		socket?.emit('syncMedia', {
			currentMedia: store.get(currentMediaAtom),
			currentMediaControls: {
				isPlaying: !!controls?.isPlaying,
				isLooping: !!controls?.isLooping,
				isAutomix: store.get(automixAtom)
			},
			currentSeconds: store.get(currentSecondsAtom),
			requesterId
		});
	}

	function handleAutoplayRequest() {
		// The click is what lets the browser start audio, so catch up with the host right away.
		setTimeout(() => window.dispatchEvent(new CustomEvent('harmony-sync')), 0);
		setAutoplayRequested(true);
		setIsModalOpen(false);
		setIsLoading(false);
	}

	const handleSyncMedia = (data: {
		currentMedia: any;
		currentMediaControls?: {
			isPlaying: boolean;
			isLooping: boolean;
			isAutomix?: boolean;
		};
		currentSeconds: number;
		requesterId?: string;
	}) => {
		// The host decides whether songs are mixed, for everyone in the session.
		if (typeof data.currentMediaControls?.isAutomix === 'boolean') {
			store.set(automixSessionAtom, data.currentMediaControls.isAutomix);
		}
		// Recorded first, so the player already knows the host's state when the new song reaches it.
		setRoomPlayback({
			mediaId: data.currentMedia?.id ?? null,
			seconds: data.currentSeconds ?? 0,
			isPlaying: !!data.currentMediaControls?.isPlaying
		});
		setCurrentMedia(data.currentMedia);
		setMediaControls((prev: any) => ({
			...(prev ?? defaultMediaControls),
			isPlaying: !!data.currentMediaControls?.isPlaying,
			isLooping: !!data.currentMediaControls?.isLooping
		}));
		window.dispatchEvent(new CustomEvent('harmony-sync'));
	};

	const handleSeekTo = (data: number) => {
		setCurrentSeconds(data);
		setRoomPlayback({
			mediaId: store.get(currentMediaAtom)?.id ?? null,
			seconds: data,
			isPlaying: !!store.get(mediaControlsAtom)?.isPlaying
		});

		window.dispatchEvent(new CustomEvent('harmony-sync'));
	};

	const handleSyncPlaylist = (data: {
		currentPlaylist: any;
		upNext?: any[];
	}) => {
		setCurrentPlaylist(data.currentPlaylist);
		// The suggestions for when the queue runs out are the host's: it is the host's player that plays them, so a guest shows
		// (and prepares) those, not a list of its own that could differ.
		if (Array.isArray(data.upNext)) store.set(upNextAtom, data.upNext);
	};

	const handleReady = (data: any) => {
		console.log('handleReady', data);
		const rejoining = hasJoinedRef.current;
		hasJoinedRef.current = true;
		setUserID(data.id);
		// Also straight away: newHost can arrive before the next render.
		userIDRef.current = data.id;
		const isHost = data.id === data.hostId;
		setIsHost(isHost);
		setHostID(data.hostId);
		if (data.defaultRole) store.set(defaultRoleAtom, data.defaultRole);

		// A host coming back after a dropped connection keeps playing, and hands the room what it has rather than
		// taking whatever the room holds (nothing, if it was forgotten meanwhile).
		const local = store.get(currentMediaAtom);
		const entry = entryRef.current;
		if (isHost && ((entry === 'start' && !rejoining) || (local && (rejoining || !data.currentMedia)))) {
			setParticipants(data.participants);
			setIsModalOpen(false);
			setIsLoading(false);
			emitState();
			socket?.emit('syncPlaylist', {
				currentPlaylist: store.get(currentPlaylistAtom),
				upNext: store.get(upNextAtom)
			});
			return;
		}

		if (typeof data.currentMediaControls?.isAutomix === 'boolean') {
			store.set(automixSessionAtom, data.currentMediaControls.isAutomix);
		}
		setRoomPlayback({
			mediaId: data.currentMedia?.id ?? null,
			seconds: data.currentSeconds ?? 0,
			isPlaying: !!data.currentMediaControls?.isPlaying
		});
		setCurrentMedia(data.currentMedia);
		setMediaControls((prev: any) => {
			const nextPlaying = data.currentMediaControls?.isPlaying;
			return {
				...(prev ?? defaultMediaControls),
				isPlaying: nextPlaying,
				isLooping: data.currentMediaControls?.isLooping
			};
		});
		setCurrentPlaylist(data.currentPlaylist);
		setParticipants(data.participants);
		// Someone rejoining, or joining from the menu, has already clicked, which is all the browser needs.
		if (!isHost && !rejoining && entry === 'link') {
			setIsLoading(true);
			setIsModalOpen(true);
		} else {
			setIsModalOpen(false);
			setIsLoading(false);
		}
		window.dispatchEvent(new CustomEvent('harmony-sync'));
	};

	const handleNewHost = (data: any) => {
		setHostID(data.hostId);
		console.log('handleNewHost', userIDRef.current, data);
		const isHost = userIDRef.current === data.hostId;
		setIsHost(isHost);
		if (isHost) {
			setIsModalOpen(false);
			setIsLoading(false);
		}
	};

	const handleSyncParticipants = (data: any) => {
		setParticipants(data);
	};

	/** Keeps the code in the address bar, so reloading stays in the session and the address can be shared. */
	function setHash(code: string | null) {
		const { pathname, search } = window.location;
		window.history.replaceState(window.history.state, '', `${pathname}${search}${code ? `#${code}` : ''}`);
	}

	function disconnect() {
		socket?.disconnect();
		socket = null;
		hasJoinedRef.current = false;
		hasRequestedSyncRef.current = false;
		setParticipants([]);
		setHostID(undefined);
		store.set(defaultRoleAtom, 'queue');
		setIsModalOpen(false);
	}

	/** On your own: you control your own player, and nothing is sent anywhere. */
	function goSolo() {
		disconnect();
		roomRef.current = null;
		setSession(null);
		isHostRef.current = true;
		setIsHost(true);
		setIsLoading(false);
		setHash(null);
	}

	/** Who this is: their Discord name, else the account signed in to YouTube Music, else a guest name. */
	function profile() {
		const auth = discordAuthRef.current;
		const account = store.get(accountAtom);
		const signedIn = account.status === 'in' ? account.info : null;
		return {
			name: auth?.user?.username ?? signedIn?.name ?? guestName(),
			avatarURL: auth?.user?.avatar
				? `https://cdn.discordapp.com/avatars/${auth.user.id}/${auth.user.avatar}.png`
				: signedIn?.photo
		};
	}

	function connect(roomId: string, entry: 'start' | 'join' | 'link') {
		disconnect();
		roomRef.current = roomId;
		entryRef.current = entry;
		setSession(roomId);
		setHash(roomId);

		// A session made here has nobody else in it: its maker is the host. Anyone joining waits to hear who is.
		const startsAsHost = entry === 'start';
		isHostRef.current = startsAsHost;
		setIsHost(startsAsHost);

		const url = discordSDK
			? `wss://${window.location.host}/.proxy/events/`
			: process.env.NODE_ENV === 'production'
				? 'wss://harmony-events.tnfangel.com/events'
				: 'ws://localhost:4001/events';
		// Asked on each connection, so a reconnection says what this client was before the connection dropped.
		socket = new WireClient(url, () => ({
			roomId,
			...profile(),
			reconnecting: hasJoinedRef.current,
			wasHost: isHostRef.current,
			clientKey: clientKey()
		}));

		socket.on('ready', handleReady);
		socket.on('newHost', handleNewHost);
		socket.on('syncParticipants', handleSyncParticipants);
		socket.on('syncMedia', handleSyncMedia);
		socket.on('requestSyncMedia', ({ requesterId }: { requesterId: string }) => {
			emitState(requesterId);
			// Someone joining is also told what comes up next. (The room hears it again, which changes nothing for the others.)
			if (isHostRef.current) {
				socket?.emit('syncPlaylist', {
					currentPlaylist: store.get(currentPlaylistAtom),
					upNext: store.get(upNextAtom)
				});
			}
		});
		socket.on('seekTo', handleSeekTo);
		socket.on('syncPlaylist', handleSyncPlaylist);
		socket.on('syncSettings', (data: { defaultRole?: Role }) => {
			if (data?.defaultRole) store.set(defaultRoleAtom, data.defaultRole);
		});
		// A guest asking this (host) player to do something. SessionControlHost does it.
		socket.on('control', (command: ControlCommand & { from?: string; fromName?: string }) => {
			if (isHostRef.current) window.dispatchEvent(new CustomEvent('harmony-control', { detail: command }));
		});
	}

	session.start = () => {
		const code = generateRoomId();
		connect(code, 'start');
		return code;
	};
	session.join = (code) => {
		if (code !== roomRef.current) connect(code, 'join');
	};
	session.leave = goSolo;

	async function appSetup() {
		if (isDiscord()) {
			setIsDiscordActivity(true);
			setDiscordActivityStatus((prev) => ({ ...prev, isActivity: true }));
		}

		const library = isDiscord() ? await setupDiscord().catch(() => null) : null;
		if (discordSDK && library) {
			await discordSDK.ready();

			const { code } = await discordSDK.commands.authorize({
				client_id: clientId,
				response_type: 'code',
				prompt: 'none',
				scope: ['identify', 'rpc.activities.write']
			});

			const response = await fetch('/.proxy/api/token', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					code
				})
			});

			const { access_token } = await response.json();

			discordAuthRef.current = await discordSDK.commands.authenticate({
				access_token
			});

			/*await discordSDK.commands
				.setConfig({
					use_interactive_pip: true
				})
				.catch(() => null);*/

			discordSDK.subscribe(library.Events.ACTIVITY_LAYOUT_MODE_UPDATE, ({ layout_mode }) => {
				setDiscordActivityStatus((prev) => ({ ...prev, isOverlay: layout_mode === 1 }));
			});
		}

		// In Discord everyone in the activity shares it. Elsewhere you are on your own, unless you opened a session link.
		const code = discordSDK?.instanceId ?? window.location.hash.replace('#', '');
		// Opened from a session link in a browser: the desktop app, if there is one, can take it from here.
		if (code && !discordSDK) offerDesktopApp(code);
		if (code) connect(code, 'link');
		else goSolo();
	}

	useEffect(() => {
		if (typeof window === 'undefined') return;
		void appSetup();
		return () => disconnect();
	}, []);

	useEffect(() => {
		if (isHostRef.current && socket) {
			socket.emit('syncMedia', {
				currentMedia,
				currentMediaControls: {
					isPlaying,
					isLooping,
					isAutomix: automix
				},
				currentSeconds: store.get(currentSecondsAtom)
			});
		}
	}, [currentMedia?.id, (currentMedia as { sharedUrl?: string } | null)?.sharedUrl, isPlaying, isLooping, isHost, automix]);

	const upNext = useAtomValue(upNextAtom);
	useEffect(() => {
		if (isHostRef.current && socket) {
			socket.emit('syncPlaylist', {
				currentPlaylist,
				upNext
			});
		}
	}, [currentPlaylist, upNext, isHost]);

	// Signing in or out while in a session, or the account only becoming known after joining by a link: the others are told.
	const account = useAtomValue(accountAtom);
	const accountName = account.status === 'in' ? account.info?.name : undefined;
	const accountPhoto = account.status === 'in' ? account.info?.photo : undefined;
	const wasAccountRef = useRef({ accountName, accountPhoto });
	useEffect(() => {
		const was = wasAccountRef.current;
		if (was.accountName === accountName && was.accountPhoto === accountPhoto) return;
		wasAccountRef.current = { accountName, accountPhoto };
		socket?.emit('updateProfile', profile());
	}, [accountName, accountPhoto]);

	// Players drift (buffering, a slow load), so the host keeps saying where it is while playing.
	useEffect(() => {
		if (!isHost || !isPlaying) return;
		const timer = setInterval(() => emitState(), 4000);
		return () => clearInterval(timer);
	}, [isHost, isPlaying]);

	// A session link typed or pasted into the address bar joins it. Going back and forward through pages doesn't
	// change which session you are in.
	useEffect(() => {
		function onHashChange() {
			const code = window.location.hash.replace('#', '');
			if (code === (roomRef.current ?? '')) return;
			if (code && window.history.state === null) session.join(code);
			else setHash(roomRef.current);
		}
		window.addEventListener('hashchange', onHashChange);
		return () => window.removeEventListener('hashchange', onHashChange);
	}, []);

	return (
		<>
			{!isHost && (
				<Modal isOpen={isModalOpen} onClose={() => handleAutoplayRequest()} isCentered closeOnEsc={false}>
					<ModalOverlay bg='#00000020' />
					<ModalContent bg='#00000050' color='#fff'>
						<ModalHeader fontWeight='bold' fontSize='2xl' display='flex' alignItems='center' gap='2'>
							<LogoIcon
								width='20px'
								height='auto'
								style={{ display: 'inline', verticalAlign: 'middle', marginRight: '5px' }}
							/>{' '}
							Listening together
						</ModalHeader>
						<ModalBody>
							<Text fontSize='lg'>
								You're joining a listening session. Continue to start hearing what it plays.
							</Text>
						</ModalBody>
						<ModalFooter>
							<Button
								w='100%'
								onClick={handleAutoplayRequest}
								color='#fff'
								rightIcon={<MdArrowForward />}
							>
								Continue
							</Button>
						</ModalFooter>
					</ModalContent>
				</Modal>
			)}
			<OpenInApp />
			{typeof children === 'function' ? children({ isModalOpen }) : children}
		</>
	);
}

export { socket, hasRequestedSyncRef };

declare global {
	interface Window {
		discordSDK?: DiscordSDK | null;
	}
}
