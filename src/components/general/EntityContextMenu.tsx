import { Box, Menu, MenuButton, MenuItem, MenuList, Portal, useToast } from '@chakra-ui/react';
import { useAtom, useAtomValue } from 'jotai';
import { MdContentCopy, MdOpenInNew, MdPlayArrow, MdPlaylistAdd, MdShuffle } from 'react-icons/md';
import { entityMenuAtom } from '../../atoms/EntityMenuAtom';
import { useNav } from '../../hooks/useNav';
import { useQueueActions } from '../../hooks/useQueueActions';
import { copyText } from '../../util/sessionLink';
import { entityTracks, entityUrl } from '../../util/entityTracks';
import { isHostAtom } from './AppFlow';

const item = { bg: 'transparent', _hover: { bg: '#FFFFFF14' }, _focus: { bg: '#FFFFFF14' } } as const;

/** The menu of an album, playlist or artist: open it, play or shuffle it, queue it, copy its link. */
export default function EntityContextMenu() {
	const [open, setOpen] = useAtom(entityMenuAtom);
	const isHost = useAtomValue(isHostAtom);
	const { playMedia, addMedia } = useQueueActions();
	const { openAlbum, openArtist, openPlaylist } = useNav();
	const toast = useToast();

	if (!open) return null;
	const { x, y, ...entity } = open;
	const close = () => setOpen(null);

	const withTracks = async (use: (songs: Awaited<ReturnType<typeof entityTracks>>) => void) => {
		const songs = await entityTracks(entity);
		if (songs.length === 0) {
			toast({ status: 'error', variant: 'subtle', position: 'top', title: "Couldn't load its songs" });
			return;
		}
		use(songs);
	};

	const openIt = () =>
		entity.type === 'ARTIST' ? openArtist(entity.id) : entity.type === 'ALBUM' ? openAlbum(entity.id) : openPlaylist(entity.id);

	return (
		<Menu key={`${x}-${y}-${entity.id}`} isOpen onClose={close} placement='bottom-start' strategy='fixed' isLazy>
			<MenuButton as={Box} position='fixed' left={`${x}px`} top={`${y}px`} w='1px' h='1px' pointerEvents='none' aria-hidden />
			<Portal>
				<MenuList className='keep-blur' bg='#1c1c1c99'
					backdropFilter='blur(24px) saturate(1.3)' color='#fff' borderColor='#FFFFFF1A' minW='220px' zIndex={30}>
					<MenuItem {...item} icon={<MdOpenInNew fontSize='20px' />} onClick={openIt}>
						Open {entity.type === 'ARTIST' ? 'artist' : entity.type === 'ALBUM' ? 'album' : 'playlist'}
					</MenuItem>
					{isHost && (
						<>
							<MenuItem {...item} icon={<MdPlayArrow fontSize='20px' />} onClick={() => void withTracks((songs) => playMedia(songs))}>
								Play
							</MenuItem>
							<MenuItem
								{...item}
								icon={<MdShuffle fontSize='20px' />}
								onClick={() => void withTracks((songs) => playMedia(songs, { shuffle: true }))}
							>
								Shuffle
							</MenuItem>
						</>
					)}
					<MenuItem
						{...item}
						icon={<MdPlaylistAdd fontSize='20px' />}
						onClick={() =>
							void withTracks((songs) => {
								const added = addMedia(songs);
								toast({
									status: 'success',
									variant: 'subtle',
									position: 'top',
									title: added > 0 ? `Added ${added} song${added === 1 ? '' : 's'} to the queue` : 'Already in the queue'
								});
							})
						}
					>
						Add to queue
					</MenuItem>
					<MenuItem {...item} icon={<MdContentCopy fontSize='18px' />} onClick={() => void copyText(entityUrl(entity))}>
						Copy link
					</MenuItem>
				</MenuList>
			</Portal>
		</Menu>
	);
}
