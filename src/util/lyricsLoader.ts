// Lyrics come from several providers, and each is asked at once. The first answer is shown straight away; a better one
// that comes later (timed word by word, or from a source to be trusted more) replaces it, without the listener being
// made to wait for it.

import type { Word } from './api';

export type LyricsResult = {
	lyrics: string[];
	type: 'synced' | 'plain';
	words?: Word[][];
	/** Which provider it came from, and how good it is next to the others' (higher is better). Absent from older servers. */
	source?: string;
	score?: number;
};

/** The providers the API can be asked for by name. */
export const LYRIC_SOURCES = ['ytm', 'words', 'lrclib', 'ytplain'] as const;
export type LyricSource = (typeof LYRIC_SOURCES)[number];

/** Whether `next` is worth swapping in for what is showing: only when it is better, never for the same or worse. */
export function shouldUpgrade(current: LyricsResult | null, next: LyricsResult | null): next is LyricsResult {
	if (!next?.lyrics?.length) return false;
	if (!current) return true;
	return (next.score ?? 0) > (current.score ?? 0);
}

/**
 * Asks every source at once. `onResult` gets each answer that is better than all before it, so the first is shown and the
 * rest only when they improve on it. `onDone` runs once every source has answered, failed or run out of time, with
 * whether there is anything to show. One source failing never holds up the others. Stops all reporting when the returned
 * function is called (the song changed).
 */
export function loadLyrics({
	sources,
	fetchSource,
	onResult,
	onDone,
	showing = null,
	giveUpAfter = 20_000
}: {
	sources: readonly LyricSource[];
	fetchSource: (source: LyricSource) => Promise<LyricsResult | null>;
	onResult: (result: LyricsResult) => void;
	onDone?: (found: boolean) => void;
	/** What is on screen already (the same song asked again, say), which an answer has to beat to be shown. */
	showing?: LyricsResult | null;
	giveUpAfter?: number;
}): () => void {
	let cancelled = false;
	let best: LyricsResult | null = showing;
	let waiting = sources.length;

	const settle = () => {
		if (--waiting === 0 && !cancelled) onDone?.(best !== null);
	};

	for (const source of sources) {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<null>((resolve) => {
			timer = setTimeout(() => resolve(null), giveUpAfter);
		});

		Promise.race([fetchSource(source).catch(() => null), late])
			.then((result) => {
				if (cancelled || !shouldUpgrade(best, result)) return;
				best = result;
				onResult(result);
			})
			.finally(() => {
				clearTimeout(timer);
				settle();
			});
	}

	return () => {
		cancelled = true;
	};
}
