'use client';

import {
	Button,
	Flex,
	Heading,
	IconButton,
	Menu,
	MenuButton,
	MenuItem,
	MenuList,
	Popover,
	PopoverBody,
	PopoverContent,
	PopoverTrigger,
	Portal,
	Text
} from '@chakra-ui/react';
import { useAtom, useSetAtom } from 'jotai';
import type { IconType } from 'react-icons';
import {
	MdCenterFocusStrong,
	MdExpandMore,
	MdFullscreen,
	MdMic,
	MdTextFields,
	MdTune,
	MdViewList
} from 'react-icons/md';
import {
	LYRIC_SIZES,
	LYRIC_STYLES,
	type LyricAlign,
	type LyricStyle,
	fullscreenPlayerAtom,
	lyricsAlignAtom,
	lyricsHighlightAtom,
	lyricsSizeAtom,
	lyricsStyleAtom
} from '../../atoms/LyricsStyleAtom';
import { menuSurface } from '../../util/surface';

/** The picture on each style's tile. */
const ICONS: Record<LyricStyle, IconType> = {
	list: MdViewList,
	karaoke: MdMic,
	focus: MdCenterFocusStrong,
	words: MdTextFields
};

/** One setting's choices, as a row of small buttons (the same as the visualizer's). */
function Choices<T extends string | number>({
	label,
	value,
	choices,
	onChange
}: Readonly<{
	label: string;
	value: T;
	choices: readonly { value: T; label: string }[];
	onChange: (value: T) => void;
}>) {
	return (
		<Flex direction='column' gap='4px'>
			<Text fontSize='sm'>{label}</Text>
			<Flex wrap='wrap' gap='4px'>
				{choices.map((choice) => (
					<Button
						key={choice.value}
						size='xs'
						variant='ghost'
						bg={value === choice.value ? '#FFFFFF2E' : '#FFFFFF0D'}
						aria-pressed={value === choice.value}
						onClick={() => onChange(choice.value)}
					>
						{choice.label}
					</Button>
				))}
			</Flex>
		</Flex>
	);
}

/**
 * The row above the lyrics, made like the visualizer's: a button with the style showing that opens a grid of them, a
 * button for the settings (size and where the lines sit), and one for the full screen player.
 */
export default function LyricStylePicker({
	timed,
	inFullscreen,
	ready = true
}: Readonly<{
	/** Whether these lyrics have times; those without can only be a list. */
	timed: boolean;
	inFullscreen?: boolean;
	/** False while the lyrics load: the row is there already (so nothing moves when they arrive) but can't be used. */
	ready?: boolean;
}>) {
	const [style, setStyle] = useAtom(lyricsStyleAtom);
	const [size, setSize] = useAtom(lyricsSizeAtom);
	const [align, setAlign] = useAtom(lyricsAlignAtom);
	const [highlight, setHighlight] = useAtom(lyricsHighlightAtom);
	const setFullscreen = useSetAtom(fullscreenPlayerAtom);
	// Lyrics that can't be timed are shown as a list whatever was chosen, and the button says so.
	const shown: LyricStyle = timed ? style : 'list';
	const current = LYRIC_STYLES.find((option) => option.id === shown) ?? LYRIC_STYLES[0];
	const CurrentIcon = ICONS[current.id];
	// In the full screen player's top bar the buttons are the size of the bar's others and sit at its right edge.
	const buttonSize = inFullscreen ? 'md' : 'sm';
	const iconSize = inFullscreen ? 22 : 20;
	const placement = inFullscreen ? 'bottom-end' : 'bottom-start';

	return (
		<Flex align='center' gap='2px' h='40px' flexShrink={0}>
			<Menu isLazy placement={placement}>
				{/* A ghost button, like the ones in the player bar. */}
				<MenuButton
					as={Button}
					variant='ghost'
					size={buttonSize}
					leftIcon={<CurrentIcon size={iconSize} />}
					rightIcon={<MdExpandMore size={iconSize} />}
					aria-label='Lyrics style'
					isDisabled={!ready}
				>
					{current.label}
				</MenuButton>
				<Portal>
					<MenuList
						{...menuSurface}
						zIndex={1500}
						p='8px'
						w='min(300px, calc(100vw - 24px))'
						display='grid'
						gridTemplateColumns='repeat(2, 1fr)'
						gap='6px'
					>
						{LYRIC_STYLES.map((option) => {
							const Icon = ICONS[option.id];
							const selected = option.id === shown;
							const off = !timed && option.id !== 'list';
							return (
								<MenuItem
									key={option.id}
									onClick={() => setStyle(option.id)}
									isDisabled={off}
									aria-checked={selected}
									bg={selected ? '#FFFFFF26' : '#FFFFFF0D'}
									_hover={{ bg: selected ? '#FFFFFF33' : '#FFFFFF1A' }}
									_focus={{ bg: selected ? '#FFFFFF33' : '#FFFFFF1A' }}
									borderRadius='10px'
									border='1px solid'
									borderColor={selected ? '#FFFFFF66' : 'transparent'}
									p='12px 8px'
									display='flex'
									flexDirection='column'
									alignItems='center'
									justifyContent='flex-start'
									gap='6px'
								>
									<Icon size={26} />
									<Text fontSize='13px' fontWeight='semibold' lineHeight='1.1'>
										{option.label}
									</Text>
									<Text fontSize='11px' opacity={0.65} lineHeight='1.2' textAlign='center'>
										{option.hint}
									</Text>
								</MenuItem>
							);
						})}
						{!timed && (
							<Text gridColumn='1 / -1' fontSize='xs' opacity={0.7} px='4px' textAlign='center'>
								These lyrics aren't timed, so they can only be a list.
							</Text>
						)}
					</MenuList>
				</Portal>
			</Menu>
			<Popover isLazy placement={placement} gutter={8}>
				<PopoverTrigger>
					<IconButton
						variant='ghost'
						size={buttonSize}
						aria-label='Lyrics settings'
						icon={<MdTune size={iconSize} />}
					/>
				</PopoverTrigger>
				<Portal>
					<PopoverContent {...menuSurface} w='min(300px, calc(100vw - 24px))' zIndex={1500}>
						<PopoverBody p='14px'>
							<Flex direction='column' gap='16px'>
								<Flex align='center' justify='space-between'>
									<Heading size='sm'>Lyrics</Heading>
									<Button
										size='xs'
										variant='ghost'
										isDisabled={size === 1 && align === 'left' && highlight}
										onClick={() => {
											setSize(1);
											setAlign('left');
											setHighlight(true);
										}}
									>
										Reset
									</Button>
								</Flex>
								<Choices
									label='Size'
									value={size}
									choices={LYRIC_SIZES.map((o) => ({ value: o.id as number, label: o.label }))}
									onChange={setSize}
								/>
								<Choices
									label='Lines'
									value={align}
									choices={[
										{ value: 'left' as LyricAlign, label: 'Left' },
										{ value: 'center' as LyricAlign, label: 'Centred' }
									]}
									onChange={setAlign}
								/>
									{shown === 'list' && (
										<Choices
											label='Current line'
											value={highlight ? 'on' : 'off'}
											choices={[
												{ value: 'on', label: 'Highlighted' },
												{ value: 'off', label: 'Plain' }
											]}
											onChange={(value) => setHighlight(value === 'on')}
										/>
									)}
							</Flex>
						</PopoverBody>
					</PopoverContent>
				</Portal>
			</Popover>
			{!inFullscreen && (
				<IconButton
					variant='ghost'
					size='sm'
					aria-label='Full screen player'
					icon={<MdFullscreen size={20} />}
					onClick={() => setFullscreen(true)}
				/>
			)}
		</Flex>
	);
}
