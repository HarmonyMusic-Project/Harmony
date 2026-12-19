import { describe, expect, test } from 'bun:test';
import { type LyricSource, type LyricsResult, loadLyrics, shouldUpgrade } from './lyricsLoader';

const result = (source: string, score: number, extra: Partial<LyricsResult> = {}): LyricsResult => ({
	lyrics: ['[00:01.00] a'],
	type: 'synced',
	source,
	score,
	...extra
});

const after = <T>(ms: number, value: T | Error) =>
	new Promise<T>((resolve, reject) => setTimeout(() => (value instanceof Error ? reject(value) : resolve(value)), ms));

describe('shouldUpgrade', () => {
	test('takes anything when nothing is showing, but not empty lyrics', () => {
		expect(shouldUpgrade(null, result('lrclib', 260))).toBe(true);
		expect(shouldUpgrade(null, null)).toBe(false);
		expect(shouldUpgrade(null, { lyrics: [], type: 'plain', score: 1 })).toBe(false);
	});

	test('replaces only with something better', () => {
		expect(shouldUpgrade(result('lrclib', 260), result('words', 370))).toBe(true);
		expect(shouldUpgrade(result('words', 370), result('lrclib', 260))).toBe(false);
		expect(shouldUpgrade(result('ytm', 290), result('ytm', 290))).toBe(false);
	});
});

describe('loadLyrics', () => {
	const run = (answers: Record<LyricSource, () => Promise<LyricsResult | null>>, showing: LyricsResult | null = null) => {
		const shown: string[] = [];
		const done = new Promise<boolean>((resolve) => {
			loadLyrics({
				sources: ['ytm', 'words', 'lrclib', 'ytplain'],
				fetchSource: (s) => answers[s](),
				onResult: (r) => shown.push(r.source!),
				onDone: resolve,
				showing,
				giveUpAfter: 80
			});
		});
		return { shown, done };
	};
	const none = () => Promise.resolve(null);

	test('shows the first answer at once and swaps in a better one that comes later', async () => {
		const { shown, done } = run({
			ytm: () => after(40, result('ytm', 290)),
			words: () => after(70, result('words', 375, { words: [[[0, 1, 'a']]] })),
			lrclib: () => after(5, result('lrclib', 260)),
			ytplain: none
		});

		expect(await done).toBe(true);
		expect(shown).toEqual(['lrclib', 'ytm', 'words']);
	});

	test('ignores a worse answer that comes after a better one', async () => {
		const { shown, done } = run({
			ytm: () => after(5, result('ytm', 290)),
			words: none,
			lrclib: () => after(30, result('lrclib', 260)),
			ytplain: () => after(30, result('ytplain', 150, { type: 'plain' }))
		});

		await done;
		expect(shown).toEqual(['ytm']);
	});

	test('a failing or hanging source holds up none of the others', async () => {
		const { shown, done } = run({
			ytm: () => Promise.reject(new Error('down')),
			words: () => new Promise(() => {}),
			lrclib: () => after(10, result('lrclib', 260)),
			ytplain: none
		});

		expect(await done).toBe(true);
		expect(shown).toEqual(['lrclib']);
	});

	test('reports that nothing was found once every source is done', async () => {
		const { shown, done } = run({ ytm: none, words: none, lrclib: none, ytplain: () => Promise.reject(new Error('x')) });
		expect(await done).toBe(false);
		expect(shown).toEqual([]);
	});

	test('what is already showing has to be beaten', async () => {
		const { shown, done } = run(
			{ ytm: () => after(5, result('ytm', 290)), words: none, lrclib: none, ytplain: none },
			result('ytm', 290)
		);
		await done;
		expect(shown).toEqual([]);
	});

	test('says nothing after it is cancelled (the song changed)', async () => {
		const shown: string[] = [];
		let finished = false;
		const stop = loadLyrics({
			sources: ['ytm'],
			fetchSource: () => after(20, result('ytm', 290)),
			onResult: (r) => shown.push(r.source!),
			onDone: () => {
				finished = true;
			}
		});
		stop();
		await after(60, null);
		expect(shown).toEqual([]);
		expect(finished).toBe(false);
	});
});
