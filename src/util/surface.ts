/**
 * The look of things that float over the app (messages, the session menu): the frosted, rounded surface of the
 * panels, with the same faint tint.
 */
export const floatingSurface = {
	bg: '#FFFFFF14',
	color: '#FFFFFF',
	// The strong blur, more than the colour, is what keeps the text readable.
	backdropFilter: 'blur(32px) saturate(1.3)',
	borderRadius: '10px',
	border: 'none',
	boxShadow: '0 12px 32px #00000080'
} as const;

/**
 * The look of the menus that open over the app (the right-click menus, the share and account menus, the player's 3-dots
 * menu): a dark, blurred glass. Used with the `keep-blur` class, so the blur stays where the page's other blurs are off.
 */
export const menuSurface = {
	className: 'keep-blur',
	bg: '#1c1c1c99',
	color: '#FFFFFF',
	backdropFilter: 'blur(24px) saturate(1.3)',
	borderColor: '#FFFFFF1A'
} as const;
