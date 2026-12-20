import { useAtom } from 'jotai';
import { useCallback, useEffect, useState } from 'react';
import { miniPlayerAtom } from '../atoms/MiniPlayerAtom';
import { isDiscord } from '../util/discord';

type PictureInPicture = { requestWindow: (options?: { width?: number; height?: number }) => Promise<Window> };
/** What the desktop app offers: its own small window on top of the others. */
export type NativeMiniPlayer = {
	open: () => Promise<void>;
	close: () => void;
	isOpen: () => Promise<boolean>;
	update: (state: MiniState) => void;
};

/** What the miniplayer shows. */
export type MiniState = {
	id: string;
	name: string;
	artist: string;
	cover: string | null;
	duration: number;
	seconds: number;
	playing: boolean;
	busy: boolean;
	isHost: boolean;
	hasPrevious: boolean;
	hasNext: boolean;
	volume: number;
	muted: boolean;
};

const pipApi = () => (window as unknown as { documentPictureInPicture?: PictureInPicture }).documentPictureInPicture;
export const nativeMini = () => (window as unknown as { api?: { miniPlayer?: NativeMiniPlayer } }).api?.miniPlayer;

/**
 * Opens and closes the miniplayer: a small window that stays on top of everything else. The desktop app has its own;
 * in a browser it is the Picture in Picture for pages (Chrome and Edge), so `supported` says whether to offer it.
 * Never offered inside Discord, which doesn't let an activity open windows.
 */
export function useMiniPlayer() {
	const [win, setWin] = useAtom(miniPlayerAtom);
	// Decided on the device, after the first draw, so the page is the same on the server and in the browser.
	const [supported, setSupported] = useState(false);
	useEffect(() => setSupported(!isDiscord() && (!!nativeMini() || !!pipApi())), []);

	const toggle = useCallback(async () => {
		const native = nativeMini();
		if (win) {
			if (win === 'native') native?.close();
			else win.close();
			setWin(null);
			return;
		}
		if (native) {
			try {
				await native.open();
				setWin('native');
			} catch {
				// The app said no: nothing opens.
			}
			return;
		}
		const api = pipApi();
		if (!api) return;
		try {
			// Asked for from the click, as the browser only opens it for something the person did.
			const opened = await api.requestWindow({ width: 360, height: 460 });
			opened.addEventListener('pagehide', () => setWin((current) => (current === opened ? null : current)));
			setWin(opened);
		} catch {
			// Refused (no click behind it, or the browser said no): nothing opens.
		}
	}, [win, setWin]);

	return { supported, isOpen: !!win, toggle };
}
