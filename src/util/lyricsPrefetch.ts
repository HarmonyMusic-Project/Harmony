// The next song's lyrics, asked for shortly before it comes in, so the Lyrics tab has them the moment it does. Held by
// song, not by request: the length the audio turns out to have can differ from the listing's, which changes the request.

import { api } from './api';
import { UNKNOWN_ARTIST, isLocalId } from './localFiles';
import { LYRIC_SOURCES, type LyricSource, type LyricsResult, loadLyrics } from './lyricsLoader';

const MAX_HELD = 5;
const held = new Map<string, { result: LyricsResult | null }>();

/** Who to ask for a song's lyrics, and how: the same for the song playing and for the one made ready. */
export function lyricsQuery(id: string, name?: string, artist?: string, album?: string, duration = 0) {
	// A file from this device is not known to YouTube: only the source that looks a song up by its name and artist can find it.
	const sources: readonly LyricSource[] = isLocalId(id) ? ['lrclib'] : LYRIC_SOURCES;
	return {
		sources,
		fetchSource: (source: LyricSource) =>
			api.content.lyricsFrom(
				source,
				id,
				name || undefined,
				artist && artist !== UNKNOWN_ARTIST ? artist : undefined,
				album || undefined,
				duration
			)
	};
}

/** Asks for a song's lyrics ahead of time. Asking again for the same song does nothing. */
export function prefetchLyrics(id: string, query: ReturnType<typeof lyricsQuery>) {
	if (held.has(id)) return;
	const entry: { result: LyricsResult | null } = { result: null };
	held.set(id, entry);
	if (held.size > MAX_HELD) held.delete(held.keys().next().value as string);
	loadLyrics({
		...query,
		onResult: (result) => {
			entry.result = result;
		}
	});
}

/** The best lyrics fetched ahead for a song so far, or null. */
export const prefetchedLyrics = (id: string) => held.get(id)?.result ?? null;
