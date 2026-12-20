import type { AuthorizedAudio, SessionStatus } from './types';

/** The short text under the canvas for each status. */
export const STATUS_TEXT: Readonly<Record<SessionStatus, string>> = {
	idle: 'Visualizer BETA: waiting for audio data',
	reactive: 'Visualizer BETA: following the sound live',
	analyzing: 'Visualizer BETA: analyzing the song',
	partial: 'Visualizer BETA: part of the song analyzed',
	ready: 'Visualizer BETA: song analyzed',
	unavailable: 'Visualizer BETA: not available for this audio',
	error: 'Visualizer BETA: something went wrong'
};

/**
 * The status from what is known. `null` audio means nothing is connected yet: that is `idle`, not a claim of movement.
 * Analysis progress is not known here, so `analyzing`/`partial`/`ready` are only reached through `analysis`.
 */
export function deriveStatus(input: {
	audio: AuthorizedAudio | null;
	failed: boolean;
	analysis?: 'running' | 'partial' | 'done';
}): SessionStatus {
	if (input.failed) return 'error';
	if (!input.audio) return 'idle';
	if (input.audio.kind === 'unavailable') return 'unavailable';
	if (input.analysis === 'running') return 'analyzing';
	if (input.analysis === 'partial') return 'partial';
	if (input.analysis === 'done') return 'ready';
	return input.audio.kind === 'live-only' ? 'reactive' : 'idle';
}
