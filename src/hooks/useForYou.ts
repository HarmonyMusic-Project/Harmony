import { useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import { listeningAtom } from '../atoms/ListeningAtom';
import type { Song } from '../types/content/Song';
import { type Related, type Shelf, type ShelfItem, api } from '../util/api';
import { type Heard, topSeeds, weightOf } from '../util/listening';

const SEEDS = 3;
const MIX_SIZE = 20;

// Kept while the Home page is away, so coming back shows the shelves at once.
let memory: { key: string; shelves: Shelf[] } = { key: '', shelves: [] };

const toItem = (song: Song): ShelfItem => ({
	type: 'SONG',
	id: song.id,
	videoId: song.id,
	name: song.name,
	subtitle: song.artist.name,
	thumbnail: song.thumbnail ?? '',
	links: (song.artists ?? []).flatMap((artist) => (artist.id ? [{ id: artist.id, name: artist.name }] : []))
});

async function build(seeds: Heard[], avoid: Set<string>): Promise<Shelf[]> {
	const [first] = seeds;
	if (!first) return [];
	const [queues, related] = await Promise.all([
		Promise.all(seeds.map((seed) => api.content.getUpNext(seed.id).catch(() => null) as Promise<Song[] | null>)),
		api.content.related(first.id) as Promise<Related | null>
	]);

	const shown = new Set(avoid);
	const fresh = (item: ShelfItem) => (shown.has(item.id) ? false : !!shown.add(item.id));
	const shelves: Shelf[] = [];

	// One from each seed in turn, so no single artist takes the whole shelf.
	const mix: ShelfItem[] = [];
	const longest = Math.max(0, ...queues.map((queue) => queue?.length ?? 0));
	for (let i = 0; i < longest && mix.length < MIX_SIZE; i++) {
		for (const queue of queues) {
			const song = queue?.[i];
			const item = song && toItem(song);
			if (item && mix.length < MIX_SIZE && fresh(item)) mix.push(item);
		}
	}
	if (mix.length > 0) shelves.push({ title: 'Made for you', subtitle: 'Based on what you listen to', items: mix });

	// Told apart by what they hold, as their titles come in the language of the answer.
	const only = (type: ShelfItem['type']) =>
		related?.shelves.find((shelf) => shelf.items.every((item) => item.type === type));
	const songs = only('SONG')?.items.filter(fresh) ?? [];
	if (songs.length > 0) shelves.push({ title: `Because you listened to ${first.name}`, items: songs });
	const artists = only('ARTIST');
	if (artists) shelves.push({ title: 'Artists you might like', items: artists.items });
	const albums = only('ALBUM');
	if (albums) shelves.push({ title: `More from ${albums.title}`, items: albums.items });

	return shelves;
}

/** Home shelves made from what this device has played; none until something has been. */
export function useForYou(enabled: boolean): Shelf[] {
	const history = useAtomValue(listeningAtom);
	const [shelves, setShelves] = useState<Shelf[]>([]);
	const seeds = enabled ? topSeeds(history, Date.now(), SEEDS) : [];
	// Asked for again only when what they are based on changes, not on every song.
	const key = seeds.map((seed) => seed.id).join();

	useEffect(() => {
		if (!key) {
			setShelves([]);
			return;
		}
		setShelves(memory.shelves);
		if (memory.key === key) return;

		let cancelled = false;
		const now = Date.now();
		// Nothing skipped is offered again, and neither is what the shelves are made from.
		const avoid = new Set([
			...seeds.map((seed) => seed.id),
			...history.filter((song) => weightOf(song, now) <= 0).map((song) => song.id)
		]);
		void build(seeds, avoid).then((built) => {
			if (cancelled || built.length === 0) return;
			memory = { key, shelves: built };
			setShelves(built);
		});
		return () => {
			cancelled = true;
		};
	}, [key]);

	return shelves;
}
