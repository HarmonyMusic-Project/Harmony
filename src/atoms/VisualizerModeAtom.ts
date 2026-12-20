import { atomWithStorage } from 'jotai/utils';
import { BETA_FLAG_KEY, readBetaFlag } from '../features/visualizer-beta/core/featureFlags';

/** Whether the visualizer shows in the main area, in place of the pages. Each listener chooses for themselves, kept between visits. */
export const visualizerModeAtom = atomWithStorage<boolean>('harmony.visualizer-mode', false);

/** Which look the visualizer has ('auto' goes through them all), kept between visits. */
export const visualizerStyleAtom = atomWithStorage<string>('harmony.visualizer', 'ring');

/** What was chosen for each look's options, by look and then by option, kept between visits. */
export const visualizerOptionsAtom = atomWithStorage<Record<string, Record<string, unknown>>>('harmony.visualizer.options', {});

/** Whether the Visualizer BETA may be offered. Off unless the build or this browser turns it on. */
export const visualizerBetaEnabledAtom = atomWithStorage<boolean>(BETA_FLAG_KEY, readBetaFlag());

/** The style id the BETA is kept under. It is not a look, so Auto never goes to it. */
export const BETA_STYLE = 'beta';
