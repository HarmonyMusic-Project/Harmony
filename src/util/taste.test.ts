import { describe, expect, test } from 'bun:test';
import type { Shelf, ShelfItem } from './api';
import type { Heard } from './listening';
import { rankChips, rankShelves, songsFirst } from './taste';

const card = (id: string, subtitle: string): ShelfItem => ({ type: 'PLAYLIST', id, name: id, subtitle, thumbnail: '' });
const heard = (id: string, artistName: string, score: number): Heard => ({
	id,
	name: id,
	artistId: null,
	artistName,
	score,
	at: 0
});
const shelves: Shelf[] = [
	{ title: 'first', items: [card('a', 'Nobody')] },
	{ title: 'second', items: [card('b', 'Other'), card('c', 'Someone, Shakira & Juanes')] }
];

describe('home order', () => {
	test('shelves and cards naming liked artists come first', () => {
		const ranked = rankShelves(shelves, [heard('1', 'shakira', 2)], 0);
		expect(ranked.map((shelf) => shelf.title)).toEqual(['second', 'first']);
		expect(ranked[0]!.items.map((item) => item.id)).toEqual(['c', 'b']);
	});

	test('nothing moves without history, or for a skipped artist', () => {
		expect(rankShelves(shelves, [], 0)).toEqual(shelves);
		expect(rankShelves(shelves, [heard('1', 'Shakira', -1)], 0)).toEqual(shelves);
	});

	test('the first shelf of songs goes to the front, the rest keep their order', () => {
		const songs: Shelf = { title: 'songs', items: [{ ...card('s', 'Nobody'), type: 'SONG' }] };
		const isSongs = (shelf: Shelf) => shelf.items.every((item) => item.type === 'SONG');
		expect(songsFirst([...shelves, songs], isSongs).map((shelf) => shelf.title)).toEqual([
			'songs',
			'first',
			'second'
		]);
		expect(songsFirst(shelves, isSongs)).toEqual(shelves);
	});

	test('picked moods come first, the rest keep their order', () => {
		const chips = ['Relax', 'Party', 'Sad'].map((title) => ({ title, params: title }));
		const moods = [{ id: 'Sad', name: 'Sad', artistId: null, score: 1, at: 0 }];
		expect(rankChips(chips, moods, 0).map((chip) => chip.title)).toEqual(['Sad', 'Relax', 'Party']);
	});
});
