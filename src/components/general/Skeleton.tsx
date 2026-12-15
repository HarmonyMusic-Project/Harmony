'use client';

import { Skeleton as ChakraSkeleton, type SkeletonProps } from '@chakra-ui/react';

/**
 * A loading placeholder that pulses between the app's translucent glass whites (the same as its
 * panels and cards) rather than Chakra's gray, so it picks up the gradient behind it.
 */
export default function Skeleton(props: Readonly<SkeletonProps>) {
	return <ChakraSkeleton startColor='#FFFFFF10' endColor='#FFFFFF26' {...props} />;
}
