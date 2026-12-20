import { describe, expect, test } from 'bun:test';
import { type Heard, heardAfter, recordListen, topSeeds, weightOf } from './listening';

const DAY = 24 * 60 * 60 * 1000;
const song = (id: string, artist: string) => ({ id, name: id, artistId: artist });

describe('listening history', () => {
	test('a song heard again adds up, and an old one fades', () => {
		let list: Heard[] = recordListen([], song('a', 'x'), 1, 0);
		list = recordListen(list, song('a', 'x'), 1, 0);
		expect(list).toHaveLength(1);
		expect(weightOf(list[0]!, 0)).toBe(2);
		expect(weightOf(list[0]!, 14 * DAY)).toBe(1);
	});

	test('seeds are the liked songs, one per artist, never a skipped one', () => {
		let list: Heard[] = [];
		list = recordListen(list, song('a', 'x'), 1, 0);
		list = recordListen(list, song('b', 'x'), 3, 0);
		list = recordListen(list, song('c', 'y'), 2, 0);
		list = recordListen(list, song('d', 'z'), -1, 0);
		expect(topSeeds(list, 0, 3).map((entry) => entry.id)).toEqual(['b', 'c']);
	});

	test('keeps only the latest hundred', () => {
		let list: Heard[] = [];
		for (let i = 0; i < 120; i++) list = recordListen(list, song(`s${i}`, 'x'), 1, i);
		expect(list).toHaveLength(100);
		expect(list[0]!.id).toBe('s119');
	});

	test('a short song counts from its half', () => {
		expect(heardAfter(200)).toBe(30);
		expect(heardAfter(40)).toBe(20);
		expect(heardAfter(0)).toBe(30);
	});
});
