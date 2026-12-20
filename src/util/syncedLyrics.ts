import type { Word } from './api';
import { withMusicGaps } from './lyricGaps';

export interface SyncedLyric {
	timestamp: number;
	text: string;
	nextTimestamp?: number;
	/** When each word is sung, where that is known. */
	words?: Word[] | undefined;
}

/** Timed lines ("[mm:ss.cc] text", with each line's words where the source has them) in order, with the music gaps marked. */
export function parseSyncedLyrics(lyrics: string[], words?: Word[][]): SyncedLyric[] {
	const lines = lyrics
		.map((line, index) => {
			const match = line.match(/^\[(\d{2}):(\d{2})\.(\d{2})\]\s*(.+)$/);
			if (match && match[1] && match[2] && match[3] && match[4]) {
				const [, minutes, seconds, centiseconds, text] = match;
				const timestamp = parseInt(minutes) * 60 + parseInt(seconds) + parseInt(centiseconds) / 100;
				const lyric: SyncedLyric = { timestamp, text, words: words?.[index] };
				return lyric;
			}
			return null;
		})
		.filter((lyric): lyric is SyncedLyric => lyric !== null)
		.sort((a, b) => a.timestamp - b.timestamp);

	return withMusicGaps(lines).map((lyric, index, array) => ({
		...lyric,
		nextTimestamp: array[index + 1]?.timestamp
	}));
}

/** The line being sung at this time, or -1 before the first and in a gap after a line's end. */
export function lineAt(lyrics: SyncedLyric[], seconds: number) {
	let index = -1;
	for (let i = 0; i < lyrics.length; i++) {
		const lyric = lyrics[i];
		if (lyric && seconds >= lyric.timestamp) index = i;
		else break;
	}
	const last = lyrics[index];
	if (index >= 0 && last?.nextTimestamp && seconds >= last.nextTimestamp) return -1;
	return index;
}

/** The first line that has not started yet, or -1 after the last. */
export function lineAfter(lyrics: SyncedLyric[], seconds: number) {
	return lyrics.findIndex((lyric) => lyric.timestamp > seconds);
}

/**
 * When each word of a line is sung. Where the source gives no word times, the line's own words are spread over the time
 * until the next line (by their length, so a long word gets longer), which looks as if they were timed.
 */
export function wordsOf(line: SyncedLyric, fallbackEnd: number): Word[] {
	if (line.words?.length) return line.words;
	const end = line.nextTimestamp ?? fallbackEnd;
	const pieces = line.text.match(/\S+\s*/g) ?? [line.text];
	// A line sung over most of the gap to the next, not all of it: the last word ends a little before the next begins.
	const span = Math.max(0.4, Math.min(end - line.timestamp, 0.2 * pieces.length + 6) * 0.9);
	const weights = pieces.map((piece) => piece.trim().length + 1);
	const total = weights.reduce((sum, weight) => sum + weight, 0);
	let at = line.timestamp;
	return pieces.map((piece, i) => {
		const length = (weights[i]! / total) * span;
		const word: Word = [at, at + length, piece];
		at += length;
		return word;
	});
}
