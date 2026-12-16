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
