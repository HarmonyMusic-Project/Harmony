/**
 * What the volume slider stands for. The sound's level is the slider's position squared: ears hear loudness on a curve, so
 * with the level following the slider in a straight line, the bottom of it changed everything and the top hardly anything.
 * The slider (and what is saved, and the hotkeys' steps) are positions from 0 to 1; only the player turns one into a level.
 */
export const levelOf = (position: number): number => {
	if (!(position > 0)) return 0;
	return Math.min(1, position * position);
};
