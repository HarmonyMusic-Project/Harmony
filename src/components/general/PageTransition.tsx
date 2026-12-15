'use client';

import { AnimatePresence, motion } from 'framer-motion';
import type { ReactNode } from 'react';

/**
 * Fades and slides between views (Home, search, an artist / album / playlist page). The outgoing view
 * leaves before the next one enters; `id` says which view this is, so only a real change animates.
 */
export default function PageTransition({ id, children }: Readonly<{ id: string; children: ReactNode }>) {
	return (
		<AnimatePresence mode='wait' initial={false}>
			<motion.div
				key={id}
				initial={{ opacity: 0, y: 14 }}
				animate={{ opacity: 1, y: 0 }}
				exit={{ opacity: 0, y: -8 }}
				transition={{ duration: 0.16, ease: 'easeOut' }}
				style={{ width: '100%', height: '100%', minWidth: 0, minHeight: 0 }}
			>
				{children}
			</motion.div>
		</AnimatePresence>
	);
}
