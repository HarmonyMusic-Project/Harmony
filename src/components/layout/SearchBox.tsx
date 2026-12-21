import {
	Box,
	CloseButton,
	Flex,
	IconButton,
	Input,
	InputGroup,
	InputLeftElement,
	InputRightElement,
	Portal,
	SlideFade,
	Text
} from '@chakra-ui/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MdClose, MdHistory, MdSearch } from 'react-icons/md';
import { useDebounce } from '../../hooks/useDebounce';
import { api } from '../../util/api';
import { forgetSearch, rememberSearch, useSearchHistory } from '../../util/searchHistory';
import { menuSurface } from '../../util/surface';

type Entry = { text: string; history: boolean };
const SHOWN = 8;

/** The search box: below it, what was searched before (while it is empty) and what YouTube Music suggests as you type. */
export default function SearchBox({
	value,
	onChange,
	onSearch
}: Readonly<{
	value: string;
	onChange: (value: string) => void;
	/** Enter, or a suggestion picked: this is what is wanted, with no waiting to see if there is more to come. */
	onSearch: (value: string) => void;
}>) {
	const history = useSearchHistory();
	const [focused, setFocused] = useState(false);
	const [active, setActive] = useState(-1);
	const [suggested, setSuggested] = useState<{ for: string; list: string[] }>({ for: '', list: [] });
	const input = useRef<HTMLInputElement>(null);
	const box = useRef<HTMLDivElement>(null);
	// Drawn outside the navbar, which blurs what is behind it and so would stop this list blurring the page under it.
	const [place, setPlace] = useState<{ top: number; left: number; width: number } | null>(null);

	const typed = value.trim();
	const settled = useDebounce(typed, 150) as string;

	useEffect(() => {
		if (!settled) return;
		let current = true;
		void api.content.searchSuggestions(settled).then((list) => current && setSuggested({ for: settled, list }));
		return () => {
			current = false;
		};
	}, [settled]);

	const entries = useMemo<Entry[]>(() => {
		if (!typed) return history.slice(0, SHOWN).map((text) => ({ text, history: true }));
		const lower = typed.toLowerCase();
		// What was searched that starts the same way, then YouTube's suggestions for what is typed (those of an earlier
		// moment stay until the new ones come, so the list doesn't blink).
		const past = history.filter((entry) => entry.toLowerCase().startsWith(lower) && entry.toLowerCase() !== lower).slice(0, 3);
		const taken = new Set(past.map((entry) => entry.toLowerCase()));
		const fresh = suggested.list.filter((entry) => entry.toLowerCase() !== lower && !taken.has(entry.toLowerCase()));
		return [...past.map((text) => ({ text, history: true })), ...fresh.map((text) => ({ text, history: false }))].slice(0, SHOWN);
	}, [typed, history, suggested]);

	useEffect(() => setActive(-1), [typed, entries.length]);

	const choose = (text: string) => {
		onChange(text);
		onSearch(text);
		rememberSearch(text);
		setFocused(false);
		input.current?.blur();
	};

	const open = focused && entries.length > 0;

	useLayoutEffect(() => {
		if (!open) return;
		const measure = () => {
			const rect = box.current?.getBoundingClientRect();
			if (rect) setPlace({ top: rect.bottom + 8, left: rect.left, width: rect.width });
		};
		measure();
		window.addEventListener('resize', measure);
		return () => window.removeEventListener('resize', measure);
	}, [open]);

	return (
		<Box ref={box} position='relative' w='400px' maxW='100%'>
			<InputGroup>
				<InputLeftElement pointerEvents='none'>
					<MdSearch fontSize='22px' />
				</InputLeftElement>
				<Input
					ref={input}
					variant='filled'
					focusBorderColor='#FFFFFF30'
					placeholder='Search anything...'
					pr='40px'
					textOverflow='ellipsis'
					autoComplete='off'
					role='combobox'
					aria-expanded={open}
					aria-autocomplete='list'
					value={value}
					onChange={(event) => onChange(event.target.value)}
					onFocus={() => setFocused(true)}
					onBlur={() => {
						setFocused(false);
						// What was left in the box counts as searched for.
						if (typed.length >= 3) rememberSearch(typed);
					}}
					onKeyDown={(event) => {
						if (event.key === 'Escape') {
							setFocused(false);
							return;
						}
						if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
							if (entries.length === 0) return;
							event.preventDefault();
							setFocused(true);
							setActive((index) => {
								const next = index + (event.key === 'ArrowDown' ? 1 : -1);
								// -1 is the box itself (nothing picked); the arrows go round it and the rows.
									return ((next + 1 + entries.length + 1) % (entries.length + 1)) - 1;
							});
						} else if (event.key === 'Enter') {
							const entry = entries[active];
							if (entry) choose(entry.text);
							else if (typed) {
								onSearch(value);
								rememberSearch(typed);
								setFocused(false);
								input.current?.blur();
							}
						}
					}}
				/>
				<SlideFade in={!!value} offsetX={8} offsetY={0} unmountOnExit>
					<InputRightElement>
						<CloseButton size='sm' onClick={() => onChange('')} />
					</InputRightElement>
				</SlideFade>
			</InputGroup>

			{open && place && (
				<Portal>
				<Box
					// The menus' glass, with its blur kept where the page's other blurs are turned off (see the layout).
					{...menuSurface}
					borderWidth='1px'
					borderRadius='md'
					boxShadow='sm'
					position='fixed'
					top={`${place.top}px`}
					left={`${place.left}px`}
					w={`${place.width}px`}
					zIndex={1500}
					py='6px'
					role='listbox'
					// A click on a row must not take the focus from the box first, or the list would close under it.
					onMouseDown={(event) => event.preventDefault()}
				>
					{!typed && (
						<Text px='14px' pt='6px' pb='4px' fontSize='xs' fontWeight='bold' opacity={0.6}>
							RECENT SEARCHES
						</Text>
					)}
					{entries.map((entry, index) => (
						<Flex
							key={`${entry.history ? 'h' : 's'}-${entry.text}`}
							role='option'
							aria-selected={index === active}
							align='center'
							gap='12px'
							px='14px'
							py='8px'
							cursor='pointer'
							bg={index === active ? '#FFFFFF1F' : 'transparent'}
							_hover={{ bg: '#FFFFFF14' }}
							onMouseEnter={() => setActive(index)}
							onClick={() => choose(entry.text)}
						>
							{entry.history ? <MdHistory fontSize='20px' opacity={0.7} /> : <MdSearch fontSize='20px' opacity={0.7} />}
							<Text flex={1} minW={0} noOfLines={1} fontSize='sm'>
								{typed && entry.text.toLowerCase().startsWith(typed.toLowerCase()) ? (
									<>
										{entry.text.slice(0, typed.length)}
										<Text as='span' fontWeight='bold'>
											{entry.text.slice(typed.length)}
										</Text>
									</>
								) : (
									entry.text
								)}
							</Text>
							{entry.history && (
								<IconButton
									size='xs'
									variant='ghost'
									aria-label={`Remove ${entry.text} from the history`}
									title='Remove from the history'
									icon={<MdClose fontSize='16px' />}
									onClick={(event) => {
										event.stopPropagation();
										forgetSearch(entry.text);
									}}
								/>
							)}
						</Flex>
					))}
				</Box>
				</Portal>
			)}
		</Box>
	);
}
