import { type RefObject, useEffect } from 'react';

/**
 * Closes something that floats over the page when a press lands anywhere outside it. Listens on the document before the
 * page's own handlers, so an element that swallows the press (a video, a draggable row) can't keep the menu open, and
 * it doesn't depend on focus moving, which some browsers don't do when a plain part of the page is pressed.
 */
export function useCloseOnOutsideClick(
	isOpen: boolean,
	onClose: () => void,
	inside: ReadonlyArray<RefObject<HTMLElement | null>>
) {
	useEffect(() => {
		if (!isOpen) return;

		const onPress = (event: PointerEvent) => {
			const target = event.target;
			if (!(target instanceof Node)) return;
			if (inside.some((ref) => ref.current?.contains(target))) return;
			onClose();
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') onClose();
		};

		document.addEventListener('pointerdown', onPress, true);
		document.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('pointerdown', onPress, true);
			document.removeEventListener('keydown', onKey);
		};
	}, [isOpen, onClose, inside]);
}
