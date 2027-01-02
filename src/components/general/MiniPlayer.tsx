'use client';

import { useAtomValue, useSetAtom } from 'jotai';
import { type CSSProperties, memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MdPause, MdPlayArrow, MdSkipNext, MdSkipPrevious } from 'react-icons/md';
import VolumeIcon from './VolumeIcon';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { defaultMediaControls, isBusyAtom, isPlayingAtom, mediaControlsAtom, mutedAtom, volumeAtom } from '../../atoms/MediaControlAtom';
import { miniPlayerAtom } from '../../atoms/MiniPlayerAtom';
import { upNextAtom } from '../../atoms/UpNextAtom';
import { type MiniState, nativeMini } from '../../hooks/useMiniPlayer';
import { getImageUrl } from '../../util/api';
import formatDuration from '../../util/formatDuration';
import { localCoverData } from '../../util/localLibrary';
import { canControlAtom } from './AppFlow';

// The window is a page of its own with none of the app's styles, so this is all plain CSS, written for it.
const CSS = `
html,body{margin:0;height:100%;background:#121212;color:#fff;overflow:hidden;font-family:var(--mini-font)}
*{box-sizing:border-box}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;padding:0;display:grid;place-items:center;border-radius:50%}
button:disabled{opacity:.4;cursor:default}
button:not(:disabled):hover{background:#ffffff1f}
.mini{position:relative;height:100%;display:flex;flex-direction:column;gap:12px;padding:16px;isolation:isolate}
.mini-bg{position:absolute;inset:-40px;z-index:-1;background-size:cover;background-position:center;filter:blur(40px) saturate(1.4) brightness(.45);transform:scale(1.2)}
.mini-cover{flex:1;min-height:0;position:relative}
.mini-cover img{position:absolute;inset:0;margin:auto;height:100%;max-width:100%;aspect-ratio:1;object-fit:cover;border-radius:12px;box-shadow:0 10px 40px #0008}
.mini-name{font-weight:700;font-size:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mini-artist{font-size:14px;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mini-seek{display:grid;grid-template-columns:40px 1fr 40px;align-items:center;gap:10px;font-size:12px;font-variant-numeric:tabular-nums;opacity:.9}
.mini-seek span:last-child{text-align:right}
.mini-seek input,.mini-vol input{width:100%;min-width:0;accent-color:#fff;height:16px;margin:0}
.mini-controls{position:relative;display:grid;grid-template-columns:40px 1fr 40px;align-items:center;gap:10px;height:76px;padding:10px 0;margin:-10px 0}
.mini-playback{grid-column:2;display:flex;justify-content:center;align-items:center;gap:14px;transition:opacity .18s ease}
.mini-playback button{width:44px;height:44px}
.mini-playback .main{width:56px;height:56px;background:#ffffff26}
.mini-vol{position:absolute;left:0;top:50%;height:40px;margin-top:-20px;width:40px;display:flex;align-items:center;gap:10px;border-radius:20px;overflow:hidden;z-index:1;transition:width .22s cubic-bezier(.2,.8,.2,1),background-color .18s ease}
.mini-vol button{flex:none;width:40px;height:40px}
.mini-vol input{flex:1;opacity:0;pointer-events:none;transition:opacity .18s ease;margin-right:14px}
.mini-controls.open .mini-vol{width:100%;background:#ffffff1a}
.mini-controls.open .mini-vol input{opacity:1;pointer-events:auto}
.mini-controls.open .mini-playback{opacity:0;pointer-events:none}
`;

const iconStyle: CSSProperties = { display: 'block' };

/** What the miniplayer shows, from the player's own state. */
function useMiniState(): MiniState | null {
	const media = useAtomValue(currentMediaAtom);
	const seconds = useAtomValue(currentSecondsAtom);
	const playing = useAtomValue(isPlayingAtom);
	const busy = useAtomValue(isBusyAtom);
	const canControl = useAtomValue(canControlAtom);
	const playlist = useAtomValue(currentPlaylistAtom);
	const upNext = useAtomValue(upNextAtom);
	const volume = useAtomValue(volumeAtom);
	const muted = useAtomValue(mutedAtom);
	if (!media) return null;
	const ids = Object.keys(playlist);
	const index = ids.indexOf(media.id);
	return {
		id: media.id,
		name: media.name,
		artist: media.artist.name,
		// The miniplayer can be a window of its own, which can't open the address of a local cover held by this one.
		cover: localCoverData(media.id) ?? (media.thumbnail && !media.thumbnail.startsWith('blob:') ? getImageUrl(media.thumbnail) : null),
		duration: media.duration,
		seconds,
		playing,
		busy,
		// Named for the desktop app's miniplayer, which reads it: whether its buttons work (the host, or a guest given control).
		isHost: canControl,
		hasPrevious: index > 0,
		hasNext: !!ids[index + 1] || upNext.some((song) => !playlist[song.id]),
		volume,
		muted
	};
}

function Content({ win }: Readonly<{ win: Window }>) {
	const state = useMiniState();
	const setControls = useSetAtom(mediaControlsAtom);

	// What the slider shows while it is being dragged, and whether a drag is on, so the song's own time doesn't pull it back.
	const [drag, setDrag] = useState<number | null>(null);
	const pointerDown = useRef(false);
	// Whether the volume is out in place of the playback buttons: it is while the pointer is on its icon or near it.
	const [showVolume, setShowVolume] = useState(false);

	if (!state) return null;
	const { name, artist, cover, duration, seconds, playing, busy, isHost: canControl, hasPrevious, hasNext, volume, muted } = state;
	// Sent to the app's own window: the one that plays the sound.
	const command = (detail: string) => window.dispatchEvent(new CustomEvent('harmony-command', { detail }));
	const seek = (fraction: number) =>
		window.dispatchEvent(new CustomEvent('harmony-seek', { detail: { seconds: fraction * duration } }));
	const setVolume = (value: number) =>
		setControls((controls) => ({ ...(controls ?? defaultMediaControls), isMuted: false, volume: value / 100 }));
	const toggleMute = () => setControls((controls) => ({ ...(controls ?? defaultMediaControls), isMuted: !controls?.isMuted }));
	const silent = muted || volume === 0;
	const progress = duration > 0 ? Math.min(1, seconds / duration) : 0;

	const commit = () => {
		if (drag !== null) seek(drag);
		setDrag(null);
	};

	return (
		<div className='mini'>
			{cover && <div className='mini-bg' style={{ backgroundImage: `url("${cover}")` }} />}
			<div className='mini-cover'>{cover && <img src={cover} alt='' />}</div>
			<div>
				<div className='mini-name' title={name}>
					{name}
				</div>
				<div className='mini-artist'>{artist}</div>
			</div>
			<div className='mini-seek'>
				<span>{formatDuration(drag === null ? seconds : drag * duration) ?? '00:00'}</span>
				<input
					type='range'
					min={0}
					max={1000}
					value={Math.round((drag ?? progress) * 1000)}
					disabled={!canControl}
					aria-label='Seek'
					onPointerDown={() => (pointerDown.current = true)}
					onPointerUp={() => {
						pointerDown.current = false;
						commit();
					}}
					onChange={(event) => {
						const fraction = Number(event.target.value) / 1000;
						// With the keyboard there is no letting go, so each step counts.
						if (pointerDown.current) setDrag(fraction);
						else seek(fraction);
					}}
				/>
				<span>{formatDuration(duration) ?? '--:--'}</span>
			</div>
			<div className={`mini-controls${showVolume ? ' open' : ''}`} onMouseLeave={() => setShowVolume(false)}>
				<div className='mini-vol'>
					<button
						type='button'
						aria-label={muted ? 'Unmute' : 'Mute'}
						onMouseEnter={() => setShowVolume(true)}
						onFocus={() => setShowVolume(true)}
						onClick={toggleMute}
					>
						<VolumeIcon volume={volume} muted={muted} size={24} style={iconStyle} />
					</button>
					<input
						type='range'
						min={0}
						max={100}
						value={muted ? 0 : Math.round(volume * 100)}
						aria-label='Volume'
						tabIndex={showVolume ? 0 : -1}
						onChange={(event) => setVolume(Number(event.target.value))}
					/>
				</div>
				<div className='mini-playback'>
					<button type='button' aria-label='Previous' disabled={!canControl || !hasPrevious} onClick={() => command('previous')}>
						<MdSkipPrevious size={28} style={iconStyle} />
					</button>
					<button
						type='button'
						className='main'
						aria-label={playing ? 'Pause' : 'Play'}
						disabled={!canControl || busy}
						// The player's own path, which a guest given control sends to the host.
						onClick={() => command('play-pause')}
					>
						{playing || busy ? <MdPause size={32} style={iconStyle} /> : <MdPlayArrow size={32} style={iconStyle} />}
					</button>
					<button type='button' aria-label='Next' disabled={!canControl || !hasNext} onClick={() => command('next')}>
						<MdSkipNext size={28} style={iconStyle} />
					</button>
				</div>
			</div>
			{/* Keeps the window's own title in step with the song. */}
			<Title win={win} text={`${name} - ${artist}`} />
		</div>
	);
}

/**
 * The desktop app's miniplayer is a window of its own, drawn by the app: this only keeps it told what is playing, and
 * hears when it is closed there. Its buttons arrive as the same events the keyboard's keys send.
 */
function NativeSync() {
	const state = useMiniState();
	const setWin = useSetAtom(miniPlayerAtom);
	const setControls = useSetAtom(mediaControlsAtom);
	const latest = useRef(state);
	latest.current = state;

	// Whenever something it shows changes; the time ticks several times a second, which is as often as it needs.
	useEffect(() => {
		if (state) nativeMini()?.update(state);
	}, [state?.id, state?.name, state?.seconds, state?.playing, state?.busy, state?.isHost, state?.hasPrevious, state?.hasNext, state?.cover, state?.volume, state?.muted]);

	useEffect(() => {
		const closed = () => setWin(null);
		window.addEventListener('harmony-mini-closed', closed);
		return () => window.removeEventListener('harmony-mini-closed', closed);
	}, [setWin]);

	// The volume is the app's own, so the window's slider and mute button arrive as events too.
	useEffect(() => {
		const volume = (event: Event) => {
			const value = Number((event as CustomEvent).detail?.value);
			if (Number.isFinite(value)) {
				setControls((controls) => ({ ...(controls ?? defaultMediaControls), isMuted: false, volume: Math.min(1, Math.max(0, value)) }));
			}
		};
		const mute = () => setControls((controls) => ({ ...(controls ?? defaultMediaControls), isMuted: !controls?.isMuted }));
		window.addEventListener('harmony-volume', volume);
		window.addEventListener('harmony-mute', mute);
		return () => {
			window.removeEventListener('harmony-volume', volume);
			window.removeEventListener('harmony-mute', mute);
		};
	}, [setControls]);

	// Nothing playing, nothing to show.
	useEffect(() => {
		if (!state) {
			nativeMini()?.close();
			setWin(null);
		}
	}, [state, setWin]);
	return null;
}

function Title({ win, text }: Readonly<{ win: Window; text: string }>) {
	useEffect(() => {
		win.document.title = text;
	}, [win, text]);
	return null;
}

/**
 * The miniplayer: the cover, the name, the slider and the buttons in a small window that floats over other windows. It
 * is drawn here, in the app, into the window the browser opened, so it reads and changes the same state as the bar does.
 * Nothing is shown here itself.
 */
export default memo(function MiniPlayer() {
	const open = useAtomValue(miniPlayerAtom);
	const win = open === 'native' ? null : open;
	const setWin = useSetAtom(miniPlayerAtom);
	const media = useAtomValue(currentMediaAtom);
	const [ready, setReady] = useState(false);

	// The page can be reloaded while the app's window stays open.
	useEffect(() => {
		void nativeMini()?.isOpen().then((isOpen) => isOpen && setWin('native'));
	}, [setWin]);

	// The window starts empty: give it its styles, once.
	useEffect(() => {
		setReady(false);
		if (!win) return;
		const style = win.document.createElement('style');
		// The app's fonts are loaded by its own page, so the window is told about them too.
		const fonts: string[] = [];
		for (const sheet of Array.from(document.styleSheets)) {
			try {
				for (const rule of Array.from(sheet.cssRules)) if (rule instanceof CSSFontFaceRule) fonts.push(rule.cssText);
			} catch {
				// A sheet from another site can't be read; the font falls back to the system's.
			}
		}
		style.textContent = `${fonts.join('\n')}:root{--mini-font:${getComputedStyle(document.body).fontFamily}}${CSS}`;
		win.document.head.append(style);
		setReady(true);
		return () => style.remove();
	}, [win]);

	// Nothing playing, nothing to show: it goes away with the song, and with the page.
	useEffect(() => {
		if (win && !media) {
			win.close();
			setWin(null);
		}
	}, [win, media, setWin]);
	useEffect(() => {
		if (!win) return;
		const close = () => win.close();
		window.addEventListener('pagehide', close);
		return () => window.removeEventListener('pagehide', close);
	}, [win]);

	// Where the desktop app has its own window, the page only feeds it.
	if (open === 'native') return <NativeSync />;
	if (!win || !ready) return null;
	return createPortal(<Content win={win} />, win.document.body);
});
