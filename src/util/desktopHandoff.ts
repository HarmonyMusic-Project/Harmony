/**
 * Someone opened a session link (https://harmony.tnfangel.com/#code) in a browser. If the desktop app is installed it can
 * open the session itself: the browser asks once whether to allow that, and does nothing when the app isn't there (a page
 * can't tell whether it is). The session also opens here as usual, so with no app nothing is lost.
 *
 * Tried once per tab and session code, and only on Windows and Linux, where the app exists: never inside the app, in a
 * Discord activity, on a phone, or on a Mac (Safari shows an error for an address it has no app for).
 */
export function offerDesktopApp(code: string) {
	if (typeof window === 'undefined' || !/^[\w-]{3,64}$/.test(code)) return;
	if ((window as { api?: unknown }).api) return;
	const agent = navigator.userAgent;
	if (/Android|iPhone|iPad|iPod|Mobi/i.test(agent) || !/Windows|Linux|X11/i.test(agent)) return;

	const key = `harmony-desktop-offer:${code}`;
	try {
		if (sessionStorage.getItem(key)) return;
		sessionStorage.setItem(key, '1');
	} catch {
		// Storage is off: this may ask again on a reload, which is fine.
	}

	// A hidden frame rather than a navigation, so a browser with no handler for the address leaves this page alone.
	const frame = document.createElement('iframe');
	frame.style.display = 'none';
	frame.src = `harmony://join/${encodeURIComponent(code)}`;
	document.body.appendChild(frame);
	window.setTimeout(() => frame.remove(), 3000);
}
