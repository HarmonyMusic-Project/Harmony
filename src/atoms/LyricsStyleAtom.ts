import { atom } from 'jotai';
import { atomWithStorage } from 'jotai/utils';

export const LYRIC_STYLES = [
	{ id: 'list', label: 'List', hint: 'All the lines, scrolling along' },
	{ id: 'karaoke', label: 'Karaoke', hint: 'The line being sung big, filling as it goes' },
	{ id: 'focus', label: 'Focus', hint: 'The line being sung in focus, the rest faded around it' },
	{ id: 'words', label: 'Word by word', hint: 'Big words that light up as they are sung' }
] as const;

export type LyricStyle = (typeof LYRIC_STYLES)[number]['id'];

/** How the lyrics are shown, kept between visits. */
export const lyricsStyleAtom = atomWithStorage<LyricStyle>('harmony.lyrics.style', 'list');

export const LYRIC_SIZES = [
	{ id: 0.85, label: 'Small' },
	{ id: 1, label: 'Medium' },
	{ id: 1.25, label: 'Large' }
] as const;

/** How big the lyrics are, as a multiple of the usual. */
export const lyricsSizeAtom = atomWithStorage<number>('harmony.lyrics.size', 1);

export type LyricAlign = 'left' | 'center';

/** Where the lines sit, for the styles that show a few at a time. */
export const lyricsAlignAtom = atomWithStorage<LyricAlign>('harmony.lyrics.align', 'left');

/** Whether the list lights up a box behind the line being sung. */
export const lyricsHighlightAtom = atomWithStorage<boolean>('harmony.lyrics.highlight', true);

/** Whether the full screen player is showing. Each listener chooses for themselves. */
export const fullscreenPlayerAtom = atom(false);
