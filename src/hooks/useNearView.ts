import { type RefObject, useLayoutEffect, useState } from 'react';

/** How far outside its scrolling box something counts as near it (px): about a screenful, so it is ready before it is seen. */
const MARGIN = 700;

const found = new WeakMap<Element, () => void>();
// One observer for each scrolling box, for as long as the box is there.
const observers = new WeakMap<Element, IntersectionObserver>();

const observerOf = (box: Element) => {
	let observer = observers.get(box);
	if (!observer) {
		observer = new IntersectionObserver(
			(entries, self) => {
				for (const entry of entries) {
					if (!entry.isIntersecting) continue;
					self.unobserve(entry.target);
					found.get(entry.target)?.();
				}
			},
			{ root: box, rootMargin: `${MARGIN}px 0px` }
		);
		observers.set(box, observer);
	}
	return observer;
};

/** Whether an element has come near what shows of its scrolling box (`boxSelector`, around it) yet: true from then on. */
export function useNearView(ref: RefObject<Element>, boxSelector: string, already: boolean) {
	const [near, setNear] = useState(already);
	useLayoutEffect(() => {
		const element = ref.current;
		if (near || !element) return;
		const box = element.closest(boxSelector);
		if (!box) {
			setNear(true);
			return;
		}
		const observer = observerOf(box);
		found.set(element, () => setNear(true));
		observer.observe(element);
		return () => {
			observer.unobserve(element);
			found.delete(element);
		};
	}, [near, ref, boxSelector]);
	return near;
}
