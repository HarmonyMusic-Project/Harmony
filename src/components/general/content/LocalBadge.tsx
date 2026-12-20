import { Badge, type BadgeProps } from '@chakra-ui/react';

/** Marks a song that is a file on this device, not one from YouTube Music. */
export default function LocalBadge(props: Readonly<BadgeProps>) {
	return (
		<Badge
			flexShrink={0}
			fontSize='10px'
			fontWeight={600}
			textTransform='none'
			letterSpacing='0.02em'
			px='6px'
			py='1px'
			borderRadius='full'
			bg='#FFFFFF1F'
			color='#FFFFFFD9'
			{...props}
		>
			Local file
		</Badge>
	);
}
