import { Box, Menu, MenuButton, MenuDivider, MenuItem, MenuList, Portal } from '@chakra-ui/react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
	MdAlbum,
	MdArrowDownward,
	MdArrowUpward,
	MdContentCopy,
	MdDownload,
	MdFavorite,
	MdFavoriteBorder,
	MdMusicNote,
	MdPerson,
	MdPause,
	MdPlayArrow,
	MdPlaylistAdd,
	MdPlaylistRemove,
	MdSkipNext
} from 'react-icons/md';
import { downloadAtom } from '../../atoms/DownloadAtom';
import { saveToPlaylistAtom } from '../../atoms/SaveToPlaylistAtom';
import { useSongRating } from '../../hooks/useSongRating';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { defaultMediaControls, isPlayingAtom, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { songMenuAtom } from '../../atoms/SongMenuAtom';
import { upNextAtom } from '../../atoms/UpNextAtom';
import { useNav } from '../../hooks/useNav';
import { useQueueActions } from '../../hooks/useQueueActions';
import { isDiscord } from '../../util/discord';
import { isLocalId } from '../../util/localFiles';
import { copyText } from '../../util/sessionLink';
import { useLingering } from '../../hooks/useLingering';
import { MENU_LEAVE_MS, contextMenuMotion } from '../../util/motion';
import { canControlAtom, canQueueAtom, isHostAtom, sendControl } from './AppFlow';
import Freeze from './Freeze';
import { menuSurface } from '../../util/surface';

const item = { bg: 'transparent', _hover: { bg: '#FFFFFF14' }, _focus: { bg: '#FFFFFF14' } } as const;

/** One menu for every song in the app, opened where it was asked for (see useSongMenu). */
export default function SongContextMenu() {
	const [open, setOpen] = useAtom(songMenuAtom);
	// What it was opened on stays a moment after closing, for the menu to fade out with.
	const shown = useLingering(open, MENU_LEAVE_MS + 30);
	const queue = useAtomValue(currentPlaylistAtom);
	const currentId = useAtomValue(currentMediaAtom)?.id;
	const isHost = useAtomValue(isHostAtom);
	// What this player may do in a session: the host and a guest given control everything, a guest who can add songs
	// only add them (at the end or up next), a guest who listens nothing.
	const canControl = useAtomValue(canControlAtom);
	const canQueue = useAtomValue(canQueueAtom);
	const playing = useAtomValue(isPlayingAtom);
	const setControls = useSetAtom(mediaControlsAtom);
	const { playNow, playNext, addMedia, removeMedia, moveMedia } = useQueueActions();
	const { openArtist, openAlbum, openSong } = useNav();
	const [upNext, setUpNext] = useAtom(upNextAtom);
	const setSaving = useSetAtom(saveToPlaylistAtom);
	const setDownloading = useSetAtom(downloadAtom);
	// The account's like of this song, once the menu is open for one (nothing is asked while it is closed).
	const like = useSongRating(shown?.media.id);

	if (!shown) return null;
	const { media, x, y, entry } = shown;
	const ids = Object.keys(queue);
	const index = ids.indexOf(media.id);
	const queued = index >= 0;
	const isCurrent = currentId === media.id;
	const inUpNext = upNext.some((item) => item.id === media.id);
	// Whether the menu has anything above its account and link groups: a guest who listens, or who can add songs and has
	// the playing song's menu open, has not.
	const hasAbove = canControl || (canQueue && (!isCurrent || !queued));
	// A file from this device has no page, link or download of YouTube's.
	const local = isLocalId(media.id);
	const close = () => setOpen(null);
	const togglePlaying = () =>
		isHost
			? setControls((controls) => ({ ...(controls ?? defaultMediaControls), isPlaying: !controls?.isPlaying }))
			: sendControl({ type: playing ? 'pause' : 'play' });

	return (
		// Remounted for each place it opens at, so it is positioned afresh.
		<Menu key={`${x}-${y}-${media.id}`} isOpen={!!open} onClose={close} placement='bottom-start' strategy='fixed' isLazy>
			<MenuButton as={Box} position='fixed' left={`${x}px`} top={`${y}px`} w='1px' h='1px' pointerEvents='none' aria-hidden />
			<Portal>
				<MenuList {...menuSurface} motionProps={contextMenuMotion} minW='220px' zIndex={30} pointerEvents={open ? undefined : 'none'}>
				<Freeze frozen={!open}>
					{canControl && (
						<MenuItem
							{...item}
							icon={isCurrent && playing ? <MdPause fontSize='20px' /> : <MdPlayArrow fontSize='20px' />}
							onClick={() => (isCurrent ? togglePlaying() : playNow(media))}
						>
							{isCurrent ? (playing ? 'Pause' : 'Resume') : 'Play now'}
						</MenuItem>
					)}
					{/* Up next doesn't change what is playing, so anyone who can add songs can do it. */}
					{canQueue && !isCurrent && (
						<MenuItem {...item} icon={<MdSkipNext fontSize='20px' />} onClick={() => playNext(media)}>
							Play next
						</MenuItem>
					)}
					{queued ? (
						canControl && !isCurrent && (
							<MenuItem {...item} icon={<MdPlaylistRemove fontSize='20px' />} onClick={() => removeMedia(media.id)}>
								Remove from queue
							</MenuItem>
						)
					) : (
						canQueue && (
							<MenuItem {...item} icon={<MdPlaylistAdd fontSize='20px' />} onClick={() => addMedia([media])}>
								Add to queue
							</MenuItem>
						)
					)}
					{isHost && inUpNext && !queued && (
						<MenuItem
							{...item}
							icon={<MdPlaylistRemove fontSize='20px' />}
							onClick={() => setUpNext((previous) => previous.filter((entry) => entry.id !== media.id))}
						>
							Remove from Up Next
						</MenuItem>
					)}
					{canControl && queued && (
						<>
							<MenuItem {...item} icon={<MdArrowUpward fontSize='20px' />} isDisabled={index === 0} closeOnSelect={false} onClick={() => moveMedia(media.id, -1)}>
								Move up
							</MenuItem>
							<MenuItem {...item} icon={<MdArrowDownward fontSize='20px' />} isDisabled={index === ids.length - 1} closeOnSelect={false} onClick={() => moveMedia(media.id, 1)}>
								Move down
							</MenuItem>
						</>
					)}
					{/* What the account does with it: only where there is an account to do it as. */}
					{like.available && (
						<>
							{/* Only below something: a guest on a queued song has nothing above, and a divider first would be an empty header. */}
							{hasAbove && <MenuDivider borderColor='#FFFFFF1A' />}
							<MenuItem
								{...item}
								icon={like.rating === 'LIKE' ? <MdFavorite fontSize='20px' /> : <MdFavoriteBorder fontSize='20px' />}
								onClick={() => void like.toggleLike()}
							>
								{like.rating === 'LIKE' ? 'Remove from Liked songs' : 'Add to Liked songs'}
							</MenuItem>
							<MenuItem {...item} icon={<MdPlaylistAdd fontSize='20px' />} onClick={() => setSaving([media])}>
								Save to playlist
							</MenuItem>
							{entry && (
								<MenuItem {...item} icon={<MdPlaylistRemove fontSize='20px' />} onClick={entry.onRemove}>
									Remove from this playlist
								</MenuItem>
							)}
						</>
					)}
					{/* Only between two groups: a guest on a queued song has nothing above it. */}
					{!local && (hasAbove || like.available) && <MenuDivider borderColor='#FFFFFF1A' />}
					{!local && (
						<MenuItem {...item} icon={<MdMusicNote fontSize='20px' />} onClick={() => openSong(media.id)}>
							Go to song
						</MenuItem>
					)}
					{media.artist.id && (
						<MenuItem {...item} icon={<MdPerson fontSize='20px' />} onClick={() => openArtist(media.artist.id as string)}>
							Go to artist
						</MenuItem>
					)}
					{media.album?.id && (
						<MenuItem {...item} icon={<MdAlbum fontSize='20px' />} onClick={() => openAlbum((media.album as { id: string }).id)}>
							Go to album
						</MenuItem>
					)}
					{!local && (
						<>
							<MenuItem {...item} icon={<MdContentCopy fontSize='18px' />} onClick={() => void copyText(`https://music.youtube.com/watch?v=${media.id}`)}>
								Copy link
							</MenuItem>
							{/* Discord can't save files. */}
							{!isDiscord() && (
								<MenuItem {...item} icon={<MdDownload fontSize='20px' />} onClick={() => setDownloading(media)}>
									Download
								</MenuItem>
							)}
						</>
					)}
				</Freeze>
				</MenuList>
			</Portal>
		</Menu>
	);
}
