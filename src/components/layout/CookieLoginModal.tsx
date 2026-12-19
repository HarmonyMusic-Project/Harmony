'use client';

import {
	Box,
	Button,
	Collapse,
	Flex,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Text,
	Textarea,
	useToast
} from '@chakra-ui/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
	MdCheckCircle,
	MdErrorOutline,
	MdFolderOpen,
	MdInfoOutline,
	MdRadioButtonUnchecked,
	MdWarningAmber
} from 'react-icons/md';
import { useAccountActions } from '../../hooks/useAccountSync';
import { parseCookies } from '../../util/cookieParser';

const FAILURES = {
	invalid:
		"YouTube didn't accept these cookies. They may have expired or been signed out: copy fresh ones from a tab that is signed in to music.youtube.com.",
	failed: "Couldn't reach YouTube Music to check them. Check your connection and try again."
} as const;

const field = {
	bg: '#FFFFFF14',
	_hover: { bg: '#FFFFFF1A' },
	_focus: { bg: '#FFFFFF1A', borderColor: '#FFFFFF40' }
} as const;

/** Signing in with cookies copied from the person's own browser: the secondary way, for when Google's sign-in page won't do. */
export default function CookieLoginModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
	const { signInWithCookies } = useAccountActions();
	const toast = useToast();
	const [text, setText] = useState('');
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [help, setHelp] = useState(false);
	const [dragging, setDragging] = useState(false);
	const fileRef = useRef<HTMLInputElement>(null);

	// The cookies are the account's keys: nothing of them stays once the panel is closed.
	useEffect(() => {
		if (isOpen) return;
		setText('');
		setFailure(null);
		setBusy(false);
		setHelp(false);
	}, [isOpen]);

	const parsed = useMemo(() => (text.trim() ? parseCookies(text) : null), [text]);

	const readFile = async (file: File | undefined) => {
		if (!file) return;
		if (file.size > 1_000_000) {
			setFailure('That file is too big to be cookies.');
			return;
		}
		setFailure(null);
		setText(await file.text());
	};

	const submit = async () => {
		if (!parsed?.ok || !parsed.valid || busy) return;
		setBusy(true);
		setFailure(null);
		const result = await signInWithCookies(parsed.cookies);
		setBusy(false);
		if (result.ok) {
			toast({ status: 'success', variant: 'subtle', position: 'top', title: 'Signed in with your cookies' });
			onClose();
		} else {
			setFailure(FAILURES[result.reason]);
		}
	};

	const ready = !!parsed?.ok && parsed.valid;

	return (
		<Modal isOpen={isOpen} onClose={onClose} isCentered size='lg' scrollBehavior='inside'>
			<ModalOverlay bg='#00000080' />
			<ModalContent
				bg='#1c1c1cf2'
				color='#fff'
				borderRadius='14px'
				border='1px solid #FFFFFF14'
				backdropFilter='blur(32px) saturate(1.3)'
				mx='14px'
			>
				<ModalHeader fontSize='lg' pb='2px'>
					Sign in with cookies
				</ModalHeader>
				<ModalCloseButton />
				<ModalBody display='flex' flexDirection='column' gap='12px' pb='8px'>
					<Flex gap='8px' align='flex-start' p='10px' borderRadius='10px' bg='#FFD54A14' color='#FFE08A'>
						<Box mt='2px' flexShrink={0}>
							<MdWarningAmber size={18} />
						</Box>
						<Text fontSize='xs' lineHeight='1.5'>
							Cookies give full access to your account. Only paste ones from your own browser, and never
							share them.
						</Text>
					</Flex>

					<Box
						onDragOver={(event) => {
							event.preventDefault();
							setDragging(true);
						}}
						onDragLeave={() => setDragging(false)}
						onDrop={(event) => {
							event.preventDefault();
							setDragging(false);
							void readFile(event.dataTransfer.files[0]);
						}}
					>
						<Textarea
							value={text}
							onChange={(event) => {
								setText(event.target.value);
								setFailure(null);
							}}
							placeholder={
								'Paste your cookies here, or drop a file.\nJSON, a Cookie header, or cookies.txt.'
							}
							rows={6}
							resize='none'
							variant='filled'
							fontFamily='mono'
							fontSize='xs'
							spellCheck={false}
							autoComplete='off'
							autoCorrect='off'
							autoCapitalize='off'
							aria-label='Cookies'
							outline={dragging ? '2px dashed #FFFFFF60' : undefined}
							{...field}
						/>
					</Box>

					<Flex align='center' justify='space-between' gap='8px'>
						<Button
							size='xs'
							variant='ghost'
							leftIcon={<MdFolderOpen size={16} />}
							onClick={() => fileRef.current?.click()}
						>
							Choose a file
						</Button>
						<input
							ref={fileRef}
							type='file'
							accept='.txt,.json,.cookies,text/plain,application/json'
							hidden
							onChange={(event) => {
								void readFile(event.target.files?.[0]);
								event.target.value = '';
							}}
						/>
						<Button
							size='xs'
							variant='ghost'
							opacity={0.75}
							leftIcon={<MdInfoOutline size={16} />}
							aria-expanded={help}
							onClick={() => setHelp((open) => !open)}
						>
							How to get your cookies
						</Button>
					</Flex>

					<Collapse in={help} animateOpacity>
						<Box fontSize='xs' lineHeight='1.6' opacity={0.75} p='10px' borderRadius='10px' bg='#FFFFFF0D'>
							<Text>
								1. Open music.youtube.com in your browser, signed in. A private window you close
								afterwards keeps the cookies from being replaced.
							</Text>
							<Text>
								2. With an extension such as Cookie-Editor, export the cookies as JSON, or in your
								browser's developer tools, copy the Cookie request header of any request to
								music.youtube.com.
							</Text>
							<Text>3. Paste it here. The format is detected for you.</Text>
						</Box>
					</Collapse>

					{parsed && !parsed.ok && (
						<Flex gap='8px' align='flex-start' color='#FF8A80' role='alert'>
							<Box mt='2px' flexShrink={0}>
								<MdErrorOutline size={18} />
							</Box>
							<Text fontSize='sm'>{parsed.error}</Text>
						</Flex>
					)}

					{parsed?.ok && (
						<Box p='10px' borderRadius='10px' bg='#FFFFFF0D' data-testid='cookie-preview'>
							<Text fontSize='sm' fontWeight={600}>
								{parsed.formatLabel}
								<Text as='span' fontWeight={400} opacity={0.65}>
									{' · '}
									{parsed.cookies.length} {parsed.cookies.length === 1 ? 'cookie' : 'cookies'} for
									YouTube
									{parsed.ignored > 0 ? `, ${parsed.ignored} others left out` : ''}
								</Text>
							</Text>
							<Flex wrap='wrap' gap='6px' mt='8px'>
								{parsed.essentials.map((essential) => {
									const color = essential.present
										? '#8BE3A0'
										: essential.required
											? '#FF8A80'
											: '#FFFFFF73';
									return (
										<Flex
											key={essential.label}
											align='center'
											gap='4px'
											px='8px'
											py='2px'
											borderRadius='full'
											bg='#FFFFFF10'
											color={color}
											fontSize='xs'
											title={essential.required ? 'Needed' : 'Helps, but not needed'}
										>
											{essential.present ? (
												<MdCheckCircle size={13} />
											) : (
												<MdRadioButtonUnchecked size={13} />
											)}
											{essential.label}
										</Flex>
									);
								})}
							</Flex>
							{!parsed.valid && (
								<Text fontSize='xs' color='#FF8A80' mt='8px' role='alert'>
									Missing {parsed.missing.join(' and ')}. Copy the cookies again from a tab signed in
									to music.youtube.com.
								</Text>
							)}
							{parsed.warnings.map((warning) => (
								<Text key={warning} fontSize='xs' opacity={0.6} mt='6px'>
									{warning}
								</Text>
							))}
						</Box>
					)}

					{failure && (
						<Flex gap='8px' align='flex-start' color='#FF8A80' role='alert'>
							<Box mt='2px' flexShrink={0}>
								<MdErrorOutline size={18} />
							</Box>
							<Text fontSize='sm'>{failure}</Text>
						</Flex>
					)}
				</ModalBody>
				<ModalFooter gap='8px'>
					<Button variant='ghost' onClick={onClose}>
						Cancel
					</Button>
					<Button
						bg='white'
						color='black'
						_hover={{ bg: '#E5E5E5' }}
						_active={{ bg: '#D5D5D5' }}
						borderRadius='full'
						isDisabled={!ready}
						isLoading={busy}
						loadingText='Checking'
						onClick={() => void submit()}
					>
						Sign in
					</Button>
				</ModalFooter>
			</ModalContent>
		</Modal>
	);
}
