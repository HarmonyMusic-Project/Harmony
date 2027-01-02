'use client';

import { useToast } from '@chakra-ui/react';
import { useAtomValue, useStore } from 'jotai';
import { useEffect, useRef } from 'react';
import { automixAtom } from '../../atoms/AutomixAtom';
import { defaultMediaControls, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { participantsAtom } from '../../atoms/ParticipantsAtom';
import { sessionAtom } from '../../atoms/SessionAtom';
import { userIDAtom } from '../../atoms/UserIDAtom';
import { useQueueActions } from '../../hooks/useQueueActions';
import type { Media } from '../../types/content/Media';
import { type ControlCommand, isHostAtom, myRoleAtom } from './AppFlow';

const isMedia = (value: unknown): value is Media =>
	!!value && typeof value === 'object' && typeof (value as Media).id === 'string';

/** What the host is told a guest did, or null for what happens too often to mention (seeking, reordering). */
function described(command: ControlCommand, who: string): string | null {
	switch (command.type) {
		case 'play':
			return `${who} resumed the music`;
		case 'pause':
			return `${who} paused the music`;
		case 'next':
			return `${who} skipped to the next song`;
		case 'previous':
			return `${who} went back a song`;
		case 'playNow':
			return `${who} is playing ${command.media.name ?? 'a song'}`;
		case 'playList':
			return `${who} started a new list`;
		case 'playNext':
			return `${who} put ${command.media.name ?? 'a song'} up next`;
		case 'remove':
			return `${who} removed a song from the queue`;
		default:
			return null;
	}
}

const ROLE_NEWS = {
	host: "You're the host now",
	control: 'You can now play, pause, skip and reorder',
	queue: 'You can now add songs to the queue',
	listen: 'You can listen along. The host chooses the music'
} as const;

/**
 * The host's side of the session's permissions: does what guests given a role ask its player to do (their requests come
 * in from AppFlow), and tells each guest when what they may do changes.
 */
export default function SessionControlHost() {
	const store = useStore();
	const toast = useToast();
	const queue = useQueueActions();
	const queueRef = useRef(queue);
	queueRef.current = queue;

	useEffect(() => {
		const onControl = (event: Event) => {
			if (!store.get(isHostAtom)) return;
			const command = (event as CustomEvent<ControlCommand & { fromName?: string }>).detail;
			if (!command || typeof command !== 'object') return;
			const actions = queueRef.current;

			switch (command.type) {
				case 'play':
				case 'pause':
					store.set(mediaControlsAtom, (controls) => ({
						...(controls ?? defaultMediaControls),
						isPlaying: command.type === 'play'
					}));
					break;
				case 'seek':
					if (!Number.isFinite(command.seconds) || command.seconds < 0) return;
					window.dispatchEvent(new CustomEvent('harmony-seek', { detail: { seconds: command.seconds } }));
					break;
				case 'next':
				case 'previous':
					window.dispatchEvent(new CustomEvent('harmony-command', { detail: command.type }));
					break;
				case 'playNow':
					if (!isMedia(command.media)) return;
					actions.playNow(command.media);
					break;
				case 'playList': {
					if (!Array.isArray(command.list)) return;
					const list = command.list.filter(isMedia).slice(0, 1000);
					const start = Number.isInteger(command.start) ? Number(command.start) : 0;
					void actions.playMedia(list, { start, shuffle: !!command.shuffle });
					break;
				}
				case 'playNext':
					if (!isMedia(command.media)) return;
					actions.playNext(command.media);
					break;
				case 'setOrder':
					if (!Array.isArray(command.ids)) return;
					actions.setOrder(command.ids.filter((id) => typeof id === 'string'));
					break;
				case 'remove':
					if (typeof command.id !== 'string') return;
					actions.removeMedia(command.id);
					break;
				case 'loop':
					store.set(mediaControlsAtom, (controls) => ({
						...(controls ?? defaultMediaControls),
						isLooping: !!command.value
					}));
					break;
				case 'automix':
					store.set(automixAtom, !!command.value);
					break;
				default:
					return;
			}

			const message = described(command, command.fromName || 'Someone');
			if (message) {
				const options = {
					id: 'session-control',
					title: message,
					status: 'info',
					variant: 'subtle',
					position: 'top',
					duration: 2500
				} as const;
				if (toast.isActive('session-control')) toast.update('session-control', options);
				else toast(options);
			}
		};
		window.addEventListener('harmony-control', onControl);
		return () => window.removeEventListener('harmony-control', onControl);
	}, [store, toast]);

	// A guest hears it when the host changes what they may do. Not when first joining: that is said in the session menu.
	const session = useAtomValue(sessionAtom);
	const role = useAtomValue(myRoleAtom);
	const participants = useAtomValue(participantsAtom);
	const userID = useAtomValue(userIDAtom);
	const known = role === 'host' || participants.some((p) => p.id === userID);
	const previous = useRef<{ session: string | null; role: keyof typeof ROLE_NEWS } | null>(null);
	useEffect(() => {
		if (!session || !known) {
			previous.current = null;
			return;
		}
		const before = previous.current;
		previous.current = { session, role };
		if (!before || before.session !== session || before.role === role) return;
		const options = {
			id: 'session-role',
			title: ROLE_NEWS[role],
			status: 'info',
			variant: 'subtle',
			position: 'top',
			duration: 4000
		} as const;
		if (toast.isActive('session-role')) toast.update('session-role', options);
		else toast(options);
	}, [session, known, role, toast]);

	return null;
}
