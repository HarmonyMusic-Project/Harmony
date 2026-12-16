import type { Word } from './api';

export type TimedLine = { timestamp: number; text: string; words?: Word[] | undefined };

/** Shortest stretch without singing that gets its own music block. */
const MIN_GAP_SECONDS = 5;

// Shows as blank, which the lyrics view draws as the music block while it is the current line.
const gapAt = (timestamp: number): TimedLine => ({ timestamp, text: ' ' });

/**
 * Lyrics timed line by line come with blank lines for the instrumental parts; word-timed ones don't, but they say
 * when each line's last word ends, so the gaps can be found. Lines must be in order.
 */
export function withMusicGaps(lines: TimedLine[]): TimedLine[] {
	const result: TimedLine[] = [];

	const [first] = lines;
	if (first?.words && first.timestamp >= MIN_GAP_SECONDS) result.push(gapAt(0));

	for (const [index, line] of lines.entries()) {
		result.push(line);

		const next = lines[index + 1];
		if (!next || !line.words?.length || !line.text.trim() || !next.text.trim()) continue;

		const sungUntil = Math.max(...line.words.map(([, end]) => end));
		if (next.timestamp - sungUntil >= MIN_GAP_SECONDS) result.push(gapAt(sungUntil));
	}

	return result;
}
