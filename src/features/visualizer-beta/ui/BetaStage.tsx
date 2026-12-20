'use client';

import { Box, Text } from '@chakra-ui/react';
import { useAtomValue } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { currentMediaAtom } from '../../../atoms/CurrentMediaAtom';
import type { Media } from '../../../types/content/Media';
import { isLocalId } from '../../../util/localFiles';
import { MediaClock } from '../audio/mediaClock';
import { type PlaybackSample, audioFromTap, createDefaultPlayerAudioAdapter } from '../audio/playerAudioAdapter';
import { defaultProfile } from '../core/profiles';
import { startSession } from '../core/session';
import { STATUS_TEXT, deriveStatus } from '../core/status';
import { BETA_CONTRACT_VERSION, type QualityProfile, type SessionStatus, type TrackRef } from '../core/types';
import { type RenderCanvas, createRenderer } from '../render/createRenderer';
import { browserLoopEnv } from '../render/renderLoop';

/** How often the status line is brought up to date (React is never updated per frame). */
const STATUS_EVERY_MS = 250;

const trackOf = (media: Media | null): TrackRef | null =>
	media
		? {
				v: BETA_CONTRACT_VERSION,
				id: media.id,
				source: isLocalId(media.id) ? 'local' : 'remote',
				durationSec: Number.isFinite(media.duration) && media.duration > 0 ? media.duration : null
			}
		: null;

/**
 * The BETA's own stage: a canvas of its own (the base render, with fixed demo data, nothing musical yet) and a line saying what state it is in. It reads the player
 * through the read-only adapter (the element's clock and the existing analyser, see `audio/playerAudioAdapter.ts`) and
 * changes nothing of the audio. The classic stage is not mounted while this is.
 */
export default function BetaStage() {
	const host = useRef<HTMLDivElement>(null);
	const media = useAtomValue(currentMediaAtom);
	const track = useRef<TrackRef | null>(trackOf(media));
	track.current = trackOf(media);
	const [status, setStatus] = useState<SessionStatus>('idle');

	useEffect(() => {
		const box = host.current;
		if (!box) return;
		const adapter = createDefaultPlayerAudioAdapter(() => track.current);
		const clock = new MediaClock();
		const sample: PlaybackSample = { positionSec: 0, rate: 1, state: 'idle', discontinuityId: 0 };
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

		let stopSession: (() => void) | null = null;
		let element: HTMLCanvasElement | null = null;
		const attach = (profile: QualityProfile): HTMLCanvasElement => {
			stopSession?.();
			element?.remove();
			const next = document.createElement('canvas');
			next.setAttribute('aria-hidden', 'true');
			next.style.cssText = 'width:100%;height:100%;display:block';
			box.appendChild(next);
			element = next;
			stopSession = startSession(next, profile, {
				devicePixelRatio: () => window.devicePixelRatio || 1,
				createObserver: (onResize) => {
					const observer = new ResizeObserver(onResize);
					return {
						observe: (target) => observer.observe(target as HTMLCanvasElement),
						disconnect: () => observer.disconnect()
					};
				}
			});
			return next;
		};

		const profile = defaultProfile({
			coarsePointer: window.matchMedia('(pointer: coarse)').matches,
			width: window.innerWidth
		});
		const renderer = createRenderer({
			canvas: attach(profile),
			profile,
			loopEnv: browserLoopEnv(),
			mediaUs: (now) => clock.estimateMediaAtDisplayUs(now, adapter.readInto(sample)),
			createProbeCanvas: () => document.createElement('canvas'),
			reducedMotion: () => reduced.matches,
			devicePixelRatio: () => window.devicePixelRatio || 1,
			replaceCanvas: (next) => attach(next) as RenderCanvas
		});

		const check = () => {
			if (document.hidden) return;
			adapter.getSnapshot();
			const audio = audioFromTap(adapter.acquireAnalysisTap().status());
			setStatus(deriveStatus({ audio, failed: renderer.getState().status === 'failed' }));
		};
		check();
		const timer = window.setInterval(check, STATUS_EVERY_MS);
		return () => {
			window.clearInterval(timer);
			renderer.dispose();
			stopSession?.();
			element?.remove();
			adapter.dispose();
		};
	}, []);

	return (
		<Box position='absolute' inset={0}>
			<div ref={host} style={{ position: 'absolute', inset: 0 }} />
			<Box
				position='absolute'
				inset={0}
				display='flex'
				alignItems='center'
				justifyContent='center'
				pointerEvents='none'
			>
				<Text role='status' aria-live='polite' fontSize='sm' opacity={0.7} textAlign='center' px='24px'>
					{STATUS_TEXT[status]}
				</Text>
			</Box>
		</Box>
	);
}
