import { Text } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { useAtomValue } from 'jotai';
import { memo, useRef } from 'react';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import type { Word } from '../../util/api';

const fill = keyframes`from { background-position: 100% 0; } to { background-position: 0% 0; }`;

/**
 * The line being sung, each word filling as it is sung. The fill is a CSS animation so it stays smooth between
 * the player's few time updates a second; it is only restarted when playback really jumps, pauses or resumes.
 */
/**
 * Where in the song the line's animations count from: the time the player reported last, kept until playback really
 * jumps, pauses or resumes (and `run` changes, which restarts them).
 */
export function useLineClock(isPlaying: boolean) {
	const seconds = useAtomValue(currentSecondsAtom);
	const sync = useRef({ seconds, at: performance.now(), isPlaying, run: 0 });

	const { current } = sync;
	const expected = current.seconds + (current.isPlaying ? (performance.now() - current.at) / 1000 : 0);
	if (current.isPlaying !== isPlaying || Math.abs(seconds - expected) > 0.35) {
		sync.current = { seconds, at: performance.now(), isPlaying, run: current.run + 1 };
	}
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
		<Text fontSize={fontSize} fontWeight='bold' whiteSpace='pre-wrap' wordBreak='break-word' position='relative' textAlign={textAlign}>
			{words.map(([start, end, text], i) => (
				<Text
					as='span'
					key={`${run}-${i}`}
					color='transparent'
					backgroundImage='linear-gradient(90deg, #FFFFFF 50%, #FFFFFF55 50%)'
					backgroundSize='200% 100%'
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
