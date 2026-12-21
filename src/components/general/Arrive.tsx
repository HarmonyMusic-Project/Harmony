import { Box } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import type { ReactNode } from 'react';
import { EASE_OUT_CSS, REDUCED_MOTION } from '../../util/motion';

// The arrival Chakra's SlideFade gives (fading in while sliding up 8px), softer at the end, as a CSS animation.
// SlideFade runs each one in JavaScript, on the page's main thread: a list of a hundred rows had a hundred of them going at
// once while it was being drawn. This runs on the compositor and costs the page nothing.
const arrive = keyframes`from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; }`;

/** What `<SlideFade in delay={...}>` does, for the rows of a list. */
export default function Arrive({ delay = 0, children }: Readonly<{ delay?: number; children: ReactNode }>) {
	return (
		<Box
			className='chakra-offset-slide'
			// Backwards, so the row waits out its delay invisible, where it will arrive from.
			animation={`${arrive} 0.36s ${EASE_OUT_CSS} ${delay}s backwards`}
			sx={{ [REDUCED_MOTION]: { animation: 'none' } }}
		>
			{children}
		</Box>
	);
}
