import {
	Avatar,
	AvatarGroup,
	Button,
	Flex,
	Heading,
	IconButton,
	Input,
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
import { MdCheck, MdGroupAdd, MdLink, MdLogout, MdOpenInNew, MdStar } from 'react-icons/md';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { hostIDAtom } from '../../atoms/HostIDAtom';
import { participantsAtom } from '../../atoms/ParticipantsAtom';
import { sessionAtom } from '../../atoms/SessionAtom';
import { userIDAtom } from '../../atoms/UserIDAtom';
import { useCloseOnOutsideClick } from '../../hooks/useCloseOnOutsideClick';
import { useFlash } from '../../hooks/useFlash';
import { copyText, parseSessionCode, sessionUrl } from '../../util/sessionLink';
import { menuSurface } from '../../util/surface';
import { isHostAtom, session, socket } from '../general/AppFlow';

// The buttons of the artist and album pages: a white pill for the main action, an outlined one for the rest.
const primary = { bg: 'white', color: 'black', borderRadius: 'full', _hover: { bg: '#E5E5E5' }, _active: { bg: '#D5D5D5' } };
const secondary = { variant: 'outline', borderRadius: 'full' } as const;

// A person with no picture gets the plain person icon on a colour of their own, the same one every time.
const AVATAR_COLORS = ['#1A73E8', '#188038', '#D93025', '#E37400', '#A142F4', '#129EAF', '#D01884', '#5F6368'];
const colorOf = (id: string) => {
	let hash = 0;
	for (const char of String(id)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	return AVATAR_COLORS[hash % AVATAR_COLORS.length];
};

function ParticipantAvatar({ p }: { p: { id: string; name?: string; avatarURL?: string } }) {
	// Without a name Chakra draws the person icon; with a picture the name is only the fallback if it doesn't load.
	return <Avatar size='sm' src={p.avatarURL} name={p.avatarURL ? p.name : undefined} bg={colorOf(p.id)} color='white' />;
}

/** Listening is private until a session is started here, or someone else's is joined. */
export default function SessionMenu() {
	const current = useAtomValue(sessionAtom);
	const participants = useAtomValue(participantsAtom);
	const isHost = useAtomValue(isHostAtom);
	const userID = useAtomValue(userIDAtom);
	const hostID = useAtomValue(hostIDAtom);
	// In Discord the activity is the session: nothing to join or leave, only a link to let in people outside Discord.
	const isActivity = useAtomValue(discordActivityStatusAtom).isActivity;
	const [link, setLink] = useState('');
	// Shown to be copied by hand when copying it for them fails.
	const [manualLink, setManualLink] = useState('');
	const [copied, flashCopied] = useFlash();
	const [invalidLink, setInvalidLink] = useState(false);
	const { isOpen, onOpen, onClose } = useDisclosure();
	const triggerRef = useRef<HTMLButtonElement>(null);
	const contentRef = useRef<HTMLElement>(null);
	// Pressing anywhere else closes it, whatever the page under the press does with it.
	useCloseOnOutsideClick(isOpen, onClose, [triggerRef, contentRef]);

	const share = async () => {
		const url = sessionUrl(current ?? session.start(), isActivity);
		if (await copyText(url)) {
			setManualLink('');
			flashCopied();
		} else {
			setManualLink(url);
		}
	};

	// Discord asks before leaving it, then opens the session in the person's own browser.
	const openInBrowser = () => {
		if (current) void window.discordSDK?.commands.openExternalLink({ url: sessionUrl(current, true) });
	};

	const join = (event: React.FormEvent) => {
		event.preventDefault();
		const code = parseSessionCode(link);
		if (!code) {
			setInvalidLink(true);
			return;
		}
		session.join(code);
		setLink('');
		setInvalidLink(false);
	};

	return (
		<Popover placement='bottom-end' isOpen={isOpen} onOpen={onOpen} onClose={onClose}>
			<PopoverTrigger>
				{current && participants?.length ? (
					<Button ref={triggerRef} px='8px' aria-label='Session'>
						<AvatarGroup size='sm' max={2} cursor='pointer'>
							{participants.map((p) => (
								<ParticipantAvatar key={p.id} p={p} />
							))}
						</AvatarGroup>
					</Button>
				) : (
					<IconButton ref={triggerRef} icon={<MdGroupAdd size={20} />} aria-label='Session' isLoading={!!current} />
				)}
			</PopoverTrigger>
			<Portal>
				<PopoverContent ref={contentRef} {...menuSurface} w='300px'>
					<PopoverBody display='flex' flexDirection='column' gap='12px' p='14px'>
						<Heading size='sm'>Listen together</Heading>

						{current ? (
							<Flex direction='column' gap='8px' maxH='240px' overflowY='auto'>
								{participants?.map((p) => (
									// A row like the ones in the queue.
									<Flex key={p.id} align='center' gap='10px' p='8px' borderRadius='10px' bg='#FFFFFF10' flexShrink={0}>
										<ParticipantAvatar p={p} />
										<Text fontSize='sm' fontWeight={600} noOfLines={1}>
											{p.name ?? 'Anonymous'}
											{userID === p.id && ' (you)'}
										</Text>
										{hostID === p.id && <MdStar color='#FFD700' size={16} aria-label='Host' />}
										{isHost && userID !== p.id && (
											<Button
												size='xs'
												ml='auto'
												{...secondary}
												onClick={() => socket?.emit('promoteHost', p.id)}
											>
												Promote
											</Button>
										)}
									</Flex>
								))}
							</Flex>
						) : (
							<Text fontSize='sm' opacity={0.65}>
								You're listening on your own. Start a session to listen with others.
							</Text>
						)}

						{isActivity && current && (
							<>
								<Text fontSize='sm' opacity={0.65}>
									Anyone with the link can join from a browser, without Discord.
								</Text>
								<Button size='sm' flexShrink={0} {...primary} leftIcon={copied ? <MdCheck size={18} /> : <MdLink size={18} />} onClick={share}>
									{copied ? 'Link copied' : 'Copy link'}
								</Button>
								<Button size='sm' flexShrink={0} {...secondary} leftIcon={<MdOpenInNew />} onClick={openInBrowser}>
									Open in browser
								</Button>
							</>
						)}

						{manualLink && (
								<Text fontSize='sm' color='red.300' role='alert'>
									Couldn't copy the link. Select it below instead.
								</Text>
							)}
							{manualLink && (
							<Input
								variant='filled'
								size='sm'
								borderRadius='full'
								isReadOnly
								value={manualLink}
								userSelect='text'
								aria-label='Session link'
								onFocus={(e) => e.target.select()}
							/>
						)}

						{!isActivity && (
							<>
								<Button size='sm' flexShrink={0} {...primary} leftIcon={copied ? <MdCheck size={18} /> : <MdLink size={18} />} onClick={share}>
									{copied ? 'Link copied' : current ? 'Copy link' : 'Share session'}
								</Button>
								<Flex as='form' onSubmit={join} gap='8px'>
									<Input
										variant='filled'
										size='sm'
										borderRadius='full'
										focusBorderColor='#FFFFFF30'
										placeholder={current ? 'Join another: link or code' : 'Paste a link or code'}
										value={link}
										isInvalid={invalidLink}
										onChange={(e) => {
											setLink(e.target.value);
											setInvalidLink(false);
										}}
									/>
									<Button size='sm' flexShrink={0} {...secondary} type='submit' isDisabled={!link.trim()}>
										Join
									</Button>
								</Flex>
								{invalidLink && (
									<Text fontSize='sm' color='red.300' role='alert'>
										That isn't a session link or code.
									</Text>
								)}
								{current && (
									<Button
										size='sm'
										variant='ghost'
										borderRadius='full'
										leftIcon={<MdLogout />}
										onClick={() => session.leave()}
									>
										Leave session
									</Button>
								)}
							</>
						)}
					</PopoverBody>
				</PopoverContent>
			</Portal>
		</Popover>
	);
}
