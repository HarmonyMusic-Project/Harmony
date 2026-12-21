import type { PointerEvent } from 'react';
import { prefetchPage } from '../hooks/usePage';

/** How long the pointer rests on something before its page is fetched: passing over it doesn't count (ms). */
const REST = 120;

let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * For whatever opens an artist, album or playlist: its page is asked for as the mouse comes to rest on it, so it is there,
 * or nearly, by the click. A finger gives no such warning (touching a card is mostly scrolling), so only for a mouse.
 */
export const warmPage = (kind: 'artist' | 'album' | 'playlist', id: string) => ({
	onPointerEnter: (event: PointerEvent) => {
		if (event.pointerType !== 'mouse') return;
		clearTimeout(timer);
		timer = setTimeout(() => prefetchPage({ kind, id }), REST);
	},
	onPointerLeave: () => clearTimeout(timer),
	onPointerDown: (event: PointerEvent) => {
		if (event.pointerType === 'mouse' && event.button === 0) prefetchPage({ kind, id });
	}
});

const KINDS = { ALBUM: 'album', PLAYLIST: 'playlist', ARTIST: 'artist' } as const;

/** The same for a shelf item or search result, of which only some have a page. */
export const warmItem = (item: { type: string; id: string }) => {
	const kind = KINDS[item.type as keyof typeof KINDS];
	return kind ? warmPage(kind, item.id) : {};
};
