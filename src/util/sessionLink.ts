/** The session code in what someone pasted: a whole link (…/#code) or just the code. */
export function parseSessionCode(text: string): string | null {
	const value = text.trim();
	const code = value.includes('#') ? value.slice(value.lastIndexOf('#') + 1) : value;
	return /^[\w-]{4,64}$/.test(code) ? code : null;
}
