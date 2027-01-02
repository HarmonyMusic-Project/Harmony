// The Google account, which only the desktop app can hold: it signs in on Google's own page and keeps the session to
// itself. The page asks it for a few things (the home feed, the library, a playlist) and gets YouTube's answers.

import type { CollectionPageData, HistorySection, PageTrack, PlaylistOption, Rating } from '../types/pages';
import type { Home, ShelfItem } from './api';
import type { SessionCookie } from './cookieParser';
import {
	type AccountInfo,
	answeredSignedIn,
	parseAccount,
	parseCollection,
	parseCollectionContinuation,
	createdPlaylistId,
	parseHistory,
	parseHome,
	parseHomeContinuation,
	parseLibrary,
	parseLibraryContinuation,
	parsePlaylistOptions,
	parseRating,
	parseSubscription,
	playlistEditSucceeded
} from './ytmusic';

type PlaylistAction =
	| { action: 'ACTION_ADD_VIDEO'; addedVideoId: string }
	| { action: 'ACTION_REMOVE_VIDEO'; removedVideoId: string; setVideoId: string }
	| { action: 'ACTION_MOVE_VIDEO_BEFORE'; setVideoId: string; movedSetVideoIdSuccessor?: string }
	| { action: 'ACTION_SET_PLAYLIST_NAME'; playlistName: string }
	| { action: 'ACTION_SET_PLAYLIST_DESCRIPTION'; playlistDescription: string }
	| { action: 'ACTION_SET_PLAYLIST_PRIVACY'; playlistPrivacy: 'PUBLIC' | 'UNLISTED' | 'PRIVATE' };

type Call =
	| { type: 'browse'; browseId: string; params?: string }
	| { type: 'continuation'; token: string }
	| { type: 'accountMenu' }
	| { type: 'next'; videoId: string }
	| { type: 'rate'; videoId: string; rating: Rating }
	| { type: 'save'; playlistId: string; saved: boolean }
	| { type: 'subscribe'; channelId: string; subscribed: boolean }
	| { type: 'playlists'; videoIds: string[] }
	| { type: 'editPlaylist'; playlistId: string; actions: PlaylistAction[] }
	| { type: 'createPlaylist'; title: string; videoIds?: string[] }
	| { type: 'deletePlaylist'; playlistId: string }
	| { type: 'playReport'; videoId: string };
type Answer = { ok: true; json: unknown } | { ok: false; reason: 'signed-out' | 'refused' | 'failed'; status?: number };
type Bridge = {
	status: () => Promise<{ signedIn: boolean; canSignIn?: boolean }>;
	signIn: () => Promise<{ signedIn: boolean }>;
	signOut: () => Promise<{ signedIn: boolean }>;
	/** Signs in with cookies the person pasted. Missing in a version of the app from before they were accepted. */
	signInWithCookies?: (cookies: SessionCookie[]) => Promise<{ signedIn: boolean; reason?: string }>;
	ask: (call: Call) => Promise<Answer>;
	/** What this version of the app can be asked besides the feeds. Missing in an older one. */
	features?: string[];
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

/**
 * Whether the account's actions (liking, playlists, subscribing, history) can be offered: signed in, in a version of the app
 * that knows them. An older app answers them as refused, so they are not shown to it at all.
 */
export const canActAsAccount = () => signedIn && !!accountBridge()?.features?.includes('rate');

/** Whether this version of the app can sign in with pasted cookies. */
export const canSignInWithCookies = () => !!accountBridge()?.signInWithCookies && !!accountBridge()?.features?.includes('cookies');

/** Sent when Google ends the session by itself, so the app can say so. */
export const SESSION_LAPSED = 'harmony-account-lapsed';

/** Whatever the app still holds of the session, it is no longer one. */
function lapse() {
	signedIn = false;
	window.dispatchEvent(new CustomEvent(SESSION_LAPSED));
}

async function ask(call: Call): Promise<unknown | null> {
	const bridge = accountBridge();
	if (!bridge) return null;

	const answer = await bridge.ask(call).catch(() => null);
	if (!answer) return null;
	if (!answer.ok) {
		if (answer.reason === 'signed-out') lapse();
		return null;
	}
	// A session Google has ended is answered as a visitor, with the generic feed: not the account's.
	if (!answeredSignedIn(answer.json)) {
		lapse();
		return null;
	}
	return answer.json;
}

/** Who is signed in, or null when it can't be had. If that is because the session ended, `isAccountSignedIn` says so after. */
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

// ─── What the account does ─────────────────────────────────────────────────────────────────────

/** Whether a request the account made was carried out (an answer at all, from a signed-in session). */
const done = async (call: Call) => (await ask(call)) !== null;

/** The like button's state for a song, or null when it can't be read. */
export async function songRating(videoId: string): Promise<Rating | null> {
	const json = await ask({ type: 'next', videoId });
	return json ? parseRating(json) : null;
}

export const rateSong = (videoId: string, rating: Rating) => done({ type: 'rate', videoId, rating });

/** Puts an album or playlist in the library, or takes it out, by the id its page carries for that. */
export const saveToLibrary = (playlistId: string, saved: boolean) => done({ type: 'save', playlistId, saved });

/** Whether the account is subscribed to an artist, and the channel that subscribing goes by. */
export async function artistSubscription(artistId: string) {
	const json = await ask({ type: 'browse', browseId: artistId });
	return json ? (parseSubscription(json) ?? null) : null;
}

export const setSubscription = (channelId: string, subscribed: boolean) => done({ type: 'subscribe', channelId, subscribed });

/** The account's playlists, with those that already hold all of these songs marked. */
export async function playlistOptions(videoIds: string[]): Promise<PlaylistOption[] | null> {
	const json = await ask({ type: 'playlists', videoIds });
	return json ? parsePlaylistOptions(json) : null;
}

/** Applies edits to one of the account's playlists, and says whether YouTube made them (it can refuse with a 200). */
async function edit(playlistId: string, actions: PlaylistAction[]) {
	const json = await ask({ type: 'editPlaylist', playlistId, actions });
	return json ? playlistEditSucceeded(json) : false;
}

export const addToPlaylist = (playlistId: string, videoIds: string[]) =>
	edit(
		playlistId,
		videoIds.map((addedVideoId) => ({ action: 'ACTION_ADD_VIDEO' as const, addedVideoId }))
	);

/** Takes tracks out of a playlist, by the place each has in it. */
export const removeFromPlaylist = (playlistId: string, tracks: { videoId: string; setVideoId: string }[]) =>
	edit(
		playlistId,
		tracks.map((t) => ({ action: 'ACTION_REMOVE_VIDEO' as const, removedVideoId: t.videoId, setVideoId: t.setVideoId }))
	);

/** Moves a playlist's entry to before another's, or to the end. */
export const moveInPlaylist = (playlistId: string, setVideoId: string, before?: string) =>
	edit(playlistId, [
		{ action: 'ACTION_MOVE_VIDEO_BEFORE', setVideoId, ...(before ? { movedSetVideoIdSuccessor: before } : {}) }
	]);

export const renamePlaylist = (playlistId: string, playlistName: string) =>
	edit(playlistId, [{ action: 'ACTION_SET_PLAYLIST_NAME', playlistName }]);

export const describePlaylist = (playlistId: string, playlistDescription: string) =>
	edit(playlistId, [{ action: 'ACTION_SET_PLAYLIST_DESCRIPTION', playlistDescription }]);

export const setPlaylistPrivacy = (playlistId: string, playlistPrivacy: 'PUBLIC' | 'UNLISTED' | 'PRIVATE') =>
	edit(playlistId, [{ action: 'ACTION_SET_PLAYLIST_PRIVACY', playlistPrivacy }]);

/** Makes a private playlist, with these songs in it to begin with, and says its id. */
export async function createPlaylist(title: string, videoIds: string[] = []): Promise<string | null> {
	const json = await ask({ type: 'createPlaylist', title, ...(videoIds.length > 0 ? { videoIds } : {}) });
	return (json ? createdPlaylistId(json) : undefined) ?? null;
}

export const deletePlaylist = (playlistId: string) => done({ type: 'deletePlaylist', playlistId });

/** The account's history, a page at a time. */
export async function accountHistory(continuation?: string): Promise<{ sections: HistorySection[]; continuation?: string } | null> {
	const json = continuation
		? await ask({ type: 'continuation', token: continuation })
		: await ask({ type: 'browse', browseId: 'FEmusic_history' });
	return json ? parseHistory(json) : null;
}

/** Tells YouTube a song was played, so it is in the account's history. Quietly nothing if that can't be done. */
export const reportPlay = (videoId: string) => done({ type: 'playReport', videoId });
