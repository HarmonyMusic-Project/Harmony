'use client';

import {
	Box,
	Button,
	Flex,
	Input,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalHeader,
	ModalOverlay,
	Spinner,
	Text
} from '@chakra-ui/react';
import { useAtom } from 'jotai';
import { useEffect, useState } from 'react';
import { MdAdd, MdCheck, MdPlaylistAdd } from 'react-icons/md';
import { saveToPlaylistAtom } from '../../atoms/SaveToPlaylistAtom';
import type { PlaylistOption } from '../../types/pages';
import { addToPlaylist, createPlaylist, playlistOptions } from '../../util/account';

/** Where to put a song, or several: one of the account's playlists, or a new one. */
export default function SaveToPlaylistModal() {
	const [songs, setSongs] = useAtom(saveToPlaylistAtom);
	const [options, setOptions] = useState<PlaylistOption[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [busy, setBusy] = useState<string | null>(null);
	const [name, setName] = useState('');
	const [problem, setProblem] = useState<string | null>(null);

	const ids = songs?.map((media) => media.id) ?? [];
	const key = ids.join(',');

	useEffect(() => {
		setOptions(null);
		setFailed(false);
		setName('');
		setProblem(null);
		if (!key) return;
		let cancelled = false;
		void playlistOptions(key.split(',')).then((found) => {
			if (cancelled) return;
			if (found) setOptions(found);
			else setFailed(true);
		});
		return () => {
			cancelled = true;
		};
	}, [key]);

	const close = () => setSongs(null);

	const addTo = async (option: PlaylistOption) => {
		if (busy || option.contains) return;
		setBusy(option.id);
		setProblem(null);
		const ok = await addToPlaylist(option.id, ids);
		setBusy(null);
		if (ok) {
			setOptions(
				(previous) => previous?.map((o) => (o.id === option.id ? { ...o, contains: true } : o)) ?? previous
			);
		} else {
			setProblem("YouTube didn't add it. It may already be there, or the playlist is full.");
		}
	};

	const make = async () => {
		const title = name.trim();
		if (!title || busy) return;
		setBusy('new');
		setProblem(null);
		const id = await createPlaylist(title, ids);
		setBusy(null);
		if (id) close();
		else setProblem("YouTube couldn't make the playlist. Try again.");
	};

	return (
		<Modal isOpen={!!songs} onClose={close} isCentered size='sm' scrollBehavior='inside'>
			<ModalOverlay bg='#00000080' />
			<ModalContent
				bg='#1c1c1cf2'
				color='#fff'
				borderRadius='14px'
				border='1px solid #FFFFFF14'
				backdropFilter='blur(32px) saturate(1.3)'
				mx='14px'
			>
				<ModalHeader fontSize='lg' pb='4px'>
					Save to playlist
				</ModalHeader>
				<ModalCloseButton />
				<ModalBody pb='16px'>
					{songs && songs.length === 1 && (
						<Text fontSize='sm' opacity={0.65} noOfLines={1} mb='10px'>
							{songs[0]?.name}
						</Text>
					)}

					<Flex gap='8px' mb='10px'>
						<Input
							value={name}
							onChange={(event) => setName(event.target.value)}
							onKeyDown={(event) => event.key === 'Enter' && void make()}
							placeholder='New playlist'
							maxLength={150}
							variant='filled'
							bg='#FFFFFF14'
							_hover={{ bg: '#FFFFFF1A' }}
							_focus={{ bg: '#FFFFFF1A' }}
						/>
						<Button
							leftIcon={<MdAdd fontSize='20px' />}
							onClick={() => void make()}
							isDisabled={!name.trim()}
							isLoading={busy === 'new'}
							flexShrink={0}
						>
							Create
						</Button>
					</Flex>

					{problem && (
						<Text role='alert' fontSize='sm' color='red.300' mb='10px'>
							{problem}
						</Text>
					)}

					{!options && !failed && (
						<Flex justify='center' py='20px'>
							<Spinner />
						</Flex>
					)}
					{failed && (
						<Text fontSize='sm' opacity={0.75} py='10px'>
							Your playlists couldn't be loaded. Try again in a moment.
						</Text>
					)}
					{options?.length === 0 && (
						<Text fontSize='sm' opacity={0.75} py='10px'>
							You have no playlists yet. Name one above.
						</Text>
					)}
					<Box maxH='46vh' overflowY='auto'>
						{options?.map((option) => (
							<Flex
								key={option.id}
								as='button'
								w='100%'
								align='center'
								gap='12px'
								px='10px'
								py='10px'
								borderRadius='8px'
								textAlign='left'
								opacity={option.contains ? 0.6 : 1}
								cursor={option.contains ? 'default' : 'pointer'}
								_hover={option.contains ? undefined : { bg: '#FFFFFF14' }}
								onClick={() => void addTo(option)}
								aria-label={
									option.contains ? `${option.title}, already in it` : `Add to ${option.title}`
								}
							>
								<MdPlaylistAdd fontSize='22px' />
								<Text flex={1} noOfLines={1} fontWeight={600}>
									{option.title}
								</Text>
								{busy === option.id ? (
									<Spinner size='sm' />
								) : option.contains ? (
									<MdCheck fontSize='20px' />
								) : null}
							</Flex>
						))}
					</Box>
				</ModalBody>
			</ModalContent>
		</Modal>
	);
}
