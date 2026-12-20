import { useEffect, useState } from 'react';
import type { SongPageData } from '../types/pages';
import { api } from '../util/api';

type State = { song: SongPageData | null; loading: boolean; missing: boolean; error: boolean };

/** One song's page data. `missing` means YouTube Music has no such song; `error` means it couldn't be asked. */
export function useSongPage(videoId: string): State & { retry: () => void } {
	const [state, setState] = useState<State>({ song: null, loading: true, missing: false, error: false });
	const [attempt, setAttempt] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: refetch only when the song or a retry changes
	useEffect(() => {
		let cancelled = false;
		setState({ song: null, loading: true, missing: false, error: false });
		void api.content.songPage(videoId).then(({ song, missing }) => {
			if (!cancelled) setState({ song, loading: false, missing, error: !song && !missing });
		});
		return () => {
			cancelled = true;
		};
	}, [videoId, attempt]);

	return { ...state, retry: () => setAttempt((n) => n + 1) };
}
