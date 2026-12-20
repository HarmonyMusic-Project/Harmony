import { useToast } from '@chakra-ui/react';
import { useStore } from 'jotai';
import { useCallback, useMemo } from 'react';
import {
	type Notice,
	type Picked,
	type Recent,
	addLocalFiles,
	openRecent,
	pickFiles,
	pickFolder
} from '../util/localLibrary';

/** Messages about local files, one toast each (a message with an id replaces the one before it, for progress). */
export function useLocalNotify() {
	const toast = useToast();
	return useCallback(
		({ id, status, title, description }: Notice) => {
			const options = { id, status, title, description, variant: 'subtle', position: 'top', duration: status === 'info' && id ? 2500 : 6000, isClosable: true } as const;
			if (id && toast.isActive(id)) toast.update(id, options);
			else toast(options);
		},
		[toast]
	);
}

/** Opening the listener's own audio files: from a picker, a drop or the shelf of ones opened before. */
export function useLocalFiles() {
	const store = useStore();
	const notify = useLocalNotify();

	return useMemo(
		() => ({
			add: (picked: Picked[]) => addLocalFiles(store, picked, notify),
			openFiles: async () => {
				const picked = await pickFiles();
				if (picked.length > 0) await addLocalFiles(store, picked, notify);
			},
			openFolder: async () => {
				const picked = await pickFolder();
				if (picked.length > 0) await addLocalFiles(store, picked, notify);
			},
			openRecent: (recent: Recent) => openRecent(store, recent, notify)
		}),
		[store, notify]
	);
}
