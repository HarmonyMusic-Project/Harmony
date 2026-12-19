'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** How long the pointer rests on a button before its tooltip comes up (ms). */
const DELAY = 550;
/** Once one has shown, the next one in reach comes up sooner, as in a toolbar. */
const QUICK = 120;
/** How long after one has gone the next still counts as being in the same stretch (ms). */
const LINGER = 600;

/** Buttons everyone already knows by sight: the player's controls and the X that closes things. */
const OBVIOUS = new Set(['play', 'pause', 'previous', 'next', 'close']);

/** What an element says about itself, when it is a control worth a tooltip. */
function labelOf(element: Element | null): { target: HTMLElement; text: string } | null {
	const target = element?.closest<HTMLElement>('button, [role=button], [role=tab], a[aria-label], [title]') ?? null;
	if (!target || target.hasAttribute('data-no-tooltip')) return null;
	// Sliders and text boxes name themselves; the pointer is busy moving or typing there.
	const role = target.getAttribute('role');
	if (role === 'slider' || role === 'textbox' || role === 'combobox' || role === 'listbox' || role === 'menu') return null;
	if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return null;
	const stashed = target.getAttribute('data-tooltip-title');
	const label = target.getAttribute('aria-label');
	const text = (label || stashed || target.getAttribute('title') || '').trim();
	if (!text || OBVIOUS.has(text.toLowerCase())) return null;
	// A control that already says it in words (a button reading "Play all") needs no second saying. A `title` is a hint
	// that was written to be shown, so that one is shown whatever the control reads.
	const visible = (target.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
	if (label && visible && (visible === text.toLowerCase() || visible.length > 2)) return null;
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
		let lastShownAt = 0;
		// The native `title` is taken off while the pointer is over the element, and put back after, or both would show.
		const stash = (target: HTMLElement) => {
			const title = target.getAttribute('title');
			if (title) {
				target.setAttribute('data-tooltip-title', title);
				target.removeAttribute('title');
			}
		};
		const restore = (target: HTMLElement | null) => {
			const title = target?.getAttribute('data-tooltip-title');
			if (target && title) {
				target.setAttribute('title', title);
				target.removeAttribute('data-tooltip-title');
			}
		};
		const hide = () => {
			window.clearTimeout(timer);
			restore(current);
			current = null;
			setTip((shown) => {
				if (shown) lastShownAt = Date.now();
				return null;
			});
		};

		const over = (event: PointerEvent) => {
			if (event.pointerType !== 'mouse') return;
			const found = labelOf(event.target as Element | null);
			if (!found) {
				if (current) hide();
				return;
			}
			if (found.target === current) return;
			hide();
			current = found.target;
			stash(found.target);
			const target = found.target;
			const wait = Date.now() - lastShownAt < LINGER ? QUICK : DELAY;
			timer = window.setTimeout(() => {
				// Gone, or the pointer has moved off while it waited.
				if (!target.isConnected || !target.matches(':hover')) {
					hide();
					return;
				}
				setTip({ text: found.text, rect: target.getBoundingClientRect() });
			}, wait);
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
