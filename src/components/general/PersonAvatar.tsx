import { Flex, type FlexProps, Image } from '@chakra-ui/react';
import { useEffect, useState } from 'react';
import { MdPerson } from 'react-icons/md';

// A person with no picture gets the plain person icon on a colour of their own, the same one every time.
const COLORS = ['#1A73E8', '#188038', '#D93025', '#E37400', '#A142F4', '#129EAF', '#D01884', '#5F6368'];
const colorOf = (seed: string) => {
	let hash = 0;
	for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	return COLORS[hash % COLORS.length];
};

const initialsOf = (name: string) => {
	const words = name.trim().split(/\s+/).filter(Boolean);
	const ends = words.length > 1 ? [words[0], words[words.length - 1]] : words;
	return ends
		.map((word) => [...(word ?? '')][0] ?? '')
		.join('')
		.toUpperCase();
};

/**
 * Someone's picture, in a circle. Not Chakra's Avatar: that one tries the picture first with a request that says where it
 * comes from, which Google's servers turn away (429), so nobody's account photo was ever shown.
 */
export default function PersonAvatar({
	seed,
	name,
	photo,
	size = 32,
	...rest
}: { seed: string; name?: string; photo?: string; size?: number } & Omit<FlexProps, 'children'>) {
	const [failed, setFailed] = useState(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another picture is another try.
	useEffect(() => setFailed(false), [photo]);

	return (
		<Flex
			flexShrink={0}
			align='center'
			justify='center'
			overflow='hidden'
			boxSize={`${size}px`}
			borderRadius='full'
			bg={colorOf(seed)}
			color='white'
			fontSize={`${Math.round(size * 0.4)}px`}
			fontWeight={600}
			lineHeight={1}
			{...rest}
		>
			{photo && !failed ? (
				<Image
					referrerPolicy='no-referrer'
					src={photo}
					alt={name ?? ''}
					boxSize='100%'
					objectFit='cover'
					draggable={false}
					onError={() => setFailed(true)}
				/>
			) : name ? (
				initialsOf(name)
			) : (
				<MdPerson size={Math.round(size * 0.7)} />
			)}
		</Flex>
	);
}
