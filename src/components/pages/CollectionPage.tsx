'use client';

import { PAGE_GAP } from '../general/PageTransition';
import {
	AlertDialog,
	AlertDialogBody,
	AlertDialogContent,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogOverlay,
	Box,
	Button,
	Flex,
	Heading,
	IconButton,
	Input,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Text,
	useDisclosure
} from '@chakra-ui/react';
import Image from '../general/FadeImage';
import { Fragment, useCallback, useMemo, useRef, useState } from 'react';
import { MdDelete, MdEdit, MdLibraryAdd, MdLibraryAddCheck, MdPlayArrow, MdPlaylistAdd, MdShuffle } from 'react-icons/md';
import { useAtomValue, useSetAtom } from 'jotai';
import { canQueueAtom } from '../general/AppFlow';
import { useEffect } from 'react';
import { pageImageAtom } from '../../atoms/PageImageAtom';
import { useFlash } from '../../hooks/useFlash';
import { useNav } from '../../hooks/useNav';
import { useQueueActions } from '../../hooks/useQueueActions';
import { useScrollFade } from '../../hooks/useScrollFade';
import type { CollectionPageData, PageTrack } from '../../types/pages';
import { canActAsAccount, deletePlaylist, moveInPlaylist, removeFromPlaylist, renamePlaylist, saveToLibrary } from '../../util/account';
import { getImageUrl } from '../../util/api';
import { trackToMedia } from '../../util/trackToMedia';
import ShelfSection from '../layout/home/ShelfSection';
import { ArtistLinks } from './EntityLinks';
import { BackButton, Expandable, Section } from './PageParts';
import TrackTable from './TrackTable';

/** An album, EP, single or playlist: cover, what it is and who it's by, play actions, and the tracks. */
export default function CollectionPage({ data }: Readonly<{ data: CollectionPageData }>) {
	const setPageImage = useSetAtom(pageImageAtom);
	useEffect(() => {
		// Not cleared on the way out: the next page's picture replaces it, so the background doesn't fall back to the song's
		// cover while that page loads. The screen clears it when no page is open.
		setPageImage(data.thumbnail || null);
	}, [data.thumbnail, setPageImage]);
	const { playMedia, addMedia } = useQueueActions();
	const canQueue = useAtomValue(canQueueAtom);
	const fade = useScrollFade<HTMLDivElement>({ axis: 'y', fade: 36 });
	const isAlbum = data.type === 'ALBUM';
	const [saveFailed, flashSaveFailed] = useFlash();
	const [trackProblem, setTrackProblem] = useState<string | null>(null);
	useEffect(() => {
		if (!trackProblem) return;
		const timer = setTimeout(() => setTrackProblem(null), 5000);
		return () => clearTimeout(timer);
	}, [trackProblem]);
	const { back } = useNav();

	// What can change on the page, as the account changes it: the tracks (taken out, moved), the name, whether it is saved.
	const [tracks, setTracks] = useState<PageTrack[]>(data.tracks);
	const [name, setName] = useState(data.name);
	const [saved, setSaved] = useState(!!data.saved);
	useEffect(() => {
		setTracks(data.tracks);
		setName(data.name);
		setSaved(!!data.saved);
	}, [data]);
	const canEdit = !!data.editable && canActAsAccount();
	const canSave = !canEdit && !!data.saveId && canActAsAccount();

	const rename = useDisclosure();
	const [draft, setDraft] = useState('');
	const remove = useDisclosure();
	const keepRef = useRef<HTMLButtonElement>(null);
	const [working, setWorking] = useState(false);
	// What went wrong in the open dialog, shown in it, so it can be tried again.
	const [dialogProblem, setDialogProblem] = useState<string | null>(null);

	const toggleSaved = async () => {
		if (!data.saveId || working) return;
		const next = !saved;
		setSaved(next);
		setWorking(true);
		const ok = await saveToLibrary(data.saveId, next);
		setWorking(false);
		if (!ok) {
			setSaved(!next);
			flashSaveFailed();
		}
	};

	const doRename = async () => {
		const title = draft.trim();
		if (!title || working) return;
		setWorking(true);
		setDialogProblem(null);
		const ok = await renamePlaylist(data.id, title);
		setWorking(false);
		if (ok) {
			setName(title);
			rename.onClose();
		} else setDialogProblem("YouTube didn't rename it. Try again.");
	};

	const doDelete = async () => {
		if (working) return;
		setWorking(true);
		setDialogProblem(null);
		const ok = await deletePlaylist(data.id);
		setWorking(false);
		if (ok) {
			remove.onClose();
			back();
		} else setDialogProblem("YouTube didn't delete it. Try again.");
	};

	// A track taken out, or moved, shows at once and is put back, with a message, if YouTube does not take it.
	const takeOut = useCallback(
		async (track: PageTrack) => {
			if (!track.setVideoId) return;
			const before = tracks;
			setTracks((now) => now.filter((t) => t.setVideoId !== track.setVideoId));
			setTrackProblem(null);
			if (!(await removeFromPlaylist(data.id, [{ videoId: track.videoId, setVideoId: track.setVideoId }]))) {
				setTracks(before);
				setTrackProblem("YouTube didn't remove that song. It's back in the list.");
			}
		},
		[tracks, data.id]
	);

	const moveTrack = useCallback(
		async (from: number, beforeIndex: number) => {
			const moved = tracks[from];
			if (!moved?.setVideoId) return;
			const successor = tracks[beforeIndex]?.setVideoId;
			const before = tracks;
			const next = [...tracks];
			next.splice(from, 1);
			next.splice(beforeIndex > from ? beforeIndex - 1 : beforeIndex, 0, moved);
			setTracks(next);
			setTrackProblem(null);
			if (!(await moveInPlaylist(data.id, moved.setVideoId, successor))) {
				setTracks(before);
				setTrackProblem("YouTube didn't move that song. It's back where it was.");
			}
		},
		[tracks, data.id]
	);
	const editing = useMemo(
		() => (canEdit ? { playlistId: data.id, onRemove: (t: PageTrack) => void takeOut(t), onMove: (a: number, b: number) => void moveTrack(a, b) } : undefined),
		[canEdit, data.id, takeOut, moveTrack]
	);

	const fallback = useMemo(
		() => (isAlbum ? { thumbnail: data.thumbnail, album: { id: data.id, name: data.name }, artists: data.artists } : undefined),
		[isAlbum, data.thumbnail, data.id, data.name, data.artists]
	);
	const media = useMemo(() => tracks.map((t) => trackToMedia(t, fallback)), [tracks, fallback]);

	// "Album • Daft Punk • 2013" — the artist links; a playlist's curator is plain text.
	const meta: React.ReactNode[] = [data.kind];
	if (data.artists.length > 0) meta.push(<ArtistLinks key='artists' artists={data.artists} />);
	else if (data.byline) meta.push(data.byline);
	if (data.year) meta.push(data.year);
	const counts = [data.viewsText, data.songsText, data.durationText].filter(Boolean).join(' • ');

	return (
		<Box ref={fade.ref} onScroll={fade.onScroll} style={fade.style} w='100%' h='100%' minW={0} overflowY='auto' overflowX='hidden' pb='40px' position='relative'>
			<Flex position='relative' direction='column' gap='24px' pl={{ base: '14px', md: '20px' }} pr={PAGE_GAP}>
				<Flex>
					<BackButton />
				</Flex>

				<Flex gap={{ base: '16px', md: '28px' }} direction={{ base: 'column', md: 'row' }} align={{ base: 'center', md: 'flex-end' }}>
					<Box
						position='relative'
						flexShrink={0}
						w={{ base: '200px', md: '232px' }}
						sx={{ aspectRatio: '1 / 1' }}
						borderRadius='8px'
						overflow='hidden'
						bg='#FFFFFF10'
						boxShadow='0 16px 40px #00000080'
					>
						{data.thumbnail && (
							<Image
								src={getImageUrl(data.thumbnail)}
								alt=''
								fill
								priority
								style={{ objectFit: 'cover' }}
								referrerPolicy='no-referrer'
								unoptimized
							/>
						)}
					</Box>

					<Flex direction='column' gap='8px' minW={0} w='100%' align={{ base: 'center', md: 'flex-start' }} textAlign={{ base: 'center', md: 'left' }}>
						<Heading size={{ base: 'xl', md: '3xl' }} lineHeight={{ base: 1.2, md: 1.15 }} wordBreak='break-word' noOfLines={3}>
							{name}
						</Heading>
						<Text fontSize={{ base: 'sm', md: 'md' }} opacity={0.9}>
							{meta.map((part, i) => (
								<Fragment key={i}>
									{i > 0 && ' • '}
									{part}
								</Fragment>
							))}
						</Text>
						{counts && (
							<Text fontSize='sm' opacity={0.65}>
								{counts}
							</Text>
						)}
						<Flex gap='10px' wrap='wrap' mt='8px' justify={{ base: 'center', md: 'flex-start' }}>
							<Button
								bg='white'
								color='black'
								_hover={{ bg: '#E5E5E5' }}
								borderRadius='full'
								leftIcon={<MdPlayArrow fontSize='22px' />}
								isDisabled={!canQueue || media.length === 0}
								onClick={() => playMedia(media)}
							>
								Play
							</Button>
							<Button
								variant='outline'
								borderRadius='full'
								leftIcon={<MdShuffle fontSize='20px' />}
								isDisabled={!canQueue || media.length === 0}
								onClick={() => playMedia(media, { shuffle: true })}
							>
								Shuffle
							</Button>
							<IconButton
								variant='outline'
								isRound
								aria-label='Add all to queue'
								title='Add all to queue'
								icon={<MdPlaylistAdd fontSize='22px' />}
								isDisabled={!canQueue || media.length === 0}
								onClick={() => addMedia(media)}
							/>
							{canSave && (
								<Button
									variant='outline'
									borderRadius='full'
									colorScheme={saveFailed ? 'red' : undefined}
									leftIcon={saved ? <MdLibraryAddCheck fontSize='20px' /> : <MdLibraryAdd fontSize='20px' />}
									aria-pressed={saved}
									isLoading={working}
									onClick={() => void toggleSaved()}
								>
									{saveFailed ? "Couldn't update. Try again" : saved ? 'In your library' : 'Save to library'}
								</Button>
							)}
							{canEdit && (
								<>
									<IconButton
										variant='outline'
										isRound
										aria-label='Rename playlist'
										title='Rename playlist'
										icon={<MdEdit fontSize='20px' />}
										onClick={() => {
											setDraft(name);
											setDialogProblem(null);
											rename.onOpen();
										}}
									/>
									<IconButton
										variant='outline'
										isRound
										aria-label='Delete playlist'
										title='Delete playlist'
										icon={<MdDelete fontSize='20px' />}
										onClick={() => {
												setDialogProblem(null);
												remove.onOpen();
											}}
									/>
								</>
							)}
						</Flex>
					</Flex>
				</Flex>

				<Expandable text={data.description} />

				{trackProblem && (
					<Text role='alert' fontSize='sm' color='red.300'>
						{trackProblem}
					</Text>
				)}

				<TrackTable
					tracks={tracks}
					editing={editing}
					fallback={fallback}
					showThumb={!isAlbum}
					showAlbum={!isAlbum}
					showPlays={isAlbum}
				/>

				{data.shelves.map((shelf, i) => (
					<ShelfSection key={`${shelf.title}-${i}`} shelf={shelf} />
				))}
			</Flex>

			<Modal isOpen={rename.isOpen} onClose={rename.onClose} isCentered size='sm'>
				<ModalOverlay bg='#00000080' />
				<ModalContent bg='#1c1c1cf2' color='#fff' borderRadius='14px' border='1px solid #FFFFFF14' mx='14px'>
					<ModalHeader>Rename playlist</ModalHeader>
					<ModalCloseButton />
					<ModalBody>
						<Input
							value={draft}
							onChange={(event) => setDraft(event.target.value)}
							onKeyDown={(event) => event.key === 'Enter' && void doRename()}
							maxLength={150}
							autoFocus
							variant='filled'
							bg='#FFFFFF14'
							_hover={{ bg: '#FFFFFF1A' }}
							_focus={{ bg: '#FFFFFF1A' }}
						/>
					{dialogProblem && (
								<Text role='alert' fontSize='sm' color='red.300' mt='8px'>
									{dialogProblem}
								</Text>
							)}
						</ModalBody>
					<ModalFooter gap='8px'>
						<Button variant='ghost' onClick={rename.onClose}>
							Cancel
						</Button>
						<Button onClick={() => void doRename()} isDisabled={!draft.trim()} isLoading={working}>
							Rename
						</Button>
					</ModalFooter>
				</ModalContent>
			</Modal>

			<AlertDialog isOpen={remove.isOpen} leastDestructiveRef={keepRef} onClose={remove.onClose} isCentered>
				<AlertDialogOverlay bg='#00000080'>
					<AlertDialogContent bg='#1c1c1cf2' color='#fff' borderRadius='14px' border='1px solid #FFFFFF14' mx='14px'>
						<AlertDialogHeader>Delete this playlist?</AlertDialogHeader>
						<AlertDialogBody>
							{name} will be deleted from your account. This can't be undone.
							{dialogProblem && (
								<Text role='alert' fontSize='sm' color='red.300' mt='8px'>
									{dialogProblem}
								</Text>
							)}
						</AlertDialogBody>
						<AlertDialogFooter gap='8px'>
							<Button ref={keepRef} variant='ghost' onClick={remove.onClose}>
								Keep it
							</Button>
							<Button colorScheme='red' onClick={() => void doDelete()} isLoading={working}>
								Delete
							</Button>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialogOverlay>
			</AlertDialog>
		</Box>
	);
}
