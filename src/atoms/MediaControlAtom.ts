import { atom } from 'jotai';
import { selectAtom } from 'jotai/utils';
import type { MediaControls } from '../types/MediaControls';

export const mediaControlsAtom = atom<MediaControls | null>(null);

// Single flags, for components that would otherwise re-render on every player change, such as each step of the volume.
export const isPlayingAtom = selectAtom(mediaControlsAtom, (controls) => !!controls?.isPlaying);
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
