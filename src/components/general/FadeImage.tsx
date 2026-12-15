'use client';

import Image, { type ImageProps } from 'next/image';
import { type Ref, forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// Layout effects warn when the page is prerendered, where there is no DOM to measure.
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// Every image that has finished loading this session. Remounting one (scrolling a list back, going back
// to a page) shows it straight away instead of fading it in a second time.
const loaded = new Set<string>();

const FADE = 'opacity 0.35s ease';

const FadeImageInner = forwardRef<HTMLImageElement, ImageProps>(function FadeImageInner({ style, onLoad, ...props }, forwardedRef) {
	const src = typeof props.src === 'string' ? props.src : '';
	const known = loaded.has(src);

	// `shown` is whether the image is visible; `instant` says it appeared without needing a fade.
	const [shown, setShown] = useState(known);
	const [instant, setInstant] = useState(known);
	const element = useRef<HTMLImageElement | null>(null);

	const setRefs = useCallback(
		(node: HTMLImageElement | null) => {
			element.current = node;
			if (typeof forwardedRef === 'function') forwardedRef(node);
			else if (forwardedRef) forwardedRef.current = node;
		},
		[forwardedRef]
	);

	// An image the browser already had (cached) is complete before we ever see it load. Show it at once,
	// before the first paint, so it never flashes in from transparent.
	useIsomorphicLayoutEffect(() => {
		const img = element.current;
		if (!shown && img?.complete && img.naturalWidth > 0) {
			loaded.add(src);
			setInstant(true);
			setShown(true);
		}
	}, [shown, src]);

	return (
		<Image
			{...props}
			ref={setRefs as Ref<HTMLImageElement>}
			style={{ ...style, opacity: shown ? 1 : 0, transition: instant ? 'none' : FADE }}
			onLoad={(event) => {
				loaded.add(src);
				setShown(true); // not `instant`: this is a genuine load, so it fades in
				onLoad?.(event);
			}}
		/>
	);
});

/**
 * `next/image` that fades in while it loads, but not when it was already loaded (or cached).
 * Keyed by `src`, so a new image on the same element starts its own fade.
 */
const FadeImage = forwardRef<HTMLImageElement, ImageProps>(function FadeImage(props, ref) {
	return <FadeImageInner key={typeof props.src === 'string' ? props.src : undefined} ref={ref} {...props} />;
});

export default FadeImage;
