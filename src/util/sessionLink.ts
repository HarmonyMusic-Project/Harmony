// Inside Discord the page's own address is Discord's, which means nothing to anyone outside it.
const PUBLIC_URL = 'https://harmony.tnfangel.com';

/** A link that opens a session in any browser. */
export const sessionUrl = (code: string, inDiscord: boolean) => `${inDiscord ? PUBLIC_URL : window.location.origin}/#${code}`;

/**
 * Copies text, including where the Clipboard API is refused (as it can be inside a Discord activity). Says whether
 * it worked.
 */
export async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		const area = document.createElement('textarea');
		area.value = text;
		area.style.cssText = 'position:fixed;opacity:0;user-select:text';
		document.body.append(area);
		area.select();
		const copied = document.execCommand('copy');
		area.remove();
		return copied;
	}
}

/** The session code in what someone pasted: a whole link (…/#code) or just the code. */
export function parseSessionCode(text: string): string | null {
	const value = text.trim();
	const code = value.includes('#') ? value.slice(value.lastIndexOf('#') + 1) : value;
	return /^[\w-]{4,128}$/.test(code) ? code : null;
}
