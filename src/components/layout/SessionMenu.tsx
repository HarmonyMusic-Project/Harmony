import {
	Box,
	Button,
	ButtonGroup,
	Collapse,
	Flex,
	type FlexProps,
	Heading,
	IconButton,
	Input,
	Popover,
	PopoverBody,
	PopoverContent,
	PopoverTrigger,
	Portal,
	Text,
	useBreakpointValue,
	useDisclosure
} from '@chakra-ui/react';
import { useAtomValue } from 'jotai';
import { useRef, useState } from 'react';
import {
	MdCheck,
	MdExpandMore,
	MdGroupAdd,
	MdHeadphones,
	MdLink,
	MdLogout,
	MdOpenInNew,
	MdPlaylistAdd,
	MdStar,
	MdTune
} from 'react-icons/md';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { hostIDAtom } from '../../atoms/HostIDAtom';
import { type Participant, type Role, defaultRoleAtom, participantsAtom } from '../../atoms/ParticipantsAtom';
import { sessionAtom } from '../../atoms/SessionAtom';
import { userIDAtom } from '../../atoms/UserIDAtom';
import { useCloseOnOutsideClick } from '../../hooks/useCloseOnOutsideClick';
import { useFlash } from '../../hooks/useFlash';
import { copyText, parseSessionCode, sessionUrl } from '../../util/sessionLink';
import { menuSurface } from '../../util/surface';
import { isHostAtom, myRoleAtom, session, socket } from '../general/AppFlow';
import PersonAvatar from '../general/PersonAvatar';

// The buttons of the artist and album pages: a white pill for the main action, an outlined one for the rest.
const primary = {
	bg: 'white',
	color: 'black',
	borderRadius: 'full',
	_hover: { bg: '#E5E5E5' },
	_active: { bg: '#D5D5D5' }
};
const secondary = { variant: 'outline', borderRadius: 'full' } as const;

/** What each role lets a guest do, as the session menu puts it. */
const ROLES: { role: Role; label: string; short: string; about: string; icon: React.ReactElement }[] = [
	{
		role: 'listen',
		label: 'Listens',
		short: 'Listen',
		about: 'Hears what is playing',
		icon: <MdHeadphones size={18} />
	},
	{
		role: 'queue',
		label: 'Adds songs',
		short: 'Add songs',
		about: "Queues songs, can't touch what's playing",
		icon: <MdPlaylistAdd size={18} />
	},
	{
		role: 'control',
		label: 'Full control',
		short: 'Control',
		about: 'Pauses, skips, seeks and reorders',
		icon: <MdTune size={18} />
	}
];
const roleInfo = (role: Role | undefined) => ROLES.find((r) => r.role === role) ?? (ROLES[1] as (typeof ROLES)[number]);

/** What a guest is told they can do, beside the host's name. */
const yourRole = (role: Role, host: string) =>
	role === 'control'
		? `You can play, pause, skip and reorder, like ${host}.`
		: role === 'queue'
			? `You can add songs to the queue. ${host} controls playback.`
			: `You're listening along. ${host} chooses the music.`;

/** The host's choice of a guest's role, under their row: one line per role, and handing them the session. */
function RolePicker({ p, onPicked }: Readonly<{ p: Participant; onPicked: () => void }>) {
	return (
		<Flex
			direction='column'
			gap='2px'
			p='4px'
			mt='4px'
			borderRadius='10px'
			border='1px solid #FFFFFF1A'
			role='menu'
		>
			{ROLES.map(({ role, label, about, icon }) => {
				const chosen = p.role === role;
				return (
					<Flex
						key={role}
						as='button'
						type='button'
						role='menuitemradio'
						aria-checked={chosen}
						align='center'
						gap='10px'
						p='6px 8px'
						borderRadius='8px'
						textAlign='left'
						bg={chosen ? '#FFFFFF14' : 'transparent'}
						_hover={{ bg: '#FFFFFF1A' }}
						onClick={() => {
							if (!chosen) socket?.emit('setRole', { id: p.id, role });
							onPicked();
						}}
					>
						<Box flexShrink={0} opacity={0.85}>
							{icon}
						</Box>
						<Box minW={0} flex={1}>
							<Text fontSize='sm' fontWeight={600}>
								{label}
							</Text>
							<Text fontSize='xs' color='whiteAlpha.700'>
								{about}
							</Text>
						</Box>
						{chosen && <MdCheck size={16} />}
					</Flex>
				);
			})}
			<Box h='1px' bg='#FFFFFF1A' my='2px' />
			<Flex
				as='button'
				type='button'
				role='menuitem'
				align='center'
				gap='10px'
				p='6px 8px'
				borderRadius='8px'
				textAlign='left'
				_hover={{ bg: '#FFFFFF1A' }}
				onClick={() => {
					socket?.emit('promoteHost', p.id);
					onPicked();
				}}
			>
				<Box flexShrink={0} opacity={0.85}>
					<MdStar size={18} />
				</Box>
				<Box minW={0} flex={1}>
					<Text fontSize='sm' fontWeight={600}>
						Make host
					</Text>
					<Text fontSize='xs' color='whiteAlpha.700'>
						Their player becomes the session's
					</Text>
				</Box>
			</Flex>
		</Flex>
	);
}

function ParticipantAvatar({ p, ...rest }: { p: Participant; size?: number } & FlexProps) {
	// Initials only stand in for a picture that doesn't load. A guest, who never had one, gets the person icon.
	return <PersonAvatar seed={p.id} photo={p.avatarURL} name={p.avatarURL ? p.name : undefined} {...rest} />;
}

/** Who is in the session, in the button: the first few overlapping, and how many more there are. */
function ParticipantStack({ participants }: { participants: Participant[] }) {
	// A phone's header has room for one.
	const room = useBreakpointValue({ base: 1, sm: 3 }) ?? 1;
	const more = participants.length - room;
	return (
		<Flex align='center'>
			{participants.slice(0, room).map((p, index) => (
				// The ring is the gap between one and the next.
				<ParticipantAvatar key={p.id} p={p} size={28} ml={index ? '-8px' : 0} boxShadow='0 0 0 2px #4A494C' />
			))}
			{more > 0 && (
				<Text as='span' ml='7px' mr='2px' fontSize='sm' fontWeight={600} sx={{ fontVariantNumeric: 'tabular-nums' }}>
					+{Math.min(more, 99)}
				</Text>
			)}
		</Flex>
	);
}

/** Listening is private until a session is started here, or someone else's is joined. */
export default function SessionMenu() {
	const current = useAtomValue(sessionAtom);
	const participants = useAtomValue(participantsAtom);
	const isHost = useAtomValue(isHostAtom);
	const userID = useAtomValue(userIDAtom);
	const hostID = useAtomValue(hostIDAtom);
	const myRole = useAtomValue(myRoleAtom);
	const defaultRole = useAtomValue(defaultRoleAtom);
	// The person whose role the host is choosing, if any: their choices open under their row.
	const [picking, setPicking] = useState<string | null>(null);
	const hostName = participants.find((p) => p.id === hostID)?.name ?? 'The host';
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
					<Button ref={triggerRef} px='6px' flexShrink={0} aria-label={`Session, ${participants.length} listening`}>
						<ParticipantStack participants={participants} />
					</Button>
				) : (
					<IconButton
						ref={triggerRef}
						flexShrink={0}
						icon={<MdGroupAdd size={20} />}
						aria-label='Session'
						isLoading={!!current}
					/>
				)}
			</PopoverTrigger>
			<Portal>
				<PopoverContent ref={contentRef} {...menuSurface} w='330px' maxW='calc(100vw - 16px)'>
					<PopoverBody display='flex' flexDirection='column' gap='12px' p='14px'>
						<Flex align='baseline' justify='space-between' gap='8px'>
							<Heading size='sm'>Listen together</Heading>
							{current && !!participants?.length && (
								<Text fontSize='xs' opacity={0.65}>
									{participants.length} listening
								</Text>
							)}
						</Flex>

						{/* The host decides for everyone at once; each person's own choice is under their row. */}
						{current && isHost && (
							<Flex direction='column' gap='6px'>
								<Text fontSize='xs' color='whiteAlpha.700'>
									Everyone can
								</Text>
								<ButtonGroup
									size='xs'
									isAttached
									variant='outline'
									w='100%'
									role='radiogroup'
									aria-label='What everyone can do'
								>
									{ROLES.map(({ role, short, icon }) => (
										<Button
											key={role}
											flex={1}
											role='radio'
											aria-checked={defaultRole === role}
											leftIcon={icon}
											bg={defaultRole === role ? '#FFFFFF26' : 'transparent'}
											fontWeight={defaultRole === role ? 700 : 500}
											borderRadius='full'
											onClick={() => socket?.emit('setDefaultRole', role)}
										>
											{short}
										</Button>
									))}
								</ButtonGroup>
							</Flex>
						)}

						{/* A guest is told what they can do. */}
						{current && myRole !== 'host' && participants.length > 0 && (
							<Flex
								align='center'
								gap='10px'
								p='8px 10px'
								borderRadius='10px'
								bg='#FFFFFF14'
								fontSize='sm'
								role='status'
							>
								<Box flexShrink={0}>{roleInfo(myRole).icon}</Box>
								<Text fontSize='sm'>{yourRole(myRole, hostName)}</Text>
							</Flex>
						)}

						{current ? (
							<Flex direction='column' gap='8px' maxH='320px' overflowY='auto'>
								{participants?.map((p) => {
									const isThisHost = hostID === p.id;
									const canPick = isHost && userID !== p.id;
									return (
										<Box key={p.id} flexShrink={0}>
											{/* A row like the ones in the queue. */}
											<Flex align='center' gap='10px' p='8px' borderRadius='10px' bg='#FFFFFF10'>
												<ParticipantAvatar p={p} />
												<Text fontSize='sm' fontWeight={600} noOfLines={1} flex={1} minW={0}>
													{p.name ?? 'Anonymous'}
													{userID === p.id && ' (you)'}
												</Text>
												{isThisHost ? (
													<MdStar
														color='#FFD700'
														size={16}
														aria-label='Host'
														style={{ flexShrink: 0 }}
													/>
												) : canPick ? (
													<Button
														size='xs'
														{...secondary}
														flexShrink={0}
														leftIcon={roleInfo(p.role).icon}
														rightIcon={<MdExpandMore size={16} />}
														aria-expanded={picking === p.id}
														aria-label={`${p.name ?? 'Anonymous'}: ${roleInfo(p.role).label}. Change`}
														onClick={() =>
															setPicking((open) => (open === p.id ? null : p.id))
														}
													>
														{roleInfo(p.role).label}
													</Button>
												) : (
													<Text fontSize='xs' color='whiteAlpha.700' flexShrink={0}>
														{roleInfo(p.role).label}
													</Text>
												)}
											</Flex>
											{canPick && (
												<Collapse in={picking === p.id} animateOpacity unmountOnExit>
													<RolePicker p={p} onPicked={() => setPicking(null)} />
												</Collapse>
											)}
										</Box>
									);
								})}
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
								<Button
									size='sm'
									flexShrink={0}
									{...primary}
									leftIcon={copied ? <MdCheck size={18} /> : <MdLink size={18} />}
									onClick={share}
								>
									{copied ? 'Link copied' : 'Copy link'}
								</Button>
								<Button
									size='sm'
									flexShrink={0}
									{...secondary}
									leftIcon={<MdOpenInNew />}
									onClick={openInBrowser}
								>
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
								<Button
									size='sm'
									flexShrink={0}
									{...primary}
									leftIcon={copied ? <MdCheck size={18} /> : <MdLink size={18} />}
									onClick={share}
								>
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
									<Button
										size='sm'
										flexShrink={0}
										{...secondary}
										type='submit'
										isDisabled={!link.trim()}
									>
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
