import { useBreakpointValue } from '@chakra-ui/react';

/**
 * True from the `lg` breakpoint (992px) up, where the queue panel can dock beside the content.
 * Below it (phones and tablets) the panel takes the whole screen instead, so every component that
 * decides "docked or full-screen" must read this one value to stay consistent.
 * Resolves to `undefined` until the first client measurement.
 */
export function useIsWide() {
	return useBreakpointValue({ base: false, lg: true });
}
