// What this listener plays, kept on this device only, to fill the Home page with more of what they like. Nothing is
// asked: a song heard for a while counts for it, one skipped straight away counts against it.

export type Heard = {
	id: string;
	name: string;
	artistId: string | null;
	/** Missing in what was saved before it was kept. */
	artistName?: string;
	score: number;
	/** When it last counted, in ms. */
	at: number;
};

const KEPT = 100;
/** Old tastes count for half after this long. */
const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;

/** Seconds of a song that make it count as heard: half of a short one. */
export const heardAfter = (duration: number) => (duration > 0 ? Math.min(30, duration / 2) : 30);
/** Left with less than this heard, a song was skipped. */
export const SKIPPED_UNDER = 10;

export const weightOf = (song: Heard, now: number) => song.score * 0.5 ** ((now - song.at) / HALF_LIFE_MS);

export function recordListen(list: Heard[], song: Omit<Heard, 'score' | 'at'>, delta: number, now: number): Heard[] {
	const before = list.find((entry) => entry.id === song.id);
	const score = (before ? weightOf(before, now) : 0) + delta;
	return [{ ...song, score, at: now }, ...list.filter((entry) => entry.id !== song.id)].slice(0, KEPT);
}

/** The songs to base recommendations on: the best liked ones, one for each artist. */
export function topSeeds(list: Heard[], now: number, count: number): Heard[] {
	const artists = new Set<string>();
	return list
		.filter((song) => weightOf(song, now) > 0)
		.sort((a, b) => weightOf(b, now) - weightOf(a, now))
		.filter((song) => {
			// Without an artist's id a song stands for itself: the name some results carry isn't to be trusted.
			const key = song.artistId ?? song.id;
			if (artists.has(key)) return false;
			artists.add(key);
			return true;
		})
		.slice(0, count);
}
