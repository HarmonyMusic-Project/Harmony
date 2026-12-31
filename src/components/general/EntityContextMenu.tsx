import { Box, Menu, MenuButton, MenuItem, MenuList, Portal, Text } from '@chakra-ui/react';
import { useAtom, useAtomValue } from 'jotai';
import { useState } from 'react';
import { MdContentCopy, MdOpenInNew, MdPlayArrow, MdPlaylistAdd, MdShuffle } from 'react-icons/md';
import { entityMenuAtom } from '../../atoms/EntityMenuAtom';
import { useNav } from '../../hooks/useNav';
import { useQueueActions } from '../../hooks/useQueueActions';
import { copyText } from '../../util/sessionLink';
import { entityTracks, entityUrl } from '../../util/entityTracks';
import { useLingering } from '../../hooks/useLingering';
import { MENU_LEAVE_MS, contextMenuMotion } from '../../util/motion';
import { canControlAtom, canQueueAtom } from './AppFlow';
import Freeze from './Freeze';
import { menuSurface } from '../../util/surface';

const item = { bg: 'transparent', _hover: { bg: '#FFFFFF14' }, _focus: { bg: '#FFFFFF14' } } as const;

/** The menu of an album, playlist or artist: open it, play or shuffle it, queue it, copy its link. */
export default function EntityContextMenu() {
	const [open, setOpen] = useAtom(entityMenuAtom);
	// What it was opened on stays a moment after closing, for the menu to fade out with.
	const shown = useLingering(open, MENU_LEAVE_MS + 30);
	// Playing it replaces what the session hears; queueing it only adds to it.
	const canControl = useAtomValue(canControlAtom);
	const canQueue = useAtomValue(canQueueAtom);
	const { playMedia, addMedia } = useQueueActions();
	const { openAlbum, openArtist, openPlaylist } = useNav();
	// Shown in the menu, which stays open, when the songs of what it was opened on can't be loaded.
	const [problem, setProblem] = useState(false);

	if (!shown) return null;
	const { x, y, ...entity } = shown;
	const close = () => setOpen(null);

	const withTracks = async (use: (songs: Awaited<ReturnType<typeof entityTracks>>) => void) => {
		setProblem(false);
		const songs = await entityTracks(entity);
		if (songs.length === 0) {
			setProblem(true);
			return;
		}
		use(songs);
		close();
	};

	const openIt = () =>
		entity.type === 'ARTIST' ? openArtist(entity.id) : entity.type === 'ALBUM' ? openAlbum(entity.id) : openPlaylist(entity.id);

	return (
		<Menu key={`${x}-${y}-${entity.id}`} isOpen={!!open} onClose={close} placement='bottom-start' strategy='fixed' isLazy>
			<MenuButton as={Box} position='fixed' left={`${x}px`} top={`${y}px`} w='1px' h='1px' pointerEvents='none' aria-hidden />
			<Portal>
				<MenuList {...menuSurface} motionProps={contextMenuMotion} minW='220px' zIndex={30} pointerEvents={open ? undefined : 'none'}>
				<Freeze frozen={!open}>
					<MenuItem {...item} icon={<MdOpenInNew fontSize='20px' />} onClick={openIt}>
						Open {entity.type === 'ARTIST' ? 'artist' : entity.type === 'ALBUM' ? 'album' : 'playlist'}
					</MenuItem>
					{canControl && (
						<>
							<MenuItem {...item} icon={<MdPlayArrow fontSize='20px' />} closeOnSelect={false} onClick={() => void withTracks((songs) => playMedia(songs))}>
								Play
							</MenuItem>
							<MenuItem
								{...item}
								icon={<MdShuffle fontSize='20px' />}
								closeOnSelect={false}
								onClick={() => void withTracks((songs) => playMedia(songs, { shuffle: true }))}
							>
								Shuffle
							</MenuItem>
						</>
					)}
					{canQueue && (
						<MenuItem
							{...item}
							icon={<MdPlaylistAdd fontSize='20px' />}
							closeOnSelect={false}
							onClick={() =>
								void withTracks((songs) => {
									addMedia(songs);
								})
							}
						>
							Add to queue
						</MenuItem>
					)}
					{problem && (
						<Text role='alert' px='12px' py='6px' fontSize='sm' color='red.300'>
							Couldn't load its songs. Try again.
						</Text>
					)}
					<MenuItem {...item} icon={<MdContentCopy fontSize='18px' />} onClick={() => void copyText(entityUrl(entity))}>
						Copy link
					</MenuItem>
				</Freeze>
				</MenuList>
			</Portal>
		</Menu>
	);
}
