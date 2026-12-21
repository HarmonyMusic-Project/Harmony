import { Text } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { useStore } from 'jotai';
import { memo, useEffect, useRef, useState } from 'react';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import type { Word } from '../../util/api';

// The fill slides across a soft edge.
const fill = keyframes`from { background-position: 100% 0; } to { background-position: 0% 0; }`;

/**
 * The line being sung, each word filling as it is sung. The fill is a CSS animation so it stays smooth between
 * the player's few time updates a second; it is only restarted when playback really jumps, pauses or resumes.
 */
/**
 * Where in the song the line's animations count from: the time the player reported last, kept until playback really
 * jumps, pauses or resumes (and `run` changes, which restarts them). Only then does the line draw again: the ticks in
 * between, several a second, change nothing.
 */
export function useLineClock(isPlaying: boolean) {
	const store = useStore();
	const [, redraw] = useState(0);
	const sync = useRef({ seconds: 0, at: 0, isPlaying, run: -1 });

	const jumped = () => {
		const { seconds, at, isPlaying: wasPlaying } = sync.current;
		const expected = seconds + (wasPlaying ? (performance.now() - at) / 1000 : 0);
		return Math.abs(store.get(currentSecondsAtom) - expected) > 0.35;
	};
	if (sync.current.run < 0 || sync.current.isPlaying !== isPlaying || jumped()) {
		sync.current = { seconds: store.get(currentSecondsAtom), at: performance.now(), isPlaying, run: sync.current.run + 1 };
	}

	useEffect(() => {
		const check = () => {
			if (jumped()) redraw((n) => n + 1);
		};
		return store.sub(currentSecondsAtom, check);
	}, [store]);

	return { from: sync.current.seconds, run: sync.current.run };
}

export default memo(function SungWords({
	words,
	isPlaying,
	fontSize = '18px',
	textAlign
}: Readonly<{ words: Word[]; isPlaying: boolean; fontSize?: string; textAlign?: 'left' | 'center' }>) {
	const { from, run } = useLineClock(isPlaying);

	return (
		<Text fontSize={fontSize} fontWeight='800' whiteSpace='pre-wrap' wordBreak='break-word' position='relative' textAlign={textAlign}>
			{words.map(([start, end, text], i) => (
				<Text
					as='span'
					key={`${run}-${i}`}
					color='transparent'
					// The lit part ends in a soft edge 1.4em wide (about three letters), whatever the word's length. The image is two words
					// plus the edge wide, so at both ends the edge lies outside the word: it starts fully unlit and ends fully lit.
					backgroundImage='linear-gradient(90deg, #FFFFFF calc(50% - 0.7em), #FFFFFF66 calc(50% + 0.7em))'
					backgroundSize='calc(200% + 1.4em) 100%'
					backgroundPosition='100% 0'
					backgroundClip='text'
					sx={{
						WebkitBackgroundClip: 'text',
						animation: `${fill} ${Math.max(end - start, 0.05)}s linear ${start - from}s forwards`,
						animationPlayState: isPlaying ? 'running' : 'paused'
					}}
				>
					{text}
				</Text>
			))}
		</Text>
	);
});
