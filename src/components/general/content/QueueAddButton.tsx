import { IconButton } from '@chakra-ui/react';
import { atom, useAtomValue } from 'jotai';
import { useMemo } from 'react';
import { MdPlaylistAdd, MdPlaylistAddCheck } from 'react-icons/md';
import { currentPlaylistAtom } from '../../../atoms/CurrentPlaylistAtom';
import { canQueueAtom } from '../AppFlow';
import { useQueueActions } from '../../../hooks/useQueueActions';
import type { ShelfItem } from '../../../util/api';
import { shelfSong } from '../../../util/shelfSong';
import IconSwap from '../IconSwap';

/** Adds a song to the queue without playing it. Shows on hover (always on touch screens) in a row or card. */
export default function QueueAddButton({ item, ...rest }: Readonly<{ item: ShelfItem } & Record<string, unknown>>) {
	const { addMedia } = useQueueActions();
	const id = item.videoId ?? item.id;
	const queuedAtom = useMemo(() => atom((get) => !!get(currentPlaylistAtom)[id]), [id]);
	const queued = useAtomValue(queuedAtom);
	const canQueue = useAtomValue(canQueueAtom);
	if (!canQueue) return null;

	return (
		<IconButton
			size='sm'
			variant='ghost'
			flexShrink={0}
			aria-label={queued ? 'In the queue' : 'Add to queue'}
			title={queued ? 'In the queue' : 'Add to queue'}
			isDisabled={queued}
			icon={<IconSwap name={queued ? 'queued' : 'add'}>{queued ? <MdPlaylistAddCheck fontSize='22px' /> : <MdPlaylistAdd fontSize='22px' />}</IconSwap>}
			opacity={{ base: 1, md: queued ? 0.6 : 0 }}
			_groupHover={{ opacity: 1 }}
			_groupFocusVisible={{ opacity: 1 }}
			_focusVisible={{ opacity: 1 }}
			onClick={(e) => {
				e.stopPropagation();
				addMedia([shelfSong(item)]);
			}}
			onKeyDown={(e) => e.stopPropagation()}
			{...rest}
		/>
	);
}
