'use client';

import { Box, Button, Center, Flex, Heading, IconButton, Text } from '@chakra-ui/react';
import { type ReactNode, useState } from 'react';
import { MdArrowBack } from 'react-icons/md';
import { useNav } from '../../hooks/useNav';

export function BackButton({ floating = false }: Readonly<{ floating?: boolean }>) {
	const { back } = useNav();

	return (
		<IconButton
			aria-label='Back'
			icon={<MdArrowBack fontSize='22px' />}
			isRound
			size='md'
			onClick={back}
			{...(floating ? { bg: '#00000066', backdropFilter: 'blur(8px)', _hover: { bg: '#000000AA' } } : {})}
		/>
	);
}

/** A titled block of a page, e.g. "Albums" above a carousel. */
export function Section({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
	return (
		<Box as='section' flexShrink={0}>
			<Heading size={{ base: 'md', md: 'lg' }} mb='10px'>
				{title}
			</Heading>
			{children}
		</Box>
	);
}

/** Long text clamped to a few lines with a More / Less toggle. */
export function Expandable({ text, lines = 3 }: Readonly<{ text: string; lines?: number }>) {
	const [open, setOpen] = useState(false);
	if (!text) return null;

	return (
		<Box maxW='760px'>
			<Text fontSize='sm' opacity={0.8} whiteSpace='pre-line' noOfLines={open ? undefined : lines}>
				{/* Cut short, blank lines would take up the few lines there are. */}
				{open ? text : text.replace(/\n\s*\n/g, '\n')}
			</Text>
			{text.length > 180 && (
				<Button variant='link' size='sm' mt='4px' onClick={() => setOpen((v) => !v)}>
					{open ? 'Less' : 'More'}
				</Button>
			)}
		</Box>
	);
}

export function PageError({ retry }: Readonly<{ retry: () => void }>) {
	return (
		<Center flexDirection='column' gap='12px' h='100%' minH='300px' p='20px'>
			<BackButton />
			<Heading size='md'>Couldn't load this page.</Heading>
			<Button onClick={retry}>Try again</Button>
		</Center>
	);
}
