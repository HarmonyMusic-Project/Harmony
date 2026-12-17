import { useSetAtom } from 'jotai';
import { useCallback } from 'react';
import { type MenuEntity, entityMenuAtom } from '../atoms/EntityMenuAtom';

/** Opens the context menu of an album, playlist or artist (right click, long press or the menu key). */
export function useEntityMenu() {
	const set = useSetAtom(entityMenuAtom);
	return useCallback(
		(event: React.MouseEvent, entity: MenuEntity | null | undefined) => {
			if (!entity?.id) return;
			event.preventDefault();
			event.stopPropagation();
			set({ x: event.clientX, y: event.clientY, ...entity });
		},
		[set]
	);
}
