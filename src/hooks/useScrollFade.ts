import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';

type Options = { axis?: 'x' | 'y'; fade?: number };

/** What useScrollFade returns, for passing one scroller's state to the components that render it. */
export type ScrollFade = ReturnType<typeof useScrollFade<HTMLDivElement>>;

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);

/**
 * Soft scroll fade that eases in with the scroll distance: an edge has no fade at rest (the first
 * row stays fully visible) and grows to the full fade over the first `fade` pixels of scrolling,
 * and likewise shrinks away as you reach the end. It is driven by CSS variables set from the scroll
 * handler, so scrolling never re-renders React.
 *
 * Uses a callback ref so it also works for containers that mount later (e.g. the queue panel).
 */
export function useScrollFade<T extends HTMLElement = HTMLDivElement>({ axis = 'x', fade = 44 }: Options = {}) {
	const [el, setEl] = useState<T | null>(null);
	const [edges, setEdges] = useState({ start: true, end: false });
	// What the two variables were last set to.
	const written = useRef({ start: '', end: '' });

	const measure = useCallback(() => {
		if (!el) return;
		const [pos, size, total] =
			axis === 'x'
				? [el.scrollLeft, el.clientWidth, el.scrollWidth]
				: [el.scrollTop, el.clientHeight, el.scrollHeight];

		// Fade size at each edge = how far you've scrolled from it, capped at the full fade. Away from both edges it is the
		// same value frame after frame, so nothing is written: a custom property set on a scroller makes the browser
		// work out the styles of everything inside it again, on every scroll event.
		const start = `${clamp(pos, fade)}px`;
		const end = `${clamp(total - size - pos, fade)}px`;
		if (written.current.start !== start) {
			el.style.setProperty('--sf-start', start);
			written.current.start = start;
		}
		if (written.current.end !== end) {
			el.style.setProperty('--sf-end', end);
			written.current.end = end;
		}

		// Coarse start/end flags (for e.g. hiding scroll arrows) only re-render when they flip.
		const next = { start: pos <= 4, end: pos + size >= total - 4 };
		setEdges((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
	}, [el, axis, fade]);

	useEffect(() => {
		if (!el) return;

		written.current = { start: '', end: '' };
		measure();

		// Re-measure when the container is resized or its content changes (lists fill in after loading). Those
		// can fire many times in one frame, so they are coalesced into a single measure per frame.
		let frame = 0;
		const schedule = () => {
			if (frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				measure();
			});
		};
		const resize = new ResizeObserver(schedule);
		resize.observe(el);
		const mutate = new MutationObserver(schedule);
		mutate.observe(el, { childList: true, subtree: true });

		return () => {
			cancelAnimationFrame(frame);
			resize.disconnect();
			mutate.disconnect();
		};
	}, [el, measure]);

	// Longhand only (no `mask` shorthand next to other mask-* properties): React warns when a
	// shorthand is updated on re-render alongside longhands. Gradients mask by alpha by default.
	const dir = axis === 'x' ? 'to right' : 'to bottom';
	const gradient = `linear-gradient(${dir}, transparent 0, #000000 var(--sf-start, 0px), #000000 calc(100% - var(--sf-end, ${fade}px)), transparent 100%)`;
	// The variables start at their rest values, so the fade is right on the first frame, before they are measured.
	const style = { maskImage: gradient, WebkitMaskImage: gradient, '--sf-start': '0px', '--sf-end': `${fade}px` } as CSSProperties;

	const scrollBy = (direction: 1 | -1) =>
		el?.scrollBy(
			axis === 'x'
				? { left: direction * el.clientWidth * 0.85, behavior: 'smooth' }
				: { top: direction * el.clientHeight * 0.85, behavior: 'smooth' }
		);

	return { ref: setEl, el, edges, onScroll: measure, style, scrollBy };
}
