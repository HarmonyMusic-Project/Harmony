'use client';

import {
	Progress as Bar,
	Box,
	Button,
	Flex,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Spinner,
	Text
} from '@chakra-ui/react';
import { useAtom } from 'jotai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MdCheck, MdErrorOutline, MdRadioButtonUnchecked } from 'react-icons/md';
import { downloadAtom } from '../../atoms/DownloadAtom';
import {
	BITRATES,
	type Bitrate,
	CancelledError,
	FORMATS,
	type FormatId,
	type Progress,
	type Step,
	convertSong,
	estimateBytes,
	formatSupport,
	saveFile
} from '../../util/convertAudio';

type Phase =
	| { name: 'pick' }
	| { name: 'working'; progress: Progress; reached: Step[]; startedAt: number; cover: boolean | null }
	| { name: 'done'; fileName: string; size: number }
	| { name: 'error'; message: string };

const STEPS: Step[] = ['fetch', 'encoder', 'cover', 'convert', 'save'];

const megabytes = (bytes: number) =>
	bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
const clock = (ms: number) => {
	const seconds = Math.max(0, Math.round(ms / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Which container to save a song as, and the conversion to it (in the browser), with its steps shown as they go. */
export default function DownloadModal() {
	const [media, setMedia] = useAtom(downloadAtom);
	const [format, setFormat] = useState<FormatId>('m4a');
	const [kbps, setKbps] = useState<Bitrate>(192);
	const [support, setSupport] = useState<Record<FormatId, boolean> | null>(null);
	const [phase, setPhase] = useState<Phase>({ name: 'pick' });
	const [now, setNow] = useState(0);
	const controller = useRef<AbortController | null>(null);
	// The song as fetched, so converting it again (another format, or a retry) doesn't fetch it again.
	const fetched = useRef<{ id: string; blob: Blob } | null>(null);
	const result = useRef<{ blob: Blob; fileName: string } | null>(null);

	const id = media?.id;
	useEffect(() => {
		controller.current?.abort();
		controller.current = null;
		fetched.current = null;
		result.current = null;
		setPhase({ name: 'pick' });
		if (!id) return;
		let live = true;
		void formatSupport().then((found) => live && setSupport(found));
		return () => {
			live = false;
		};
	}, [id]);

	// A running clock for the elapsed time and the estimate.
	const working = phase.name === 'working';
	useEffect(() => {
		if (!working) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 500);
		return () => clearInterval(timer);
	}, [working]);

	const cancel = useCallback(() => {
		controller.current?.abort();
		controller.current = null;
		setPhase({ name: 'pick' });
	}, []);

	// Closing the window stops the work, rather than leaving it to run unseen.
	const close = () => {
		controller.current?.abort();
		controller.current = null;
		setMedia(null);
	};

	const start = async () => {
		if (!media) return;
		const abort = new AbortController();
		controller.current = abort;
		// The clock for the estimate starts with the conversion itself, not with the fetch before it.
		let startedAt = Date.now();
		let converting = false;
		let cover: boolean | null = null;
		let reached: Step[] = [];
		const update = (progress: Progress) => {
			if (abort.signal.aborted) return;
			if (!reached.includes(progress.step)) reached = [...reached, progress.step];
			if (progress.step === 'convert' && !converting) {
				converting = true;
				startedAt = Date.now();
			}
			if (progress.cover !== undefined) cover = progress.cover;
			setPhase({ name: 'working', progress, reached, startedAt, cover });
		};
		update({ step: 'fetch', fraction: 0, bytes: 0, total: null });
		try {
			const known = fetched.current?.id === media.id ? fetched.current.blob : null;
			const out = await convertSong({
				media,
				format,
				kbps,
				signal: abort.signal,
				onProgress: update,
				source: known
			});
			if (abort.signal.aborted) return;
			fetched.current = { id: media.id, blob: out.source };
			update({ step: 'save', fraction: null });
			result.current = out;
			saveFile(out.blob, out.fileName);
			setPhase({ name: 'done', fileName: out.fileName, size: out.blob.size });
		} catch (error) {
			if (abort.signal.aborted || error instanceof CancelledError) return;
			setPhase({
				name: 'error',
				message: error instanceof Error && error.message ? error.message : 'The conversion failed.'
			});
		} finally {
			if (controller.current === abort) controller.current = null;
		}
	};

	const chosen = FORMATS.find((entry) => entry.id === format)!;
	const seconds = media?.duration ?? 0;
	const heavy = (format === 'wav' || format === 'flac') && seconds > 20 * 60;

	return (
		<Modal isOpen={!!media} onClose={close} isCentered size='md' scrollBehavior='inside'>
			<ModalOverlay bg='#00000080' />
			<ModalContent
				bg='#1c1c1cf2'
				color='#fff'
				borderRadius='14px'
				border='1px solid #FFFFFF14'
				backdropFilter='blur(32px) saturate(1.3)'
				mx='14px'
			>
				<ModalHeader fontSize='lg' pb='4px'>
					Download
				</ModalHeader>
				<ModalCloseButton />
				<ModalBody pb='8px'>
					{media && (
						<Text fontSize='sm' opacity={0.65} noOfLines={1} mb='10px'>
							{media.artist.name} - {media.name}
						</Text>
					)}

					{phase.name === 'pick' && (
						<>
							<Box maxH='46vh' overflowY='auto'>
								{FORMATS.map((entry) => {
									const available = support ? support[entry.id] : entry.id === 'm4a';
									const selected = entry.id === format;
									return (
										<Flex
											key={entry.id}
											as='button'
											w='100%'
											align='center'
											gap='12px'
											px='10px'
											py='9px'
											borderRadius='8px'
											textAlign='left'
											bg={selected ? '#FFFFFF1F' : 'transparent'}
											opacity={available ? 1 : 0.4}
											cursor={available ? 'pointer' : 'not-allowed'}
											_hover={available && !selected ? { bg: '#FFFFFF14' } : undefined}
											onClick={() => available && setFormat(entry.id)}
											aria-pressed={selected}
											aria-disabled={!available}
										>
											<Box flex={1} minW={0}>
												<Flex align='baseline' gap='8px'>
													<Text fontWeight={700}>{entry.label}</Text>
													<Text fontSize='xs' opacity={0.6} noOfLines={1}>
														{entry.blurb}
													</Text>
												</Flex>
												<Text fontSize='xs' opacity={0.75}>
													{available ? entry.note : "This browser can't make it."}
												</Text>
											</Box>
											<Box textAlign='right' flexShrink={0}>
												<Text
													fontSize='xs'
													fontWeight={600}
													color={entry.reencodes ? '#ffd27a' : '#8ee6a6'}
												>
													{entry.reencodes ? 'Re-encodes' : 'No quality loss'}
												</Text>
												{seconds > 0 && (
													<Text fontSize='xs' opacity={0.6}>
														about {megabytes(estimateBytes(entry.id, seconds, kbps))}
													</Text>
												)}
											</Box>
										</Flex>
									);
								})}
							</Box>

							{chosen.lossy && (
								<Flex align='center' gap='8px' mt='12px' px='10px'>
									<Text fontSize='sm' opacity={0.75} flex={1}>
										Quality
									</Text>
									{BITRATES.map((rate) => (
										<Button
											key={rate}
											size='xs'
											variant='ghost'
											bg={rate === kbps ? '#FFFFFF24' : undefined}
											onClick={() => setKbps(rate)}
										>
											{rate} kbps
										</Button>
									))}
								</Flex>
							)}
							{heavy && (
								<Text fontSize='xs' opacity={0.75} mt='10px' px='10px'>
									A song this long makes a big file, and needs that much memory while it is made.
								</Text>
							)}
						</>
					)}

					{phase.name === 'working' && (
						<Box>
							{STEPS.map((step) => {
								const here = phase.progress.step === step;
								const passed = phase.reached.includes(step) && !here;
								const waiting = !phase.reached.includes(step);
								return (
									<Flex key={step} align='center' gap='10px' py='6px' opacity={waiting ? 0.4 : 1}>
										{passed ? (
											<MdCheck fontSize='20px' color='#8ee6a6' />
										) : here ? (
											<Spinner size='xs' />
										) : (
											<MdRadioButtonUnchecked fontSize='20px' />
										)}
										<Box flex={1}>
											<Text fontSize='sm' fontWeight={here ? 700 : 500}>
												{stepLabel(step, format, phase, passed)}
											</Text>
											{here && (step === 'fetch' || step === 'convert') && (
												<>
													<Bar
														mt='6px'
														size='xs'
														borderRadius='full'
														bg='#FFFFFF1F'
														colorScheme='gray'
														value={(phase.progress.fraction ?? 0) * 100}
														isIndeterminate={phase.progress.fraction === null}
													/>
													<Text fontSize='xs' opacity={0.65} mt='4px'>
														{stepDetail(step, phase, now)}
													</Text>
												</>
											)}
										</Box>
									</Flex>
								);
							})}
						</Box>
					)}

					{phase.name === 'done' && (
						<Flex align='center' gap='10px' py='10px'>
							<MdCheck fontSize='26px' color='#8ee6a6' />
							<Box minW={0}>
								<Text fontWeight={700}>Saved</Text>
								<Text fontSize='sm' opacity={0.7} noOfLines={2}>
									{phase.fileName} ({megabytes(phase.size)})
								</Text>
							</Box>
						</Flex>
					)}

					{phase.name === 'error' && (
						<Flex align='center' gap='10px' py='10px'>
							<MdErrorOutline fontSize='26px' color='#ff8a8a' />
							<Box minW={0}>
								<Text fontWeight={700}>That didn't work</Text>
								<Text fontSize='sm' opacity={0.7}>
									{phase.message}
								</Text>
							</Box>
						</Flex>
					)}
				</ModalBody>
				<ModalFooter gap='8px' pt='8px'>
					{phase.name === 'pick' && (
						<>
							<Button variant='ghost' onClick={close}>
								Close
							</Button>
							<Button onClick={() => void start()}>Convert and save</Button>
						</>
					)}
					{phase.name === 'working' && <Button onClick={cancel}>Cancel</Button>}
					{phase.name === 'done' && (
						<>
							<Button
								variant='ghost'
								onClick={() => result.current && saveFile(result.current.blob, result.current.fileName)}
							>
								Save again
							</Button>
							<Button variant='ghost' onClick={() => setPhase({ name: 'pick' })}>
								Another format
							</Button>
							<Button onClick={close}>Done</Button>
						</>
					)}
					{phase.name === 'error' && (
						<>
							<Button variant='ghost' onClick={() => setPhase({ name: 'pick' })}>
								Back
							</Button>
							<Button onClick={() => void start()}>Try again</Button>
						</>
					)}
				</ModalFooter>
			</ModalContent>
		</Modal>
	);
}

function stepLabel(step: Step, format: FormatId, phase: Extract<Phase, { name: 'working' }>, passed: boolean) {
	switch (step) {
		case 'fetch':
			return passed ? 'Audio fetched' : 'Fetching the audio';
		case 'encoder':
			return passed ? 'Encoder ready' : 'Loading the encoder';
		case 'cover':
			return passed
				? phase.cover === false
					? 'Tags ready (no cover found)'
					: 'Tags and cover ready'
				: 'Getting the cover and tags';
		case 'convert': {
			const info = FORMATS.find((entry) => entry.id === format);
			return passed
				? 'Converted'
				: info?.reencodes
					? `Converting to ${info.label}`
					: 'Writing the M4A, with its tags';
		}
		case 'save':
			return 'Saving the file';
	}
}

function stepDetail(step: Step, phase: Extract<Phase, { name: 'working' }>, now: number) {
	const { progress } = phase;
	if (step === 'fetch') {
		const got = megabytes(progress.bytes ?? 0);
		return progress.total
			? `${got} of ${megabytes(progress.total)} (${Math.round((progress.fraction ?? 0) * 100)}%)`
			: got;
	}
	const fraction = progress.fraction ?? 0;
	const elapsed = now - phase.startedAt;
	const percent = `${Math.round(fraction * 100)}%`;
	return fraction > 0.03
		? `${percent}, ${clock(elapsed)} elapsed, about ${clock((elapsed / fraction) * (1 - fraction))} left`
		: percent;
}
