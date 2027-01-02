// Puts the Home page's public feed in an order that suits this listener: what names artists they play comes first,
// and so do the moods they pick. Everything else keeps the order it came in.
import type { Home, Shelf, ShelfItem } from './api';
import { type Heard, weightOf } from './listening';

const normalize = (name: string) => name.trim().toLowerCase();

/** How much each artist is liked, by name: the cards of the feed only name them. */
function likedArtists(history: Heard[], now: number): Map<string, number> {
	const liked = new Map<string, number>();
	for (const song of history) {
		if (!song.artistName) continue;
		const name = normalize(song.artistName);
		liked.set(name, (liked.get(name) ?? 0) + weightOf(song, now));
	}
	return liked;
}

const cardScore = (item: ShelfItem, liked: Map<string, number>) => {
	const names = new Set([item.name, ...item.subtitle.split(/[,&•]/)].map(normalize));
	let score = 0;
	for (const name of names) score += Math.max(0, liked.get(name) ?? 0);
	return score;
};

/** Highest score first; equals stay as they were. */
const byScore = <T>(list: T[], score: (entry: T) => number): T[] =>
	list
		.map((entry) => ({ entry, score: score(entry) }))
		.sort((a, b) => b.score - a.score)
		.map(({ entry }) => entry);

/** The shelves with the most of what is liked first, and inside each one those cards at the front. */
export function rankShelves(shelves: Shelf[], history: Heard[], now: number): Shelf[] {
	const liked = likedArtists(history, now);
	if (liked.size === 0) return shelves;
	return byScore(shelves, (shelf) => shelf.items.reduce((total, item) => total + cardScore(item, liked), 0)).map(
		(shelf) => ({ ...shelf, items: byScore(shelf.items, (item) => cardScore(item, liked)) })
	);
}

/** The first shelf of songs at the front: something to play at once, for a listener there is nothing to go by yet. */
export function songsFirst(shelves: Shelf[], isSongShelf: (shelf: Shelf) => boolean): Shelf[] {
	const songs = shelves.find(isSongShelf);
	return songs ? [songs, ...shelves.filter((shelf) => shelf !== songs)] : shelves;
}

export function rankChips(chips: Home['chips'], moods: Heard[], now: number): Home['chips'] {
	return byScore(chips, (chip) => {
		const picked = moods.find((mood) => mood.id === chip.title);
		return picked ? weightOf(picked, now) : 0;
	});
}
