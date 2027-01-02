import {
	Button,
	Divider,
	Flex,
	Heading,
	IconButton,
	Popover,
	PopoverBody,
	PopoverContent,
	PopoverTrigger,
	Portal,
	Text,
	useDisclosure
} from '@chakra-ui/react';
import { useAtomValue } from 'jotai';
import { useRef, useState } from 'react';
import { MdAccountCircle, MdAudioFile, MdFolderOpen, MdLibraryMusic, MdLogout } from 'react-icons/md';
import { accountAtom } from '../../atoms/AccountAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { sessionAtom } from '../../atoms/SessionAtom';
import { useLocalFiles } from '../../hooks/useLocalFiles';
import { useAccountActions } from '../../hooks/useAccountSync';
import { useCloseOnOutsideClick } from '../../hooks/useCloseOnOutsideClick';
import { useNav } from '../../hooks/useNav';
import { accountBridge, canSignInWithCookies } from '../../util/account';
import { menuSurface } from '../../util/surface';
import PersonAvatar from '../general/PersonAvatar';
import CookieLoginModal from './CookieLoginModal';

const primary = { bg: 'white', color: 'black', borderRadius: 'full', _hover: { bg: '#E5E5E5' }, _active: { bg: '#D5D5D5' } };
const secondary = { variant: 'outline', borderRadius: 'full' } as const;

/**
 * Sign in with Google, in the desktop app only: a browser can't hold the account's session. Signed in, the Home and
 * the Library are the person's own.
 */
export default function AccountMenu() {
	const account = useAtomValue(accountAtom);
	const { openFiles, openFolder } = useLocalFiles();
	const inSession = !!useAtomValue(sessionAtom);
	const isActivity = useAtomValue(discordActivityStatusAtom).isActivity;
	const { signIn, signOut } = useAccountActions();
	const { openLibrary } = useNav();
	const [busy, setBusy] = useState(false);
	const { isOpen, onOpen, onClose } = useDisclosure();
	const cookies = useDisclosure();
	const triggerRef = useRef<HTMLButtonElement>(null);
	const contentRef = useRef<HTMLElement>(null);
	// Pressing anywhere else closes it, whatever the page under the press does with it.
	useCloseOnOutsideClick(isOpen, onClose, [triggerRef, contentRef]);

	// A browser, a version of the app from before accounts, or a computer the app can't sign in on: only the local files are here.
	const hasAccount = !!accountBridge() && (account.status === 'in' || account.canSignIn || canSignInWithCookies());
	if (!hasAccount && isActivity) return null;

	const signedIn = account.status === 'in';
	const run = async (action: () => Promise<unknown>) => {
		setBusy(true);
		try {
			await action();
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
		<Popover placement='bottom-end' isOpen={isOpen} onOpen={onOpen} onClose={onClose}>
			{() => (
				<>
					<PopoverTrigger>
						<IconButton
							ref={triggerRef}
							flexShrink={0}
							icon={
								signedIn && account.info ? (
									<PersonAvatar seed={account.info.name} name={account.info.name} photo={account.info.photo} size={28} />
								) : (
									<MdAccountCircle size={22} />
								)
							}
							aria-label='Account'
						/>
					</PopoverTrigger>
					<Portal>
						<PopoverContent ref={contentRef} {...menuSurface} w='300px'>
							<PopoverBody display='flex' flexDirection='column' gap='12px' p='14px'>
								<Heading size='sm'>Local files</Heading>
								<Flex gap='8px'>
									<Button size='sm' {...secondary} flex={1} leftIcon={<MdAudioFile size={18} />} isDisabled={inSession} onClick={() => { onClose(); void openFiles(); }}>
										Open files
									</Button>
									<Button size='sm' {...secondary} flex={1} leftIcon={<MdFolderOpen size={18} />} isDisabled={inSession} onClick={() => { onClose(); void openFolder(); }}>
										Open folder
									</Button>
								</Flex>
								<Text fontSize='xs' opacity={0.5}>
									{inSession
										? 'Local files only exist on this device, so they can’t be played in a session. Leave the session to open them.'
										: 'Or drop files or folders on the window. They are played from this device and never uploaded.'}
								</Text>
								{hasAccount && <Divider borderColor='#FFFFFF1A' />}
								{!hasAccount ? null : signedIn ? (
									<>
										<Flex align='center' gap='10px' p='8px' borderRadius='10px' bg='#FFFFFF10'>
											<PersonAvatar seed={account.info?.name ?? ''} name={account.info?.name} photo={account.info?.photo} />
											<Flex direction='column' minW={0}>
												<Text fontSize='sm' fontWeight={600} noOfLines={1}>
													{account.info?.name ?? 'Signed in'}
												</Text>
												{account.info?.handle && (
													<Text fontSize='xs' opacity={0.65} noOfLines={1}>
														{account.info.handle}
													</Text>
												)}
											</Flex>
										</Flex>
										<Button
											size='sm'
											{...primary}
											leftIcon={<MdLibraryMusic size={18} />}
											onClick={() => {
												openLibrary();
												onClose();
											}}
										>
											Library
										</Button>
										<Button size='sm' {...secondary} leftIcon={<MdLogout />} isLoading={busy} onClick={() => run(signOut)}>
											Sign out
										</Button>
									</>
								) : (
									<>
										<Heading size='sm'>Your account</Heading>
										<Text fontSize='sm' opacity={0.65}>
											{account.status === 'lapsed'
												? 'Your Google session ended. Sign in again to get your own Home and Library back.'
												: 'Sign in with Google to get your own Home and Library.'}
										</Text>
										{account.canSignIn && (
											<Button size='sm' {...primary} isLoading={busy} onClick={() => run(signIn)}>
												Sign in with Google
											</Button>
										)}
										{canSignInWithCookies() && (
											<Button
												size='xs'
												variant='link'
												fontWeight={400}
												opacity={0.6}
												_hover={{ opacity: 1, textDecoration: 'none' }}
												alignSelf='center'
												onClick={() => {
													onClose();
													cookies.onOpen();
												}}
											>
												{account.canSignIn ? 'Use cookies instead' : 'Sign in with cookies'}
											</Button>
										)}
										<Text fontSize='xs' opacity={0.5}>
											You sign in on Google's own page. The session stays on this computer. This isn't an official YouTube feature, so
											Google could ask you to confirm it's you, or restrict the account: a separate one is the safest choice.
										</Text>
									</>
								)}
							</PopoverBody>
						</PopoverContent>
					</Portal>
				</>
			)}
		</Popover>
		<CookieLoginModal isOpen={cookies.isOpen} onClose={cookies.onClose} />
		</>
	);
}
