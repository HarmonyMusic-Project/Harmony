'use client';

import { Button, Flex, Text } from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { openPageInDesktop, type SharedPage, sharedPageForDesktop } from '../../util/desktopHandoff';
import { floatingSurface } from '../../util/surface';

/**
 * Asks, on arriving by a link to a song, artist, album or playlist, whether to open it in the desktop app. It asks rather
 * than just trying, as a browser only opens another app for something that was pressed.
 */
export default function OpenInApp() {
	const [page, setPage] = useState<SharedPage | null>(null);

	// The address as the visit began: read once, after mounting (the static page can't know it).
	useEffect(() => {
		const shared = sharedPageForDesktop();
		if (!shared) return;
		try {
			if (sessionStorage.getItem(`harmony-open-in-app:${shared.id}`)) return;
		} catch {
			// Storage is off: it asks again on a reload, which is fine.
		}
		setPage(shared);
	}, []);

	const answer = () => {
		if (!page) return;
		try {
			sessionStorage.setItem(`harmony-open-in-app:${page.id}`, '1');
		} catch {
			// As above.
		}
		setPage(null);
	};

	return (
		<AnimatePresence>
			{page && (
				<motion.div
					role='dialog'
					aria-label='Open in the Harmony app'
					initial={{ opacity: 0, y: -8 }}
					animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0, y: -8 }}
					transition={{ duration: 0.2, ease: 'easeOut' }}
					style={{ position: 'fixed', top: '76px', left: 0, right: 0, zIndex: 1500, pointerEvents: 'none' }}
				>
					<Flex justify='center' px='12px'>
						<Flex {...floatingSurface} align='center' gap='14px' pl='18px' pr='10px' py='10px' pointerEvents='auto'>
							<Text fontWeight={600} fontSize='sm'>
								Open this {page.kind} in the Harmony app?
							</Text>
							<Flex gap='6px' flexShrink={0}>
								<Button size='sm' variant='ghost' borderRadius='full' onClick={answer}>
									Not now
								</Button>
								<Button
									size='sm'
									borderRadius='full'
									bg='white'
									color='black'
									_hover={{ bg: '#FFFFFFD9' }}
									_active={{ bg: '#FFFFFFBF' }}
									onClick={() => {
										openPageInDesktop(page);
										answer();
									}}
								>
									Open app
								</Button>
							</Flex>
						</Flex>
					</Flex>
				</motion.div>
			)}
		</AnimatePresence>
	);
}
