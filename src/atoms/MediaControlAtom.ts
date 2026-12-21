import { atom } from 'jotai';
import { selectAtom } from 'jotai/utils';
import type { MediaControls } from '../types/MediaControls';
import { loadPlayerPreferences, savePlayerPreferences } from '../util/playerPreferences';

export const defaultMediaControls: MediaControls = {
	// Half way for someone new; a volume they set is saved and kept from then on.
	volume: 0.5,
	isMuted: false,
	isPlaying: false,
	isLooping: false,
	isLoading: false,
	isBuffering: false,
	isSidePanelClosed: false
};

// In the browser the player starts with the volume it was left at. The server has none to read.
const controlsStateAtom = atom<MediaControls | null>(
	typeof window === 'undefined' ? null : { ...defaultMediaControls, ...loadPlayerPreferences() }
);

/** The player's controls. A change of volume or mute, from wherever it comes, is saved for next time. */
export const mediaControlsAtom = atom(
	(get) => get(controlsStateAtom),
	(get, set, update: MediaControls | null | ((previous: MediaControls | null) => MediaControls | null)) => {
		const previous = get(controlsStateAtom);
		const next = typeof update === 'function' ? update(previous) : update;
		set(controlsStateAtom, next);
		if (next && (next.volume !== previous?.volume || next.isMuted !== previous?.isMuted))
			savePlayerPreferences(next);
	}
);

// Single flags, for components that would otherwise re-render on every player change, such as each step of the volume.
export const isPlayingAtom = selectAtom(mediaControlsAtom, (controls) => !!controls?.isPlaying);
// Waiting for audio, either for a new song or in the middle of one.
export const isBusyAtom = selectAtom(mediaControlsAtom, (controls) => !!(controls?.isLoading || controls?.isBuffering));
export const volumeAtom = selectAtom(mediaControlsAtom, (controls) => controls?.volume ?? defaultMediaControls.volume);
export const mutedAtom = selectAtom(mediaControlsAtom, (controls) => !!controls?.isMuted);
export const isSidePanelClosedAtom = selectAtom(mediaControlsAtom, (controls) => !!controls?.isSidePanelClosed);
