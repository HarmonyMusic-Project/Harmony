import { Box } from '@chakra-ui/react';

/**
 * One copy of the filter below for the whole page. Its blur repeats the cover's own edge pixels instead of fading to
 * nothing there, so the dimmed cover keeps clean edges without being enlarged to hide them.
 */
export function CoverFilters() {
	return (
		<svg width='0' height='0' aria-hidden style={{ position: 'absolute', pointerEvents: 'none' }}>
			<filter id='harmony-cover-blur' x='0' y='0' width='100%' height='100%' colorInterpolationFilters='sRGB'>
				<feGaussianBlur stdDeviation='1.5' edgeMode='duplicate' />
			</filter>
		</svg>
	);
}

/**
 * A blurred and dimmed copy of a cover that fades in over it (inside a box that is `position: relative` with `coverBox`
 * on it). Fading a copy rather than filtering the cover itself is what lets it ease in and out: a filter that points
 * at the SVG above can't be animated.
 */
export default function BlurredCover({ src, on }: Readonly<{ src: string; on: boolean }>) {
	return (
		<Box
			as='img'
			src={src}
			alt=''
			aria-hidden
			referrerPolicy='no-referrer'
			position='absolute'
			inset={0}
			w='100%'
			h='100%'
			pointerEvents='none'
			opacity={on ? 1 : 0}
			transition='opacity 0.3s ease'
			style={{ objectFit: 'cover', filter: 'url(#harmony-cover-blur) brightness(0.55)' }}
		/>
	);
}
