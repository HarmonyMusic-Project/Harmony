import { Box } from '@chakra-ui/react';
import { useIsPresent, usePresence } from 'framer-motion';
import { useAtomValue, useStore } from 'jotai';
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { currentMixAtom, handoverAtom } from '../../atoms/ShownSongAtom';
import { HANDED_OVER } from '../../hooks/useShownSong';
import { mixLive } from '../../util/mixLive';
import { EASE_OUT_CSS } from '../../util/motion';

/** On every line of the lyrics, whatever their style; the one being sung is also marked `data-now`. */
const LINES = '[data-lyric-line]';
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The lines on screen, from the one being sung (or the middle) outwards. */
function linesInView(box: HTMLElement) {
	const frame = box.getBoundingClientRect();
	const lines = [...box.querySelectorAll<HTMLElement>(LINES)].flatMap((line) => {
		const { top, bottom } = line.getBoundingClientRect();
		return bottom > frame.top && top < frame.bottom
			? [{ line, y: (top + bottom) / 2, now: line.hasAttribute('data-now') }]
			: [];
	});
	const centre = lines.find(({ now }) => now)?.y ?? frame.top + frame.height / 2;
	return lines.sort((a, b) => Math.abs(a.y - centre) - Math.abs(b.y - centre));
}

/**
 * One song's lyrics, coming and going inside an AnimatePresence. Ordinarily they fade. In a mix the lines around the one
 * being sung melt away as the song does; then that one drifts up and dissolves, and the coming song's lines rise into
 * focus one after the other.
 */
export default function LyricsSwap({
	songId,
	arrives,
	children
}: Readonly<{ songId?: string; arrives: boolean; children: ReactNode }>) {
	const box = useRef<HTMLDivElement>(null);
	const store = useStore();
	const [, remove] = usePresence();
	const isPresent = useIsPresent();
	const going = useAtomValue(currentMixAtom)?.from.id === songId;

	// How far the song has gone, for the lines around the one being sung.
	useEffect(() => {
		const element = box.current;
		if (!element || !going || !isPresent || reduced()) return;
		let begun = false;
		const timer = setInterval(() => {
			// As in useShownSong: what the last mix left there doesn't count.
			if (mixLive.gone < HANDED_OVER) begun = true;
			if (!begun) return;
			element.dataset['melting'] = '';
			element.style.setProperty('--lyrics-left', String(Math.max(0, 1 - mixLive.gone / HANDED_OVER)));
		}, 80);
		return () => {
			clearInterval(timer);
			// If the mix is called off they come back; on their way out they stay as they are.
			if (store.get(handoverAtom)?.from !== songId) delete element.dataset['melting'];
		};
	}, [going, isPresent, songId, store]);

	useLayoutEffect(() => {
		const element = box.current;
		if (!element || !isPresent || !arrives) return;
		const mixed = store.get(handoverAtom)?.to === songId && !reduced();
		const animations = mixed
			? linesInView(element).map(({ line }, i) =>
					line.animate([{ opacity: 0, translate: '0 64px', scale: '0.94', filter: 'blur(12px)' }, {}], {
						duration: 950,
						delay: 180 + Math.min(i, 12) * 70,
						easing: EASE_OUT_CSS,
						fill: 'backwards'
					})
				)
			: [];
		if (animations.length === 0)
			animations.push(element.animate([{ opacity: 0 }, {}], { duration: 350, easing: 'ease-out' }));
		return () => {
			for (const animation of animations) animation.cancel();
		};
	}, []);

	useLayoutEffect(() => {
		const element = box.current;
		if (isPresent || !remove) return;
		if (!element) {
			remove();
			return;
		}
		const mixed = store.get(handoverAtom)?.from === songId && !reduced();
		const animations: Animation[] = [];
		if (mixed) {
			for (const { line, now } of linesInView(element)) {
				animations.push(
					line.animate(
						now
							? [{}, { opacity: 0, translate: '0 -90px', scale: '1.06', filter: 'blur(16px)' }]
							: [{}, { opacity: 0, translate: '0 -36px' }],
						{ duration: now ? 750 : 300, easing: 'cubic-bezier(0.4, 0, 0.7, 0.4)', fill: 'forwards' }
					)
				);
			}
		}
		if (animations.length === 0)
			animations.push(
				element.animate([{}, { opacity: 0 }], { duration: 180, easing: 'ease-in', fill: 'forwards' })
			);
		// By the clock rather than by the animations: those stand still in a window that isn't drawn.
		const timer = setTimeout(remove, mixed ? 760 : 185);
		return () => {
			clearTimeout(timer);
			for (const animation of animations) animation.cancel();
		};
	}, [isPresent]);

	return (
		<Box
			ref={box}
			position='absolute'
			inset={0}
			pointerEvents={isPresent ? undefined : 'none'}
			aria-hidden={!isPresent}
			sx={{
				[`&[data-melting] ${LINES}:not([data-now])`]: {
					filter: 'opacity(var(--lyrics-left, 1))',
					transition: 'filter 0.15s linear'
				}
			}}
		>
			{children}
		</Box>
	);
}
