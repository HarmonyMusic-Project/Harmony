// Keeps API answers in the browser, so reopening a page, a search or a song's lyrics is instant and needs no
// request. Held in memory for this visit and in Cache Storage across visits.

const CACHE_NAME = 'harmony-api-v1';
const MAX_STORED = 400;
const MAX_IN_MEMORY = 100;
const CACHED_AT = 'x-cached-at';

type Entry = { data: unknown; at: number };

const memory = new Map<string, Entry>();
const pending = new Map<string, Promise<unknown>>();
let writes = 0;

// Missing or refused in some places (an insecure origin, some embedded frames); the memory cache still works.
const openStore = async () => {
	try {
		return await caches.open(CACHE_NAME);
	} catch {
		return null;
	}
};

function remember(url: string, entry: Entry) {
	memory.delete(url);
	memory.set(url, entry);
	if (memory.size > MAX_IN_MEMORY) memory.delete(memory.keys().next().value as string);
}

async function stored(url: string): Promise<Entry | null> {
	const held = memory.get(url);
	if (held) return held;

	try {
		const response = await (await openStore())?.match(url);
		if (!response) return null;
		const entry = { data: await response.json(), at: Number(response.headers.get(CACHED_AT)) || 0 };
		remember(url, entry);
		return entry;
	} catch {
		return null;
	}
}

async function store(url: string, entry: Entry) {
	remember(url, entry);
	try {
		const cache = await openStore();
		if (!cache) return;
		await cache.put(
			url,
			new Response(JSON.stringify(entry.data), {
				headers: { 'content-type': 'application/json', [CACHED_AT]: String(entry.at) }
			})
		);
		// Trimmed now and then rather than on every write; the oldest entries come first.
		if (++writes % 20 === 0) {
			const keys = await cache.keys();
			await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_STORED)).map((key) => cache.delete(key)));
		}
	} catch {}
}

async function load(url: string, maxAgeMs: number): Promise<unknown> {
	const entry = await stored(url);
	if (entry && Date.now() - entry.at < maxAgeMs) return entry.data;

	try {
		const response = await fetch(url);
		if (response.ok) {
			const data = await response.json();
			if (data) void store(url, { data, at: Date.now() });
			return data;
		}
	} catch {}

	// Offline or the server is failing: an old answer beats none. Failures themselves are never kept.
	return entry?.data ?? null;
}

/** The JSON at `url`, or null. A copy younger than `maxAgeMs` is used without asking the server. */
export function cachedJson<T = any>(url: string, maxAgeMs: number): Promise<T | null> {
	let request = pending.get(url);
	if (!request) {
		request = load(url, maxAgeMs).finally(() => pending.delete(url));
		pending.set(url, request);
	}
	return request as Promise<T | null>;
}
