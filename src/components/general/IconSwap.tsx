import { Box } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { type ReactNode, useRef } from 'react';
import { EASE_OUT_CSS, REDUCED_MOTION } from '../../util/motion';

const pop = keyframes`from { opacity: 0; transform: scale(0.6); } to { opacity: 1; transform: none; }`;

/** An icon that stands for a state (play or pause, liked or not): the new one pops in when `name` changes, not when first drawn. */
export default function IconSwap({ name, children }: Readonly<{ name: string; children: ReactNode }>) {
	const first = useRef(name);
	const changed = useRef(false);
	if (name !== first.current) changed.current = true;

	return (
		<Box
			key={name}
			as='span'
			display='inline-flex'
			aria-hidden
			animation={changed.current ? `${pop} 0.25s ${EASE_OUT_CSS}` : undefined}
			sx={{ [REDUCED_MOTION]: { animation: 'none' } }}
		>
			{children}
		</Box>
	);
}
