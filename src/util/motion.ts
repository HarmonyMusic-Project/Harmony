/**
 * How things move, in one place, so everything in the app moves alike: quick to answer and soft to settle. Arriving takes
 * longer than leaving, since what leaves is only in the way of what was asked for.
 */
export const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const EASE_OUT_CSS = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** For what the system's "reduce motion" setting turns off. Scripted motion follows it by itself (MotionConfig, in the layout). */
export const MOTION_OK = '@media (prefers-reduced-motion: no-preference)';
export const REDUCED_MOTION = '@media (prefers-reduced-motion: reduce)';

/** Views that take each other's place (pages, the video, the visualizer): the old one lifts away, the new one rises in. */
const VIEW_LEAVE = 0.12;
export const viewHidden = { opacity: 0, y: 12 };
export const viewEnter = { duration: 0.32, ease: EASE_OUT };
/** For a view that isn't held back by the one before it: it waits out the leaving itself. */
export const viewEnterAfter = { ...viewEnter, delay: VIEW_LEAVE };
export const viewLeave = { duration: VIEW_LEAVE, ease: 'easeOut' } as const;

/** Menus grow a little out of the point they were opened at. `motionProps` of a Chakra MenuList. */
export const MENU_LEAVE_MS = 120;
export const menuMotion = {
	variants: {
		enter: { visibility: 'visible', opacity: 1, scale: 1, transition: { duration: 0.2, ease: EASE_OUT } },
		exit: {
			opacity: 0,
			scale: 0.97,
			transition: { duration: MENU_LEAVE_MS / 1000, ease: 'easeOut' },
			transitionEnd: { visibility: 'hidden' }
		}
	}
} as const;
/** The same for a menu that is mounted already open, which would otherwise be there at once. */
export const contextMenuMotion = { ...menuMotion, initial: { opacity: 0, scale: 0.94 } } as const;

/** A card gives a little when pressed, but not when the press is on a button or link inside it. */
export const pressable = {
	[MOTION_OK]: {
		transition: `background 0.2s, transform 0.25s ${EASE_OUT_CSS}`,
		'&:active:not(:has(button:active, [role=link]:active))': { transform: 'scale(0.975)' }
	}
};

/** For the layer over a cover that shows on hover: its play icon grows into place as the layer fades in. */
export const playReveal = {
	[MOTION_OK]: {
		'& > svg': { transform: 'scale(0.75)', transition: `transform 0.3s ${EASE_OUT_CSS}` },
		'[role=group]:hover & > svg, [role=group]:focus-visible & > svg': { transform: 'none' }
	}
};
