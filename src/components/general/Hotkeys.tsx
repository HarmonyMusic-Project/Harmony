'use client';

import { useSetAtom, useStore } from 'jotai';
import { useEffect } from 'react';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { fullscreenPlayerAtom } from '../../atoms/LyricsStyleAtom';
import { defaultMediaControls, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { canControlAtom } from './AppFlow';

const SEEK = 5;
const VOLUME = 0.05;

/** Somewhere the keys already mean something else: typing, a slider, a button, a menu or a dialog. */
function busy(target: EventTarget | null, key: string): boolean {
	if (!(target instanceof HTMLElement)) return false;
	if (target.isContentEditable || target.closest('input:not([type=range]), textarea, select, [role=textbox], [role=combobox]')) return true;
	// A slider has the arrows, a button or link has the space bar and Enter.
	if (target.closest('input[type=range], [role=slider]')) return key !== ' ';
	if (key === ' ' && target.closest('button, a, [role=button], [role=tab], [role=menuitem], summary')) return true;
	return !!target.closest('[role=menu], [role=listbox], [role=dialog], [role=alertdialog]');
}

/**
 * Keys for the player while the app is the focused window: space plays and pauses, the arrows seek and change the
 * volume, M mutes, and Ctrl with the left and right arrows is previous and next. The playback ones are the host's.
 */
export default function Hotkeys() {
	// Read when a key is pressed: subscribing would draw this again on every tick of the song's time.
	const store = useStore();
	const setControls = useSetAtom(mediaControlsAtom);
 const setFullscreen = useSetAtom(fullscreenPlayerAtom);

	useEffect(() => {
		const command = (detail: string) => window.dispatchEvent(new CustomEvent('harmony-command', { detail }));
		const onKey = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.altKey || event.metaKey) return;
			const { key } = event;
			if (busy(event.target, key)) return;
			const media = store.get(currentMediaAtom);
			let handled = true;

			if (event.ctrlKey) {
				if (key === 'ArrowRight') command('next');
				else if (key === 'ArrowLeft') command('previous');
				else handled = false;
			} else if (event.shiftKey) {
				handled = false;
			} else if (key === ' ') {
				command('play-pause');
			} else if (key === 'ArrowLeft' || key === 'ArrowRight') {
				if (!media || !store.get(canControlAtom)) return;
				const seconds = store.get(currentSecondsAtom);
				const to = Math.max(0, Math.min(media.duration || Infinity, seconds + (key === 'ArrowRight' ? SEEK : -SEEK)));
				window.dispatchEvent(new CustomEvent('harmony-seek', { detail: { seconds: to } }));
			} else if (key === 'ArrowUp' || key === 'ArrowDown') {
				const step = key === 'ArrowUp' ? VOLUME : -VOLUME;
				setControls((controls) => {
					const now = controls ?? defaultMediaControls;
					const base = now.isMuted ? 0 : now.volume;
					return { ...now, isMuted: false, volume: Math.round(Math.max(0, Math.min(1, base + step)) * 100) / 100 };
				});
			} else if (key === 'f' || key === 'F') {
 if (!media) return;
 setFullscreen((on) => !on);
 } else if (key === 'm' || key === 'M') {
				setControls((controls) => ({ ...(controls ?? defaultMediaControls), isMuted: !controls?.isMuted }));
			} else {
				handled = false;
			}
			if (handled) event.preventDefault();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [store, setControls, setFullscreen]);

	return null;
}
