// What Automix has learned about songs, kept on this device: a song heard before needn't be downloaded a second time just to
// be read. Storage may be missing or refused, and then each song is simply read again.
import type { Analysis } from './automixDsp';

/** Goes up whenever automixDsp.ts would give another answer for the same song, so old answers are not used. */
const VERSION = 2;
const MAX_KEPT = 400;
const STORE = 'songs';

type Kept = { id: string; version: number; at: number; analysis: Analysis };

let opening: Promise<IDBDatabase | null> | undefined;

function open(): Promise<IDBDatabase | null> {
	opening ??= new Promise((resolve) => {
		try {
			const request = indexedDB.open('harmony-automix', 1);
			request.onupgradeneeded = () => {
				request.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('at', 'at');
			};
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => resolve(null);
			request.onblocked = () => resolve(null);
		} catch {
			resolve(null);
		}
	});
	return opening;
}

export async function recallAnalysis(id: string): Promise<Analysis | null> {
	const db = await open();
	if (!db) return null;
	return new Promise((resolve) => {
		try {
			const request = db.transaction(STORE).objectStore(STORE).get(id);
			request.onsuccess = () => {
				const kept = request.result as Kept | undefined;
				resolve(kept?.version === VERSION ? kept.analysis : null);
			};
			request.onerror = () => resolve(null);
		} catch {
			resolve(null);
		}
	});
}

export async function keepAnalysis(id: string, analysis: Analysis): Promise<void> {
	const db = await open();
	if (!db) return;
	try {
		const songs = db.transaction(STORE, 'readwrite').objectStore(STORE);
		songs.put({ id, version: VERSION, at: Date.now(), analysis } satisfies Kept);
		// The oldest make room for the new.
		const count = songs.count();
		count.onsuccess = () => {
			let extra = count.result - MAX_KEPT;
			if (extra <= 0) return;
			const oldest = songs.index('at').openCursor();
			oldest.onsuccess = () => {
				if (!oldest.result || extra-- <= 0) return;
				oldest.result.delete();
				oldest.result.continue();
			};
		};
	} catch {
		// Not kept this time.
	}
}
