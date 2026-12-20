import { useAtom, useSetAtom } from 'jotai';
import { useEffect, useState } from 'react';
import { pageStackAtom } from '../atoms/PageAtom';
import { videoModeAtom } from '../atoms/VideoModeAtom';
import { visualizerModeAtom } from '../atoms/VisualizerModeAtom';
import type { PageKind, PageRef } from '../types/pages';

// Pages live in the query string (/?artist=…) rather than in the path, so the app still works as a
// static export, and the room hash (#…) is left untouched.
const KINDS: PageKind[] = ['artist', 'album', 'playlist', 'song', 'library'];

const stackFromUrl = (): PageRef[] => {
	const params = new URLSearchParams(window.location.search);
	for (const kind of KINDS) {
		const id = params.get(kind);
		if (id) return [{ kind, id }];
	}
	return [];
};

const urlFor = (page: PageRef | undefined) => {
	const url = new URL(window.location.href);
	for (const kind of KINDS) url.searchParams.delete(kind);
	if (page) url.searchParams.set(page.kind, page.id);
	return `${url.pathname}${url.search}${url.hash}`;
};

/**
 * Keeps the address bar and the open page in step: opening a page adds a history entry (so the
 * browser's back / forward work), and loading or refreshing a URL with ?artist=… opens that page.
 */
export function usePageUrlSync(enabled: boolean) {
	const [stack, setStack] = useAtom(pageStackAtom);
	const [ready, setReady] = useState(false);
	const setVideoMode = useSetAtom(videoModeAtom);
	const setVisualizerMode = useSetAtom(visualizerModeAtom);

	// On load: open whatever the URL asks for, and follow the browser's back / forward.
	useEffect(() => {
		if (!enabled) return;

		const initial = stackFromUrl();
		if (initial.length > 0) setStack(initial);
		window.history.replaceState({ stack: initial }, '', window.location.href);
		setReady(true);

		const onPop = (event: PopStateEvent) => {
			// Video and the visualizer sit where the pages are: going back (or forward) puts them away, as in-app navigation does.
			setVideoMode(false);
			setVisualizerMode(false);
			setStack(event.state?.stack ?? stackFromUrl());
		};
		window.addEventListener('popstate', onPop);
		return () => window.removeEventListener('popstate', onPop);
	}, [enabled, setStack, setVideoMode, setVisualizerMode]);

	// When the open page changes: add a history entry, unless the URL already shows it.
	useEffect(() => {
		if (!enabled || !ready) return;

		const next = urlFor(stack.at(-1));
		const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
		if (next === current) window.history.replaceState({ stack }, '', current);
		else window.history.pushState({ stack }, '', next);
	}, [enabled, ready, stack]);
}
