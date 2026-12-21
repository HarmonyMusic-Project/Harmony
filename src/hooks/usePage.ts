import { useEffect, useState } from 'react';
import type { ArtistPageData, CollectionPageData, PageKind, PageRef } from '../types/pages';
import { api } from '../util/api';
import { keepLatest } from '../util/keepLatest';

type PageData = ArtistPageData | CollectionPageData;
type State = { data: PageData | null; loading: boolean; error: boolean };

// Pages the person has already opened, so Back (and re-opening) is instant. Refreshed in the
// background when stale.
const cache = new Map<string, { data: PageData; at: number }>();
const PAGES_KEPT = 30;
const STALE_AFTER_MS = 5 * 60 * 1000;

const keyOf = (ref: PageRef) => `${ref.kind}:${ref.id}`;
// The library has no data of its own to fetch: it loads itself.
const fetchPage = (ref: PageRef) => api.content.page[ref.kind as Exclude<PageKind, 'library' | 'song'>](ref.id) as Promise<PageData | null>;

// Requests on their way, so opening a page that is already being fetched waits for that one.
const pending = new Map<string, Promise<PageData | null>>();
const load = (ref: PageRef) => {
	const key = keyOf(ref);
	let request = pending.get(key);
	if (!request) {
		request = fetchPage(ref)
			.then((data) => {
				if (data) keepLatest(cache, key, { data, at: Date.now() }, PAGES_KEPT);
				return data;
			})
			.finally(() => pending.delete(key));
		pending.set(key, request);
	}
	return request;
};

/** Fetches a page before it is opened, unless it is already here and fresh. */
export function prefetchPage(ref: PageRef) {
	const hit = cache.get(keyOf(ref));
	if (ref.id && !(hit && Date.now() - hit.at < STALE_AFTER_MS)) load(ref).catch(() => {});
}

export function usePage(ref: PageRef): State & { retry: () => void } {
	const key = keyOf(ref);
	const cached = cache.get(key);
	const [state, setState] = useState<State>({ data: cached?.data ?? null, loading: !cached, error: false });
	const [attempt, setAttempt] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: refetch only when the page or a retry changes
	useEffect(() => {
		let cancelled = false;
		const hit = cache.get(key);
		setState({ data: hit?.data ?? null, loading: !hit, error: false });
		if (hit && Date.now() - hit.at < STALE_AFTER_MS && attempt === 0) return;

		load(ref).then((data) => {
			if (cancelled) return;
			if (!data) {
				// A failed background refresh keeps showing what we already have.
				setState((prev) => ({ data: prev.data, loading: false, error: !prev.data }));
				return;
			}
			setState({ data, loading: false, error: false });
		});

		return () => {
			cancelled = true;
		};
	}, [key, attempt]);

	return { ...state, retry: () => setAttempt((n) => n + 1) };
}
