import { describe, expect, test } from 'bun:test';
import { parseCookies } from './cookieParser';

const NOW = Date.UTC(2026, 0, 1);
const FUTURE = Math.floor(NOW / 1000) + 86400 * 300;
const PAST = Math.floor(NOW / 1000) - 100;

const ESSENTIAL = {
	SAPISID: 's1',
	SID: 's2',
	HSID: 'h',
	SSID: 'x',
	APISID: 'a',
	'__Secure-1PSIDTS': 't',
	LOGIN_INFO: 'l'
};
const header = Object.entries(ESSENTIAL)
	.map(([k, v]) => `${k}=${v}`)
	.join('; ');

const ok = (input: string) => {
	const r = parseCookies(input, NOW);
	if (!r.ok) throw new Error(`expected ok: ${r.error}`);
	return r;
};
const err = (input: string) => {
	const r = parseCookies(input, NOW);
	if (r.ok) throw new Error('expected an error');
	return r.error;
};

describe('Cookie header', () => {
	test('bare pairs', () => {
		const r = ok(header);
		expect(r.format).toBe('header');
		expect(r.cookies).toHaveLength(7);
		expect(r.valid).toBe(true);
		expect(r.missing).toEqual([]);
		expect(r.cookies[0]).toMatchObject({ name: 'SAPISID', value: 's1', domain: 'youtube.com', path: '/' });
	});
	test('with the Cookie: prefix, any case, and values holding =', () => {
		const r = ok(`Cookie: SAPISID=a=b==; __Secure-3PSID=c`);
		expect(r.cookies.find((c) => c.name === 'SAPISID')?.value).toBe('a=b==');
		expect(ok(`cookie:SID=1;SAPISID=2`).valid).toBe(true);
	});
	test('a request headers dump', () => {
		const r = ok(
			`GET /youtubei/v1/browse HTTP/2\r\nHost: music.youtube.com\r\nUser-Agent: x; y=z\r\nCookie: ${header}\r\nAccept: */*\r\n`
		);
		expect(r.format).toBe('header');
		expect(r.cookies).toHaveLength(7);
	});
	test('a cURL command with -H, -b and line continuations', () => {
		const h = ok(
			`curl 'https://music.youtube.com/' \\\n  -H 'accept: */*' \\\n  -H 'cookie: ${header}' \\\n  --compressed`
		);
		expect(h.cookies).toHaveLength(7);
		const b = ok(`curl 'https://music.youtube.com/' -b "${header}"`);
		expect(b.cookies).toHaveLength(7);
		const long = ok(`curl https://x --header "Cookie: SID=1; SAPISID=2"`);
		expect(long.valid).toBe(true);
	});
	test('a cURL command without cookies explains itself', () => {
		expect(err(`curl 'https://music.youtube.com/' -H 'accept: */*'`)).toMatch(/no cookies/);
	});
});

describe('JSON', () => {
	const entry = (name: string, domain = '.youtube.com', extra = {}) => ({
		name,
		value: `v-${name}`,
		domain,
		path: '/',
		secure: true,
		httpOnly: true,
		expirationDate: FUTURE + 0.5,
		sameSite: 'no_restriction',
		hostOnly: false,
		session: false,
		...extra
	});
	test('Cookie-Editor / EditThisCookie array', () => {
		const r = ok(
			JSON.stringify([
				entry('SAPISID'),
				entry('__Secure-3PSID'),
				entry('NID', '.google.com'),
				entry('x', '.example.com')
			])
		);
		expect(r.format).toBe('json');
		expect(r.total).toBe(4);
		expect(r.ignored).toBe(2);
		expect(r.cookies.map((c) => c.name)).toEqual(['SAPISID', '__Secure-3PSID']);
		expect(r.cookies[0]).toMatchObject({ secure: true, httpOnly: true, sameSite: 'None', expires: FUTURE });
		expect(r.valid).toBe(true);
	});
	test('a wrapper object with a cookies array', () => {
		expect(ok(JSON.stringify({ cookies: [entry('SAPISID'), entry('SID')] })).cookies).toHaveLength(2);
	});
	test('a plain name: value object', () => {
		const r = ok(JSON.stringify(ESSENTIAL));
		expect(r.format).toBe('json');
		expect(r.cookies).toHaveLength(7);
		expect(r.valid).toBe(true);
	});
	test('Google cookies fill in for missing YouTube ones, and YouTube wins on a clash', () => {
		const r = ok(
			JSON.stringify([
				entry('SAPISID', '.google.com', { value: 'g' }),
				entry('SAPISID', '.youtube.com', { value: 'y' }),
				entry('__Secure-3PSID', '.google.com')
			])
		);
		expect(r.cookies.find((c) => c.name === 'SAPISID')?.value).toBe('y');
		expect(r.cookies.map((c) => c.name).sort()).toEqual(['SAPISID', '__Secure-3PSID']);
		expect(r.valid).toBe(true);
	});
	test('expired cookies are dropped and counted; session cookies stay', () => {
		const r = ok(
			JSON.stringify([
				entry('SAPISID', '.youtube.com', { expirationDate: PAST }),
				entry('SID', '.youtube.com', { session: true, expirationDate: undefined })
			])
		);
		expect(r.expired).toBe(1);
		expect(r.cookies).toHaveLength(1);
		expect(r.cookies[0]?.expires).toBe(0);
		expect(r.missing).toEqual(['SAPISID']);
	});
	test('Playwright style expires in seconds, sameSite Lax', () => {
		const r = ok(
			JSON.stringify([
				{ name: 'SAPISID', value: 'v', domain: '.youtube.com', path: '/', expires: FUTURE, sameSite: 'Lax' }
			])
		);
		expect(r.cookies[0]).toMatchObject({ expires: FUTURE, sameSite: 'Lax' });
	});
	test('truncated and empty JSON', () => {
		expect(err('[{"name":"SAPISID","value":')).toMatch(/JSON/);
		expect(err('[]')).toMatch(/no cookies/);
		expect(err('{}')).toMatch(/no cookies/);
		expect(err('[1,2,"x"]')).toMatch(/no cookies/);
	});
});

describe('Netscape cookies.txt', () => {
	const line = (domain: string, name: string, value: string, extra = ['TRUE', '/', 'TRUE', String(FUTURE)]) =>
		[domain, extra[0], extra[1], extra[2], extra[3], name, value].join('\t');
	const file = [
		'# Netscape HTTP Cookie File',
		'# https://curl.haxx.se/rfc/cookie_spec.html',
		'',
		line('.youtube.com', 'SAPISID', 'a'),
		`#HttpOnly_${line('.youtube.com', '__Secure-3PSID', 'b')}`,
		line('.google.com', 'SID', 'c'),
		line('.example.com', 'tracker', 'zzz')
	].join('\n');

	test('with header, #HttpOnly_ lines and foreign domains', () => {
		const r = ok(file);
		expect(r.format).toBe('netscape');
		expect(r.formatLabel).toMatch(/Netscape/);
		expect(r.cookies.map((c) => c.name)).toEqual(['SAPISID', '__Secure-3PSID', 'SID']);
		expect(r.cookies.find((c) => c.name === '__Secure-3PSID')?.httpOnly).toBe(true);
		expect(r.cookies[0]).toMatchObject({ secure: true, expires: FUTURE, path: '/' });
		expect(r.ignored).toBe(1);
		expect(r.valid).toBe(true);
	});
	test('CRLF, a BOM and trailing spaces', () => {
		const r = ok(`﻿${file.replace(/\n/g, '\r\n')}  \r\n`);
		expect(r.cookies).toHaveLength(3);
	});
	test('without the header, and with session cookies (expiry 0)', () => {
		const r = ok(
			[line('.youtube.com', 'SAPISID', 'a', ['TRUE', '/', 'FALSE', '0']), line('.youtube.com', 'SID', 'b')].join(
				'\n'
			)
		);
		expect(r.format).toBe('netscape');
		expect(r.cookies[0]).toMatchObject({ expires: 0, secure: false });
	});
	test('tabs flattened to spaces by a copy and paste', () => {
		const r = ok(file.replace(/\t/g, '   '));
		expect(r.format).toBe('netscape');
		expect(r.cookies).toHaveLength(3);
	});
	test('a header with no cookie lines', () => {
		expect(err('# Netscape HTTP Cookie File\n# nothing here\n')).toMatch(/cookies\.txt/);
	});
});

describe('validation and bad input', () => {
	test('reports which essentials are missing', () => {
		const r = ok('HSID=1; SSID=2; LOGIN_INFO=3');
		expect(r.valid).toBe(false);
		expect(r.missing).toEqual(['SAPISID', 'SID']);
		expect(r.essentials.find((e) => e.label === 'HSID')?.present).toBe(true);
	});
	test('the __Secure-3P pair alone is enough, with a warning about PSIDTS', () => {
		const r = ok('__Secure-3PAPISID=1; __Secure-3PSID=2');
		expect(r.valid).toBe(true);
		expect(r.warnings.join(' ')).toMatch(/PSIDTS/);
	});
	test('malformed input gives an error, never a throw', () => {
		for (const bad of [
			'',
			'   \n ',
			'hello world',
			'<html></html>',
			';;;',
			'=a; =b',
			'a b c',
			'\u0000\u0001',
			'{"a":',
			'null',
			'"str"',
			'12345',
			'Cookie:',
			"curl 'https://x'"
		]) {
			expect(() => parseCookies(bad, NOW)).not.toThrow();
			const r = parseCookies(bad, NOW);
			if (r.ok) throw new Error(`should not parse: ${JSON.stringify(bad)}`);
			expect(r.error.length).toBeGreaterThan(5);
		}
	});
	test('only foreign cookies is an error that says so', () => {
		// A header has no domains, so it is taken as YouTube's and judged by what is missing.
		expect(ok('a=b; c=d').valid).toBe(false);
		expect(err(JSON.stringify([{ name: 'a', value: 'b', domain: 'example.com' }]))).toMatch(/YouTube or Google/);
	});
	test('rejects control characters and absurd sizes', () => {
		expect(err('x'.repeat(1_000_001))).toMatch(/too much/);
		const r = ok('SAPISID=a\u0001b; SID=2');
		expect(r.cookies.map((c) => c.name)).toEqual(['SID']);
	});
});
