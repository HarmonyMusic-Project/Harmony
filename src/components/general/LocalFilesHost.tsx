'use client';

import { Center, Flex, Text } from '@chakra-ui/react';
import { useStore } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { MdAudioFile } from 'react-icons/md';
import { useLocalFiles, useLocalNotify } from '../../hooks/useLocalFiles';
import { type Picked, collectDropped, watchLocalSongs } from '../../util/localLibrary';

type OpenedFiles = {
	take: () => Promise<{ token: string; name: string; size: number; modified: number }[]>;
	read: (token: string) => Promise<ArrayBuffer>;
};

const hasFiles = (event: DragEvent) => !!event.dataTransfer && [...event.dataTransfer.types].includes('Files');

/**
 * Always mounted: takes files dropped anywhere on the window (and folders, with what is inside them), and lets go of what a
 * local song holds once it is out of the queue.
 */
export default function LocalFilesHost() {
	const store = useStore();
	const notify = useLocalNotify();
	const { add } = useLocalFiles();
	const [dragging, setDragging] = useState(false);
	// Entering and leaving the page's children fire dragenter / dragleave in pairs: only the last leave is a real one.
	const depth = useRef(0);
	const addRef = useRef(add);
	addRef.current = add;

	useEffect(() => watchLocalSongs(store, notify), [store, notify]);

	// The desktop app was asked to open audio files (a double click on one, "Open with"): the ones waiting are read and played
	// as if they had been dropped, now and whenever the app says more have come.
	useEffect(() => {
		const opened = (window as { api?: { openedFiles?: OpenedFiles } }).api?.openedFiles;
		if (!opened) return;
		let busy = false;
		const take = async () => {
			if (busy) return;
			busy = true;
			try {
				const waiting = await opened.take();
				const picked: Picked[] = [];
				for (const item of waiting) {
					const bytes = await opened.read(item.token).catch(() => null);
					if (bytes) picked.push({ file: new File([bytes], item.name, { lastModified: item.modified }) });
				}
				if (picked.length > 0) await addRef.current(picked);
			} catch (error) {
				console.error('Could not open the files:', error);
			} finally {
				busy = false;
			}
		};
		void take();
		const again = () => void take();
		window.addEventListener('harmony-open-files', again);
		return () => window.removeEventListener('harmony-open-files', again);
	}, []);

	useEffect(() => {
		const enter = (event: DragEvent) => {
			if (!hasFiles(event)) return;
			event.preventDefault();
			depth.current++;
			setDragging(true);
		};
		const over = (event: DragEvent) => {
			if (!hasFiles(event)) return;
			// Without this the browser would open the file in the tab.
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
		};
		const leave = (event: DragEvent) => {
			if (!hasFiles(event)) return;
			depth.current = Math.max(0, depth.current - 1);
			if (depth.current === 0) setDragging(false);
		};
		const drop = (event: DragEvent) => {
			if (!hasFiles(event) || !event.dataTransfer) return;
			event.preventDefault();
			depth.current = 0;
			setDragging(false);
			void collectDropped(event.dataTransfer).then((picked) => {
				if (picked.length > 0) void addRef.current(picked);
			});
		};
		window.addEventListener('dragenter', enter);
		window.addEventListener('dragover', over);
		window.addEventListener('dragleave', leave);
		window.addEventListener('drop', drop);
		return () => {
			window.removeEventListener('dragenter', enter);
			window.removeEventListener('dragover', over);
			window.removeEventListener('dragleave', leave);
			window.removeEventListener('drop', drop);
		};
	}, []);

	if (!dragging) return null;
	return (
		<Center position='fixed' inset={0} zIndex={50} bg='#000000B3' backdropFilter='blur(6px)' pointerEvents='none'>
			<Flex
				direction='column'
				align='center'
				gap='10px'
				px='48px'
				py='40px'
				border='2px dashed #FFFFFF80'
				borderRadius='20px'
			>
				<MdAudioFile size={48} />
				<Text fontSize='xl' fontWeight={600}>
					Drop to play
				</Text>
				<Text fontSize='sm' opacity={0.7}>
					Files and folders stay on this device
				</Text>
			</Flex>
		</Center>
	);
}
