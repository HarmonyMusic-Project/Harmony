import { atom } from 'jotai';
import { selectAtom } from 'jotai/utils';
import type { MediaControls } from '../types/MediaControls';

export const mediaControlsAtom = atom<MediaControls | null>(null);

// Single flags, for components that would otherwise re-render on every player change, such as each step of the volume.
export const isPlayingAtom = selectAtom(mediaControlsAtom, (controls) => !!controls?.isPlaying);
// Waiting for audio, either for a new song or in the middle of one.
export const isBusyAtom = selectAtom(mediaControlsAtom, (controls) => !!(controls?.isLoading || controls?.isBuffering));
export const volumeAtom = selectAtom(mediaControlsAtom, (controls) => controls?.volume ?? 1);
export const mutedAtom = selectAtom(mediaControlsAtom, (controls) => !!controls?.isMuted);
export const isSidePanelClosedAtom = selectAtom(mediaControlsAtom, (controls) => !!controls?.isSidePanelClosed);

export const defaultMediaControls: MediaControls = {
	volume: 1,
	isMuted: false,
	isPlaying: false,
	isLooping: false,
	isLoading: false,
	isBuffering: false,
	isSidePanelClosed: false
};
