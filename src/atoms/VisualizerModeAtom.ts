import { atomWithStorage } from 'jotai/utils';

/** Whether the visualizer shows in the main area, in place of the pages. Each listener chooses for themselves, kept between visits. */
export const visualizerModeAtom = atomWithStorage<boolean>('harmony.visualizer-mode', false);

/** Which look the visualizer has ('auto' goes through them all), kept between visits. */
export const visualizerStyleAtom = atomWithStorage<string>('harmony.visualizer', 'ring');

/** What was chosen for each look's options, by look and then by option, kept between visits. */
export const visualizerOptionsAtom = atomWithStorage<Record<string, Record<string, unknown>>>('harmony.visualizer.options', {});
