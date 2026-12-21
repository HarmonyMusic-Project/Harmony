'use client';

import { AnimatePresence, motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { viewEnter, viewHidden, viewLeave } from '../../util/motion';

/**
 * Half of the gap beside a page's content, on either side of its scrollbar. No less than the 10px by which card rows
 * reach past the content, or the page scrolls sideways.
 */
export const PAGE_GAP = '12px';

/**
 * Fades and slides between views (Home, search, an artist / album / playlist page). The outgoing view
 * leaves before the next one enters; `id` says which view this is, so only a real change animates.
 */
export default function PageTransition({ id, children }: Readonly<{ id: string; children: ReactNode }>) {
	return (
		<AnimatePresence mode='wait' initial={false}>
			<motion.div
				key={id}
				initial={viewHidden}
				animate={{ opacity: 1, y: 0 }}
				// Quicker out than in: until it has gone, nothing of what was clicked shows.
				exit={{ opacity: 0, y: -8, transition: viewLeave }}
				transition={viewEnter}
				// Top and bottom match the queue panel's, so the scrollbar runs exactly alongside it. The right is the room
				// outside that scrollbar. Each page leaves as much inside it (PAGE_GAP), so it sits centred.
				style={{ width: '100%', height: '100%', minWidth: 0, minHeight: 0, paddingRight: PAGE_GAP, paddingTop: '20px', paddingBottom: '10px' }}
			>
				{children}
			</motion.div>
		</AnimatePresence>
	);
}
