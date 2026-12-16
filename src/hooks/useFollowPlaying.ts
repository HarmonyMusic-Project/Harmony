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
 * Keeps the playing song in view: put the returned ref on its row. The list jumps there when it opens and glides
 * there when the song changes, and is otherwise left alone, so scrolling through it isn't undone.
 */
export function useFollowPlaying(playingId: string | undefined) {
	const row = useRef<HTMLDivElement>(null);
	const hasScrolled = useRef(false);

	useEffect(() => {
		if (!playingId) return;

		// A frame later, so a row that has only just been added is laid out.
		const frame = requestAnimationFrame(() => {
			const element = row.current;
			const box = element && scrollerOf(element);
			if (!element || !box) return;

			const top = element.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - ABOVE;
			// Scrolls this box only; scrollIntoView would also move the ones around it.
			box.scrollTo({ top: Math.max(0, top), behavior: hasScrolled.current ? 'smooth' : 'auto' });
			hasScrolled.current = true;
		});
		return () => cancelAnimationFrame(frame);
	}, [playingId]);

	return row;
}
