// A person listening outside Discord and signed in to nothing still needs a name in a session, or everyone shows as
// "Anonymous" and can't be told apart. This one is made once and kept, so they are the same person on every visit.

const KEY = 'harmony-guest-code';

export function guestName(): string {
	let code = '';
	try {
		code = localStorage.getItem(KEY) ?? '';
		if (!code) {
			code = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
			localStorage.setItem(KEY, code);
		}
	} catch {
		// Storage can be off (private windows): a name that lasts this visit will do.
		code = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
	}
	return `Guest ${code}`;
}
