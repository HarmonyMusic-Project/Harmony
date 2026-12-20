import { useEffect, useRef } from 'react';

// Room left above the playing song: clears the fade at the top and shows where the list came from.
const ABOVE = 48;

/** The nearest box around an element that scrolls up and down. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
	for (let box = element.parentElement; box; box = box.parentElement) {
		if (box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
	}
	return null;
}

/**
 * Where a row sits in the scrolling box's own content. Laid-out positions (not where it is drawn): a row that is mid-slide or
 * mid-arrival is drawn offset, and measuring that sends the list to the wrong place.
 */
function topInside(element: HTMLElement, box: HTMLElement) {
	let top = 0;
	let node: HTMLElement | null = element;
	while (node && node !== box && node !== box.offsetParent) {
		top += node.offsetTop;
		node = node.offsetParent as HTMLElement | null;
	}
	if (node && node !== box) top -= box.offsetTop;
	return top;
}

/**
 * Keeps the playing song in view: put the returned ref on its row. The list jumps there when it opens and glides
 * there when the song changes, and is otherwise left alone, so scrolling through it isn't undone.
 */
export function useFollowPlaying(playingId: string | undefined) {
	const row = useRef<HTMLDivElement>(null);
	const hasScrolled = useRef(false);

	useEffect(() => {
		if (!playingId) return;

		const go = (smooth: boolean) => {
			const element = row.current;
			const box = element && scrollerOf(element);
			if (!element || !box) return;
			const top = Math.max(0, topInside(element, box) - ABOVE);
			// Already there (a second look after the rows settled finds it so): leave it be.
			if (Math.abs(box.scrollTop - top) < 2) return;
			// Scrolls this box only; scrollIntoView would also move the ones around it.
			box.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
		};

		// A frame later, so a row that has only just been added is laid out.
		const frame = requestAnimationFrame(() => {
			go(hasScrolled.current);
			hasScrolled.current = true;
		});
		// And again once the rows around have finished moving in and out (a skip changes the list above and below it), so
		// the song isn't left where the list was before that.
		const settle = window.setTimeout(() => go(true), 420);
		return () => {
			cancelAnimationFrame(frame);
			window.clearTimeout(settle);
		};
	}, [playingId]);

	return row;
}
