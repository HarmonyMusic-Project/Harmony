import {
	Box,
	Flex,
	Hide,
	IconButton,
	Show,
	Spacer
} from '@chakra-ui/react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { MdMenu } from 'react-icons/md';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { useIsWide } from '../../hooks/useIsWide';
import { useNav } from '../../hooks/useNav';
import { defaultMediaControls, isSidePanelClosedAtom, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import FullLogoIcon from '../icons/FullLogoIcon';
import LogoIcon from '../icons/LogoIcon';
import AccountMenu from './AccountMenu';
import SearchBox from './SearchBox';
import SessionMenu from './SessionMenu';

export default function Navbar({ searchInput, setSearchInput, onSearch }: any) {
	const isSidePanelClosed = useAtomValue(isSidePanelClosedAtom);
	const setMediaControls = useSetAtom(mediaControlsAtom);
	const setSidePanelClosed = (closed: boolean) =>
		setMediaControls((controls) => ({ ...(controls ?? defaultMediaControls), isSidePanelClosed: closed }));
	const [discordActivityStatus] = useAtom(discordActivityStatusAtom);
	const [currentMedia] = useAtom(currentMediaAtom);
	const { clear: clearPage } = useNav();
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	const isLg = useIsWide();

	const handleLogoClick = () => {
		setSearchInput('');
		clearPage();
		if (!isLg) {
			setSidePanelClosed(true);
		}
	};

	return (
		!discordActivityStatus.isOverlay && (
			<Box w='100%' p='20px' pb='0px'>
				<Flex
					w='100%'
					bg='#FFFFFF10'
					borderRadius='10px'
					px='15px'
					py='10px'
					gap='10px'
					position='relative'
					isolation='isolate'
					alignItems='center'
				>
					<Flex gap='10px' cursor='pointer' onClick={handleLogoClick} alignItems='center'>
						<Box pl='5px' minW='max-content'>
							<Hide above='sm'>
								<LogoIcon width='auto' height='28px' color='#FFFFFF' />
							</Hide>
							<Show above='sm'>
								<FullLogoIcon width='auto' height='25px' color='#FFFFFF' />
							</Show>
						</Box>
					</Flex>
					<Spacer />
					<SearchBox value={searchInput} onChange={setSearchInput} onSearch={onSearch} />

					<SessionMenu />
					<AccountMenu />

					{(Object.keys(currentPlaylist).length > 0 || currentMedia) && isSidePanelClosed && (
						<IconButton
							icon={<MdMenu />}
							aria-label='Open menu'
							onClick={() =>
								setSidePanelClosed(false)
							}
						/>
					)}
				</Flex>
			</Box>
		)
	);
}
