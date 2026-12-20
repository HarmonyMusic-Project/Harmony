import { useEffect, useState } from 'react';
import type { ArtistPageData, CollectionPageData, PageKind, PageRef } from '../types/pages';
import { api } from '../util/api';

type PageData = ArtistPageData | CollectionPageData;
type State = { data: PageData | null; loading: boolean; error: boolean };

// Pages the person has already opened, so Back (and re-opening) is instant. Refreshed in the
// background when stale.
const cache = new Map<string, { data: PageData; at: number }>();
const STALE_AFTER_MS = 5 * 60 * 1000;

const keyOf = (ref: PageRef) => `${ref.kind}:${ref.id}`;
// The library has no data of its own to fetch: it loads itself.
const fetchPage = (ref: PageRef) => api.content.page[ref.kind as Exclude<PageKind, 'library' | 'song'>](ref.id) as Promise<PageData | null>;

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

		fetchPage(ref).then((data) => {
			if (cancelled) return;
			if (!data) {
				// A failed background refresh keeps showing what we already have.
				setState((prev) => ({ data: prev.data, loading: false, error: !prev.data }));
				return;
			}
			cache.set(key, { data, at: Date.now() });
			setState({ data, loading: false, error: false });
		});

		return () => {
			cancelled = true;
		};
	}, [key, attempt]);

	return { ...state, retry: () => setAttempt((n) => n + 1) };
}
