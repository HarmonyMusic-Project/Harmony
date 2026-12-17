import { useSyncExternalStore } from 'react';

// What has been searched for, newest first. Kept in this browser (or this app): nothing is sent anywhere for it.
const KEY = 'harmony-search-history';
const MAX = 12;
const NONE: string[] = [];

let cache: string[] | null = null;
const listeners = new Set<() => void>();

function read(): string[] {
	if (cache) return cache;
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]');
		cache = Array.isArray(saved) ? saved.filter((entry): entry is string => typeof entry === 'string').slice(0, MAX) : [];
	} catch {
		cache = [];
	}
	return cache;
}

function write(next: string[]) {
	cache = next;
	try {
		localStorage.setItem(KEY, JSON.stringify(next));
	} catch {
		// Storage can be off (private windows): the history then lasts for this visit.
	}
	for (const listener of listeners) listener();
}

/** Puts a search at the top of the history (moving it there if it was already in it). */
export function rememberSearch(query: string) {
	const text = query.trim().replace(/\s+/g, ' ');
	if (text.length < 2) return;
	write([text, ...read().filter((entry) => entry.toLowerCase() !== text.toLowerCase())].slice(0, MAX));
}

export function forgetSearch(query: string) {
	write(read().filter((entry) => entry !== query));
}

export function clearSearchHistory() {
	write([]);
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};

/** The history, kept up to date. Empty while the page is drawn on the server. */
export function useSearchHistory(): string[] {
	return useSyncExternalStore(subscribe, read, () => NONE);
}
