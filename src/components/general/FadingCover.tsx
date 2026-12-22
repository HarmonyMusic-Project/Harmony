import { Box, Image } from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

const FADE = 0.4;

const variants = {
	hidden: { opacity: 0 },
	shown: (seconds: number) => ({
		opacity: 1,
		transition: { duration: seconds, ease: seconds > FADE ? ('easeInOut' as const) : ('easeOut' as const) }
	}),
	// Under the new one, and gone only once that covers it: fading both at once would let the background through.
	gone: (seconds: number) => ({ opacity: 0, transition: { duration: 0.15, delay: seconds } })
};

/**
 * A big cover filling its box. The next song's fades in over the last one, once it has loaded, so there is never a gap:
 * quickly for a plain change of song, and over `seconds` for a mix, where it dissolves as the songs do.
 */
export default function FadingCover({ src, seconds }: Readonly<{ src: string | null; seconds?: number }>) {
	const [shown, setShown] = useState({ src, seconds: FADE });
	// As it is when the picture changes: a mix ending doesn't change the pace of a dissolve under way.
	const pace = useRef(FADE);
	pace.current = seconds ?? FADE;

	useEffect(() => {
		let current = true;
		const wanted = pace.current;
		const show = () => current && setShown((last) => (last.src === src ? last : { src, seconds: wanted }));
		if (!src) {
			show();
			return;
		}
		const image = new window.Image();
		// As the lists do: Google's image hosts turn down some requests that say which page they come from.
		image.referrerPolicy = 'no-referrer';
		// One that can't be loaded still takes over: the last song's cover must not stay.
		image.onload = show;
		image.onerror = show;
		image.src = src;
		return () => {
			current = false;
		};
	}, [src]);

	return (
		<AnimatePresence initial={false} custom={shown.seconds}>
			<motion.div
				key={shown.src ?? 'none'}
				custom={shown.seconds}
				variants={variants}
				initial='hidden'
				animate='shown'
				exit='gone'
				style={{ position: 'absolute', inset: 0 }}
			>
				{shown.src ? (
					<Image
						src={shown.src}
						referrerPolicy='no-referrer'
						alt=''
						draggable={false}
						borderRadius='14px'
						boxShadow='0 8px 24px #00000040'
						objectFit='cover'
						w='100%'
						h='100%'
					/>
				) : (
					<Box w='100%' h='100%' borderRadius='14px' bg='whiteAlpha.200' />
				)}
			</motion.div>
		</AnimatePresence>
	);
}
