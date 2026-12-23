/**
 * Someone opened a session link (https://harmony.tnfangel.com/#code) in a browser. If the desktop app is installed it can
 * open the session itself: the browser asks once whether to allow that, and does nothing when the app isn't there (a page
 * can't tell whether it is). The session also opens here as usual, so with no app nothing is lost.
 *
 * Tried once per tab and session code, and only on Windows and Linux, where the app exists: never inside the app, in a
 * Discord activity, on a phone, or on a Mac (Safari shows an error for an address it has no app for).
 */
export function offerDesktopApp(code: string) {
	if (!mayHaveDesktopApp() || !/^[\w-]{3,64}$/.test(code)) return;

	const key = `harmony-desktop-offer:${code}`;
	try {
		if (sessionStorage.getItem(key)) return;
		sessionStorage.setItem(key, '1');
	} catch {
		// Storage is off: this may ask again on a reload, which is fine.
	}

	openInDesktop(`harmony://join/${encodeURIComponent(code)}`);
}

/** In a browser on Windows or Linux, where the app exists. It can't be told whether it is installed. */
function mayHaveDesktopApp() {
	if (typeof window === 'undefined' || (window as { api?: unknown }).api) return false;
	const agent = navigator.userAgent;
	return !/Android|iPhone|iPad|iPod|Mobi/i.test(agent) && /Windows|Linux|X11/i.test(agent);
}

function openInDesktop(address: string) {
	// A hidden frame rather than a navigation, so a browser with no handler for the address leaves this page alone.
	const frame = document.createElement('iframe');
	frame.style.display = 'none';
	frame.src = address;
	document.body.appendChild(frame);
	window.setTimeout(() => frame.remove(), 3000);
}

const SHARED = ['song', 'artist', 'album', 'playlist'] as const;

export type SharedPage = { kind: (typeof SHARED)[number]; id: string };

/** The page this visit was a link to, when the desktop app could take it over. */
export function sharedPageForDesktop(): SharedPage | null {
	if (!mayHaveDesktopApp()) return null;
	const params = new URLSearchParams(window.location.search);
	// Inside a Discord activity there is nowhere else to go.
	if (params.has('frame_id')) return null;
	for (const kind of SHARED) {
		const id = params.get(kind);
		if (id && /^[\w-]{1,200}$/.test(id)) return { kind, id };
	}
	return null;
}

/** With no `//`, so that versions of the app from before pages find no session code in it and only come to the front. */
export const openPageInDesktop = ({ kind, id }: SharedPage) => openInDesktop(`harmony:open?${kind}=${id}`);
