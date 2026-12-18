import { useToast } from '@chakra-ui/react';
import { useCallback } from 'react';

/** The same quiet messages the rest of the app gives, for what the account did or could not do. */
export function useAccountToast() {
	const toast = useToast();
	return useCallback(
		(title: string, status: 'success' | 'error' | 'info' = 'info') =>
			toast({ status, variant: 'subtle', position: 'top', title, duration: status === 'error' ? 4500 : 2500 }),
		[toast]
	);
}
