'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** How long the pointer rests on a button before its tooltip comes up (ms). */
const DELAY = 800;
/** Buttons everyone already knows by sight: the player's controls and the X that closes things. */
const OBVIOUS = new Set(['play', 'pause', 'previous', 'next', 'close']);

/** What an element says about itself, when it is a control worth a tooltip. */
function labelOf(element: Element | null): { target: HTMLElement; text: string } | null {
	// The nearest control with something to say: an inner link or image with no label of its own defers to the card around it.
	let from: Element | null = element;
	while (from) {
		const target = from.closest<HTMLElement>('button, [role=button], [role=tab], a[aria-label], [title], [data-tooltip-title]');
		if (!target) return null;
		const found = describe(target);
		if (found) return found;
		from = target.parentElement;
	}
	return null;
}

/** The text under the pointer that is cut short (an ellipsis or a line clamp), if it is: that is what gets a tooltip. */
function cutTextAt(element: Element | null): { target: HTMLElement; text: string } | null {
	let child = element as HTMLElement | null;
	let node = child;
	for (let depth = 0; node && depth < 4; depth++, child = node, node = node?.parentElement ?? null) {
		const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
		if (!text) continue;
		const style = getComputedStyle(node);
		const clamps = style.textOverflow === 'ellipsis' || (style.webkitLineClamp && style.webkitLineClamp !== 'none');
		if (!clamps) continue;
		// Text that is cut loses at least a line; a few pixels of glyph overhang on a big heading is not that.
		const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
		if (!(node.scrollWidth > node.clientWidth + 2 || node.scrollHeight > node.clientHeight + Math.max(6, line * 0.5))) continue;
		// A line of several parts (an artist, then an album) is cut at its end: only a part that runs past the edge is the
		// one that is incomplete, the others are whole.
		if (child && child !== node) {
			const inner = child.getBoundingClientRect();
			const box = node.getBoundingClientRect();
			if (inner.right <= box.right + 1 && inner.bottom <= box.bottom + 1) continue;
		}
		return { target: child ?? node, text: (child?.textContent ?? text).replace(/\s+/g, ' ').trim() };
	}
	return null;
}

function describe(target: HTMLElement): { target: HTMLElement; text: string } | null {
	if (!target || target.hasAttribute('data-no-tooltip')) return null;
	// Sliders and text boxes name themselves; the pointer is busy moving or typing there.
	const role = target.getAttribute('role');
	if (role === 'slider' || role === 'textbox' || role === 'combobox' || role === 'listbox' || role === 'menu') return null;
	if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return null;
	const stashed = target.getAttribute('data-tooltip-title');
	const label = target.getAttribute('aria-label');
	const hint = (stashed || target.getAttribute('title') || '').trim();
	const text = (hint || label || '').trim();
	if (!text || OBVIOUS.has(text.toLowerCase())) return null;
	// A control that already says it in words (a button reading "Play all") needs no second saying. A `title` is a hint
	// that was written to be shown, so that one is shown whatever the control reads.
	const visible = (target.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
	if (!hint && label && visible && (visible === text.toLowerCase() || visible.length > 2)) return null;
	// Words on the control are read as they are; only text that is cut short gets a tooltip (see cutTextAt), and only where it is.
	if (visible) return null;
	return { target, text };
}

/**
 * Tooltips for the buttons: rest the mouse on one for a moment and its name comes up. It reads the label each control
 * already has (for screen readers), so every button gets one without being touched, and it replaces the browser's own
 * slow, plain tooltip. Only for a mouse: a touch has nothing to rest on.
 */
export default function ButtonTooltips() {
	const [tip, setTip] = useState<{ text: string; rect: DOMRect } | null>(null);
	const ref = useRef<HTMLDivElement>(null);

	useEffect(() => {
		let timer = 0;
		let current: HTMLElement | null = null;
		// Every title from the pointer's element up is taken off, since the browser would show the nearest one it finds.
		let stashed: HTMLElement[] = [];
		const stash = (target: HTMLElement, from: Element | null) => {
			const chain = new Set<HTMLElement>([target]);
			for (let el = from as HTMLElement | null; el; el = el.parentElement) chain.add(el);
			for (const el of chain) {
				const title = el.getAttribute('title');
				if (title) {
					el.setAttribute('data-tooltip-title', title);
					el.removeAttribute('title');
					stashed.push(el);
				}
			}
		};
		const restore = () => {
			for (const el of stashed) {
				const title = el.getAttribute('data-tooltip-title');
				if (title && el.isConnected) {
					el.setAttribute('title', title);
					el.removeAttribute('data-tooltip-title');
				}
			}
			stashed = [];
		};
		const hide = () => {
			window.clearTimeout(timer);
			restore();
			current = null;
			setTip(null);
		};

		const over = (event: PointerEvent) => {
			if (event.pointerType !== 'mouse') return;
			const found = cutTextAt(event.target as Element | null) ?? labelOf(event.target as Element | null);
			if (!found) {
				// Nothing to add here, but the browser's own tooltip must not stand in for it: its titles come off until the next move.
				hide();
				stash(event.target as HTMLElement, event.target as Element | null);
				return;
			}
			if (found.target === current) return;
			hide();
			current = found.target;
			stash(found.target, event.target as Element | null);
			const target = found.target;
						timer = window.setTimeout(() => {
				// Gone, or the pointer has moved off while it waited.
				if (!target.isConnected || !target.matches(':hover')) {
					hide();
					return;
				}
				setTip({ text: found.text, rect: target.getBoundingClientRect() });
			}, DELAY);
		};
		const out = (event: PointerEvent) => {
			if (!current) return;
			const to = event.relatedTarget as Node | null;
			if (to && current.contains(to)) return;
			hide();
		};

		document.addEventListener('pointerover', over, true);
		document.addEventListener('pointerout', out, true);
		// Pressing, wheeling, typing or leaving the window all put it away (not scroll events: the app's own panels scroll by themselves).
		document.addEventListener('pointerdown', hide, true);
		document.addEventListener('keydown', hide, true);
		document.addEventListener('wheel', hide, { capture: true, passive: true });
		window.addEventListener('blur', hide);
		return () => {
			hide();
			document.removeEventListener('pointerover', over, true);
			document.removeEventListener('pointerout', out, true);
			document.removeEventListener('pointerdown', hide, true);
			document.removeEventListener('keydown', hide, true);
			document.removeEventListener('wheel', hide, true);
			window.removeEventListener('blur', hide);
		};
	}, []);

	// Placed once its size is known: above the button, or under it if there is no room, and kept inside the window.
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el || !tip) return;
		const gap = 8;
		const { width, height } = el.getBoundingClientRect();
		const above = tip.rect.top - height - gap >= 4;
		const top = above ? tip.rect.top - height - gap : tip.rect.bottom + gap;
		const left = Math.max(6, Math.min(window.innerWidth - width - 6, tip.rect.left + tip.rect.width / 2 - width / 2));
		el.style.top = `${top}px`;
		el.style.left = `${left}px`;
		el.style.opacity = '1';
		el.style.transform = 'none';
	}, [tip]);

	if (!tip) return null;
	return (
		<div
			ref={ref}
			role='tooltip'
			className='keep-blur'
			style={{
				position: 'fixed',
				top: 0,
				left: 0,
				// Above everything, menus and dialogs included.
				zIndex: 100000,
				pointerEvents: 'none',
				maxWidth: 260,
				padding: '5px 10px',
				borderRadius: 8,
				background: '#1c1c1ccc',
				border: '1px solid #FFFFFF1A',
				backdropFilter: 'blur(24px) saturate(1.3)',
				color: '#FFFFFF',
				fontSize: 13,
				fontWeight: 600,
				lineHeight: 1.3,
				boxShadow: '0 6px 20px #00000066',
				opacity: 0,
				transform: 'translateY(2px)',
				transition: 'opacity 0.12s ease-out, transform 0.12s ease-out'
			}}
		>
			{tip.text}
		</div>
	);
}
