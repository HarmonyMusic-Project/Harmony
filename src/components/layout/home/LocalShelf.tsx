'use client';

import { Box, Button, Flex, Heading, IconButton, Text } from '@chakra-ui/react';
import { useEffect, useState } from 'react';
import { MdClose, MdFolderOpen, MdPlayArrow } from 'react-icons/md';
import { useLocalFiles } from '../../../hooks/useLocalFiles';
import { useScrollFade } from '../../../hooks/useScrollFade';
import formatDuration from '../../../util/formatDuration';
import { type Recent, forgetRecent, listRecents, onRecentsChanged } from '../../../util/localLibrary';
import { playReveal, pressable } from '../../../util/motion';
import { ShelfRow } from './ShelfCard';

function RecentCard({ recent, onOpen }: Readonly<{ recent: Recent; onOpen: () => void }>) {
	const [cover, setCover] = useState<string | null>(null);
	useEffect(() => {
		if (!recent.cover) return;
		const url = URL.createObjectURL(recent.cover);
		setCover(url);
		return () => URL.revokeObjectURL(url);
	}, [recent.cover]);

	return (
		<Flex
			flex='0 0 auto'
			w={{ base: '230px', md: '270px' }}
			align='center'
			gap='10px'
			px='10px'
			py='8px'
			cursor='pointer'
			role='group'
			tabIndex={0}
			title={recent.title}
			aria-label={`${recent.title}. ${recent.artist}`}
			scrollSnapAlign='start'
			borderRadius='12px'
			outline='none'
			transition='background 0.2s'
			sx={pressable}
			_hover={{ bg: '#FFFFFF14' }}
			_focusVisible={{ boxShadow: 'inset 0 0 0 3px #FFFFFFAA' }}
			onClick={onOpen}
			onKeyDown={(e: React.KeyboardEvent) => {
				// Not the keys pressed on the button inside.
				if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
					e.preventDefault();
					onOpen();
				}
			}}
		>
			<Box position='relative' boxSize='48px' flexShrink={0} borderRadius='8px' overflow='hidden' bg='#FFFFFF10'>
				{/* biome-ignore lint/performance/noImgElement: a local picture, nothing for the image optimizer */}
				{cover && <img src={cover} alt='' style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
				<Flex
					position='absolute'
					inset={0}
					align='center'
					justify='center'
					bg='#000000A6'
					opacity={0}
					_groupHover={{ opacity: 1 }}
					_groupFocusVisible={{ opacity: 1 }}
					transition='opacity 0.2s'
					sx={playReveal}
				>
					<MdPlayArrow fontSize='26px' />
				</Flex>
			</Box>
			<Box minW={0} flex={1}>
				<Text fontWeight={600} noOfLines={1} wordBreak='break-all' fontSize='sm'>
					{recent.title}
				</Text>
				<Text mt='2px' fontSize='xs' opacity={0.65} noOfLines={1}>
					{recent.artist}
					{recent.duration > 0 ? ` • ${formatDuration(recent.duration)}` : ''}
				</Text>
			</Box>
			<IconButton
				aria-label='Forget this file'
				icon={<MdClose />}
				size='xs'
				isRound
				variant='ghost'
				flexShrink={0}
				opacity={0}
				_groupHover={{ opacity: 1 }}
				_groupFocusVisible={{ opacity: 1 }}
				_focusVisible={{ opacity: 1, boxShadow: '0 0 0 3px #FFFFFFAA' }}
				onClick={(e) => {
					e.stopPropagation();
					void forgetRecent(recent.id);
				}}
			/>
		</Flex>
	);
}

/**
 * The files opened before, on the Home: one low row, as their names and covers are often plain and the music around them is
 * what the page is for. Where the browser can't keep a way back to a file (no file system access) it has
 * nothing to show, and is not drawn.
 */
export default function LocalShelf() {
	const [recents, setRecents] = useState<Recent[]>([]);
	const { openRecent, openFiles } = useLocalFiles();
	const fade = useScrollFade();

	useEffect(() => {
		let alive = true;
		const refresh = () => void listRecents().then((list) => alive && setRecents(list));
		refresh();
		const stop = onRecentsChanged(refresh);
		return () => {
			alive = false;
			stop();
		};
	}, []);

	if (recents.length === 0) return null;

	return (
		<Box as='section' flexShrink={0}>
			<Flex align='flex-end' justify='space-between' gap='12px' mb='10px'>
				<Box minW={0}>
					<Text fontSize='xs' opacity={0.6} letterSpacing='0.04em'>
						On this device
					</Text>
					<Heading size={{ base: 'md', md: 'lg' }} noOfLines={1}>
						Local files
					</Heading>
				</Box>
				<Button
					size='sm'
					variant='outline'
					borderRadius='full'
					leftIcon={<MdFolderOpen />}
					onClick={() => void openFiles()}
				>
					Open files
				</Button>
			</Flex>
			<ShelfRow fade={fade}>
				{recents.map((recent) => (
					<RecentCard key={recent.id} recent={recent} onOpen={() => void openRecent(recent)} />
				))}
			</ShelfRow>
		</Box>
	);
}
