// Reads the cookies a person pastes to sign in with, whatever shape they are in: a browser extension's JSON export, a
// `Cookie:` header (or a cURL command / request dump holding one), or a Netscape cookies.txt. Pure: no DOM, no network,
// and nothing is ever logged, since the values are the account's keys.

export type CookieFormat = 'json' | 'header' | 'netscape';

export const FORMAT_LABELS: Record<CookieFormat, string> = {
	json: 'JSON export',
	header: 'Cookie header',
	netscape: 'Netscape cookies.txt'
};

/** A cookie as the desktop app takes it. `expires` is Unix seconds, 0 for a session cookie. */
export type SessionCookie = {
	name: string;
	value: string;
	domain: string;
	path: string;
	expires: number;
	secure: boolean;
	httpOnly: boolean;
	sameSite?: 'Strict' | 'Lax' | 'None';
};

export type Essential = {
	/** Cookie names that satisfy it: any one is enough. */
	names: string[];
	label: string;
	/** Without a required one the session can't work. The others only make it last longer or behave better. */
	required: boolean;
	present: boolean;
};

export type ParsedCookies =
	| {
			ok: true;
			format: CookieFormat;
			formatLabel: string;
			/** The cookies that matter to YouTube and Google, in the shape the desktop app takes. */
			cookies: SessionCookie[];
			/** How many cookies the paste held in all. */
			total: number;
			ignored: number;
			expired: number;
			essentials: Essential[];
			/** Whether every required essential is there. */
			valid: boolean;
			missing: string[];
			warnings: string[];
	  }
	| { ok: false; error: string };

const MAX_INPUT = 1_000_000;
const MAX_COOKIES = 200;

const ESSENTIALS: Omit<Essential, 'present'>[] = [
	{ names: ['SAPISID', '__Secure-3PAPISID'], label: 'SAPISID', required: true },
	{ names: ['SID', '__Secure-3PSID'], label: 'SID', required: true },
	{ names: ['HSID'], label: 'HSID', required: false },
	{ names: ['SSID'], label: 'SSID', required: false },
	{ names: ['APISID'], label: 'APISID', required: false },
	{ names: ['__Secure-1PSIDTS', '__Secure-3PSIDTS'], label: 'PSIDTS', required: false },
	{ names: ['LOGIN_INFO'], label: 'LOGIN_INFO', required: false }
];

/** Google-wide cookies that make a session; a google.com cookie of any other name is nothing YouTube needs. */
const GOOGLE_AUTH = new Set([
	'SID',
	'HSID',
	'SSID',
	'APISID',
	'SAPISID',
	'__Secure-1PSID',
	'__Secure-3PSID',
	'__Secure-1PAPISID',
	'__Secure-3PAPISID',
	'__Secure-1PSIDTS',
	'__Secure-3PSIDTS',
	'__Secure-1PSIDCC',
	'__Secure-3PSIDCC',
	'SIDCC'
]);

type JsonCookie = {
	name?: unknown;
	value?: unknown;
	domain?: unknown;
	host?: unknown;
	path?: unknown;
	session?: unknown;
	expirationDate?: unknown;
	expires?: unknown;
	expiry?: unknown;
	secure?: unknown;
	httpOnly?: unknown;
	sameSite?: unknown;
};

type Raw = Partial<SessionCookie> & { name: string; value: string };

const hostOf = (domain: string) => domain.trim().replace(/^\./, '').toLowerCase();
const isSite = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

const toSeconds = (value: unknown): number => {
	const n = typeof value === 'string' ? Number(value) : value;
	if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
	// Some exports use milliseconds.
	return Math.floor(n > 1e11 ? n / 1000 : n);
};

const sameSiteOf = (value: unknown): SessionCookie['sameSite'] => {
	switch (typeof value === 'string' ? value.toLowerCase() : '') {
		case 'strict':
			return 'Strict';
		case 'lax':
			return 'Lax';
		case 'none':
		case 'no_restriction':
			return 'None';
		default:
			return undefined;
	}
};

const validName = (name: string) => /^[^\s=;,"\\\u0000-\u001f\u007f]+$/.test(name);
const validValue = (value: string) => !/[\u0000-\u001f\u007f]/.test(value);

// ─── Formats ───────────────────────────────────────────────────────────────────────────────────

/** Cookie-Editor, EditThisCookie, Playwright and the like: an array of objects; or `{ cookies: [...] }`; or `{ name: value }`. */
function fromJson(text: string): Raw[] | string {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return 'That looks like JSON, but it is cut off or has a typo. Copy the whole export again.';
	}
	if (
		data &&
		typeof data === 'object' &&
		!Array.isArray(data) &&
		Array.isArray((data as { cookies?: unknown }).cookies)
	) {
		data = (data as { cookies: unknown[] }).cookies;
	}

	const out: Raw[] = [];
	if (Array.isArray(data)) {
		for (const item of data) {
			if (!item || typeof item !== 'object') continue;
			const c = item as JsonCookie;
			if (typeof c.name !== 'string' || (typeof c.value !== 'string' && typeof c.value !== 'number')) continue;
			out.push({
				name: c.name,
				value: String(c.value),
				domain: typeof c.domain === 'string' ? c.domain : typeof c.host === 'string' ? c.host : undefined,
				path: typeof c.path === 'string' && c.path ? c.path : '/',
				expires: c.session === true ? 0 : toSeconds(c.expirationDate ?? c.expires ?? c.expiry),
				secure: c.secure === true,
				httpOnly: c.httpOnly === true,
				sameSite: sameSiteOf(c.sameSite)
			});
		}
		return out.length > 0 ? out : 'That JSON has no cookies in it (each one needs a "name" and a "value").';
	}
	if (data && typeof data === 'object') {
		for (const [name, value] of Object.entries(data as Record<string, unknown>)) {
			if (typeof value === 'string' || typeof value === 'number') out.push({ name, value: String(value) });
		}
		return out.length > 0 ? out : 'That JSON has no cookies in it.';
	}
	return 'That JSON is not a list of cookies.';
}

/** `a=b; c=d`. A fragment without an `=` is not a cookie and is skipped. */
function fromPairs(text: string): Raw[] {
	const out: Raw[] = [];
	for (const part of text.split(';')) {
		const at = part.indexOf('=');
		if (at < 1) continue;
		const name = part.slice(0, at).trim();
		let value = part.slice(at + 1).trim();
		if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
		out.push({ name, value });
	}
	return out;
}

/** The cookie header inside a pasted request: a `cookie:` line, or a cURL command's `-H 'Cookie: …'` / `-b '…'`. */
function headerValue(text: string): string | null {
	// A cURL command wrapped over lines (`\` on bash, `^` on cmd) is one line.
	const flat = text.replace(/\\\n\s*/g, ' ').replace(/\^\n\s*/g, ' ');

	const header = /(?:^|[\s'"])(?:-H|--header)\s*(?:'\s*cookie:\s*([^']*)'|"\s*cookie:\s*((?:[^"\\]|\\.)*)")/i.exec(
		flat
	);
	if (header) return (header[1] ?? header[2] ?? '').replace(/\\"/g, '"');

	const jar = /(?:^|\s)(?:-b|--cookie)(?:\s+|=)(?:'([^']*)'|"((?:[^"\\]|\\.)*)")/i.exec(flat);
	if (jar && /=/.test(jar[1] ?? jar[2] ?? '')) return (jar[1] ?? jar[2] ?? '').replace(/\\"/g, '"');

	const line = /^[ \t]*cookie[ \t]*:[ \t]*(.*)$/im.exec(flat);
	return line ? (line[1] ?? '') : null;
}

const NETSCAPE_LINE = /^(#HttpOnly_)?([^\t]+)\t(TRUE|FALSE)\t([^\t]*)\t(TRUE|FALSE)\t(-?\d+)\t([^\t]+)(?:\t(.*))?$/i;

/** cookies.txt: tab-separated domain, subdomains flag, path, secure, expiry, name, value. */
function fromNetscape(lines: string[]): Raw[] {
	const out: Raw[] = [];
	for (const line of lines) {
		// Tabs lost to a copy and paste become runs of spaces: put them back where the fields are.
		const text = line.includes('\t') ? line : line.trim().replace(/\s+/g, '\t');
		const m = NETSCAPE_LINE.exec(text.replace(/^\s+/, ''));
		if (!m) continue;
		// A value with a tab in it is the rest of the line; with no value at all, the cookie is empty.
		out.push({
			name: m[7] as string,
			value: (m[8] ?? '').replace(/\s+$/, ''),
			domain: m[2] as string,
			path: (m[4] as string) || '/',
			secure: (m[5] as string).toUpperCase() === 'TRUE',
			httpOnly: !!m[1],
			expires: toSeconds(m[6])
		});
	}
	return out;
}

function netscapeLines(lines: string[]) {
	return lines
		.map((line) => line.replace(/\s+$/, ''))
		.filter((line) => line !== '' && (!line.startsWith('#') || line.startsWith('#HttpOnly_')));
}

// ─── Detecting ─────────────────────────────────────────────────────────────────────────────────

function detect(text: string): { format: CookieFormat; raw: Raw[] } | string {
	if (text.startsWith('[') || text.startsWith('{')) {
		const raw = fromJson(text);
		return typeof raw === 'string' ? raw : { format: 'json', raw };
	}

	const lines = text.split('\n');
	const body = netscapeLines(lines);
	const marked = /^#\s*(Netscape|HTTP) (HTTP )?Cookie File/im.test(text);
	const netscape = fromNetscape(body);
	if (netscape.length > 0 && (marked || netscape.length >= body.filter((l) => !l.startsWith('#')).length / 2)) {
		return { format: 'netscape', raw: netscape };
	}
	if (marked) return 'That looks like a cookies.txt file, but no line in it has the 7 fields a cookie has.';

	const header = headerValue(text);
	if (header !== null) {
		const raw = fromPairs(header);
		return raw.length > 0 ? { format: 'header', raw } : 'The Cookie header in that is empty.';
	}

	// Bare `a=b; c=d` (the header's value on its own, or with a stray prefix).
	const bare = fromPairs(text.replace(/^[ \t]*cookie[ \t]*:/i, '').replace(/\n+/g, ';'));
	if (bare.length > 0 && !/^\s*(curl|GET|POST|HTTP)\b/i.test(text)) return { format: 'header', raw: bare };

	if (/^\s*curl\b/i.test(text) || /^\s*(GET|POST) /i.test(text)) {
		return 'That request has no cookies in it. Copy one made while signed in to music.youtube.com.';
	}
	return "That doesn't look like cookies. Paste a JSON export, a Cookie header or a cookies.txt.";
}

// ─── Entry point ───────────────────────────────────────────────────────────────────────────────

/** Finds out what was pasted, reads it, keeps the cookies YouTube and Google use, and checks what a session needs. */
export function parseCookies(input: string, now: number = Date.now()): ParsedCookies {
	const text = (input ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
	if (!text) return { ok: false, error: 'Paste your cookies, or choose a file.' };
	if (text.length > MAX_INPUT) return { ok: false, error: 'That is too much text to be cookies.' };

	const found = detect(text);
	if (typeof found === 'string') return { ok: false, error: found };

	const nowSeconds = Math.floor(now / 1000);
	const kept = new Map<string, SessionCookie>();
	let ignored = 0;
	let expired = 0;

	for (const c of found.raw) {
		if (!validName(c.name) || !validValue(c.value) || c.value === '') {
			ignored++;
			continue;
		}
		const host = c.domain ? hostOf(c.domain) : 'youtube.com';
		const onYoutube = isSite(host, 'youtube.com');
		const onGoogle = isSite(host, 'google.com');
		// No domain (a header) means the paste came from a YouTube request.
		if (!onYoutube && !(onGoogle && GOOGLE_AUTH.has(c.name))) {
			ignored++;
			continue;
		}
		if ((c.expires ?? 0) > 0 && (c.expires as number) <= nowSeconds) {
			expired++;
			continue;
		}

		const path = c.path || '/';
		const key = `${c.name}\u0000${path}`;
		// A YouTube cookie wins over Google's of the same name.
		if (kept.has(key) && !onYoutube) continue;
		kept.set(key, {
			name: c.name,
			value: c.value,
			// Everything is kept for the whole site, which covers music.youtube.com and the rest.
			domain: 'youtube.com',
			path,
			expires: c.expires ?? 0,
			secure: c.secure ?? true,
			httpOnly: c.httpOnly ?? false,
			...(c.sameSite ? { sameSite: c.sameSite } : {})
		});
	}

	const cookies = [...kept.values()];
	if (cookies.length === 0) {
		return {
			ok: false,
			error:
				expired > 0
					? 'Every YouTube cookie in that has expired. Sign in again in your browser and copy fresh ones.'
					: 'None of those are YouTube or Google cookies. Copy them from music.youtube.com.'
		};
	}
	if (cookies.length > MAX_COOKIES) return { ok: false, error: 'That has too many cookies to be a YouTube session.' };

	const names = new Set(cookies.map((c) => c.name));
	const essentials = ESSENTIALS.map((e) => ({ ...e, present: e.names.some((n) => names.has(n)) }));
	const missing = essentials.filter((e) => e.required && !e.present).map((e) => e.label);
	const warnings: string[] = [];
	if (missing.length === 0 && !essentials.find((e) => e.label === 'PSIDTS')?.present) {
		warnings.push('No __Secure-1PSIDTS: Google may end the session sooner than usual.');
	}
	if (expired > 0) warnings.push(`${expired} expired cookie${expired === 1 ? ' was' : 's were'} left out.`);

	return {
		ok: true,
		format: found.format,
		formatLabel: FORMAT_LABELS[found.format],
		cookies,
		total: found.raw.length,
		ignored,
		expired,
		essentials,
		valid: missing.length === 0,
		missing,
		warnings
	};
}
