// The Google account, which only the desktop app can hold: it signs in on Google's own page and keeps the session to
// itself. The page asks it for a few things (the home feed, the library, a playlist) and gets YouTube's answers.

import type { CollectionPageData, PageTrack } from '../types/pages';
import type { Home, ShelfItem } from './api';
import {
	type AccountInfo,
	answeredSignedIn,
	parseAccount,
	parseCollection,
	parseCollectionContinuation,
	parseHome,
	parseHomeContinuation,
	parseLibrary,
	parseLibraryContinuation
} from './ytmusic';

type Call = { type: 'browse'; browseId: string; params?: string } | { type: 'continuation'; token: string } | { type: 'accountMenu' };
type Answer = { ok: true; json: unknown } | { ok: false; reason: 'signed-out' | 'refused' | 'failed'; status?: number };
type Bridge = {
	status: () => Promise<{ signedIn: boolean; canSignIn?: boolean }>;
	signIn: () => Promise<{ signedIn: boolean }>;
	signOut: () => Promise<{ signedIn: boolean }>;
	ask: (call: Call) => Promise<Answer>;
};

/** The desktop app's account, or null in a browser and in a version of the app that has none. */
export const accountBridge = (): Bridge | null =>
	typeof window === 'undefined' ? null : ((window as { api?: { account?: Bridge } }).api?.account ?? null);

// Whether requests should be made as the account. Kept here so the API code can ask without a component.
let signedIn = false;
export const isAccountSignedIn = () => signedIn;
export const setAccountSignedIn = (value: boolean) => {
	signedIn = value;
};

/** Sent when Google ends the session by itself, so the app can say so. */
export const SESSION_LAPSED = 'harmony-account-lapsed';

async function ask(call: Call): Promise<unknown | null> {
	const bridge = accountBridge();
	if (!bridge) return null;

	const answer = await bridge.ask(call).catch(() => null);
	if (!answer) return null;
	if (!answer.ok) {
		if (answer.reason === 'signed-out') window.dispatchEvent(new CustomEvent(SESSION_LAPSED));
		return null;
	}
	// A session Google has ended is answered as a visitor, with the generic feed: not the account's.
	if (call.type !== 'accountMenu' && !answeredSignedIn(answer.json)) {
		window.dispatchEvent(new CustomEvent(SESSION_LAPSED));
		return null;
	}
	return answer.json;
}

export async function accountInfo(): Promise<AccountInfo | null> {
	return parseAccount(await ask({ type: 'accountMenu' }));
}

/** The account's Home, or null when it can't be had. */
export async function accountHome(opts: { params?: string; continuation?: string } = {}): Promise<Home | null> {
	if (opts.continuation) {
		const json = await ask({ type: 'continuation', token: opts.continuation });
		return json ? parseHomeContinuation(json) : null;
	}
	const json = await ask({ type: 'browse', browseId: 'FEmusic_home', ...(opts.params ? { params: opts.params } : {}) });
	return json ? parseHome(json) : null;
}

/** A playlist or album as the account sees it, which includes its private ones and Liked songs. */
export async function accountCollection(kind: 'PLAYLIST' | 'ALBUM', id: string): Promise<CollectionPageData | null> {
	const browseId = kind === 'PLAYLIST' && !id.startsWith('VL') ? `VL${id}` : id;
	const first = await ask({ type: 'browse', browseId });
	const parsed = first ? parseCollection(first, kind, kind === 'PLAYLIST' ? browseId.slice(2) : id) : null;
	if (!parsed) return null;

	// Long playlists arrive in pages of about 100 tracks.
	const tracks: PageTrack[] = [...parsed.page.tracks];
	let token = parsed.continuation;
	for (let page = 0; token && page < 9; page++) {
		const json = await ask({ type: 'continuation', token });
		if (!json) break;
		const more = parseCollectionContinuation(json);
		tracks.push(...more.tracks);
		token = more.continuation;
	}
	return { ...parsed.page, tracks };
}

export type LibraryTab = 'playlists' | 'albums' | 'artists';
const LIBRARY_PAGES: Record<LibraryTab, string> = {
	playlists: 'FEmusic_liked_playlists',
	albums: 'FEmusic_liked_albums',
	artists: 'FEmusic_library_corpus_artists'
};

/** One page of a library tab, and where the next one is. */
export async function accountLibrary(tab: LibraryTab, continuation?: string): Promise<{ items: ShelfItem[]; continuation?: string } | null> {
	if (continuation) {
		const json = await ask({ type: 'continuation', token: continuation });
		return json ? parseLibraryContinuation(json) : null;
	}
	const json = await ask({ type: 'browse', browseId: LIBRARY_PAGES[tab] });
	return json ? parseLibrary(json) : null;
}
