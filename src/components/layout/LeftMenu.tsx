import {
	Box,
	Center,
	CloseButton,
	Fade,
	Flex,
	Skeleton,
	Spacer,
	Tab,
	TabIndicator,
	TabList,
	TabPanel,
	TabPanels,
	Tabs,
	Text,
	useBreakpointValue
} from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { atom, useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { type ReactNode, type RefObject, memo, startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MdContentCopy } from 'react-icons/md';
import { EASE_OUT } from '../../util/motion';
import { useFollowPlaying } from '../../hooks/useFollowPlaying';
import { useNearView } from '../../hooks/useNearView';
import { useQueueActions } from '../../hooks/useQueueActions';
import { useScrollFade } from '../../hooks/useScrollFade';
import type { Media } from '../../types/content/Media';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { handoverAtom, shownSongAtom } from '../../atoms/ShownSongAtom';
import { LyricsClock, useLyricsClock, useSongSeconds } from '../../hooks/useShownSong';
import { sidebarTabAtom } from '../../atoms/SidebarTabAtom';
import { defaultMediaControls, isPlayingAtom, isSidePanelClosedAtom, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { upNextAtom } from '../../atoms/UpNextAtom';
import type { SearchResult } from '../../types/SearchResult';
import { type Related as RelatedData, type Word, api } from '../../util/api';
import { UNKNOWN_ARTIST, isLocalId } from '../../util/localFiles';
import { type SyncedLyric, lineAt, parseSyncedLyrics } from '../../util/syncedLyrics';
import { type LyricsResult, loadLyrics } from '../../util/lyricsLoader';
import { lyricsQuery, prefetchedLyrics } from '../../util/lyricsPrefetch';
import SungWords from './SungWords';
import LyricsSwap from '../lyrics/LyricsSwap';
import LyricStylePicker from '../lyrics/LyricStylePicker';
import StageLyrics from '../lyrics/StageLyrics';
import { lyricsAlignAtom, lyricsHighlightAtom, lyricsSizeAtom, lyricsStyleAtom } from '../../atoms/LyricsStyleAtom';
import { canControlAtom, isHostAtom } from '../general/AppFlow';
import Arrive from '../general/Arrive';
import ContentItem from '../general/content/ContentItem';
import LogoIcon from '../icons/LogoIcon';
import ContentList from './ContentList';
import RelatedRow from './RelatedRow';

const EDGE = 48;

/**
 * Songs that have just gone from Up Next into the queue (dragged there, or reached by the player): their row is drawn
 * again in the other list, but the song isn't new, so it gets no entrance. When it was last seen, to be read more than once.
 */
const moved = new Map<string, number>();
const justMoved = (id: string) => Date.now() - (moved.get(id) ?? 0) < 1000;

/** The nearest ancestor that scrolls, which a drag near its edge should scroll. */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
	for (let node = el; node; node = node.parentElement) {
		const overflow = getComputedStyle(node).overflowY;
		if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
	}
	return null;
}

/** `over` is the row nearest the pointer; `append` is the pointer being above the second list's first row. */
type Drag = { id: string; dy: number; over: number; append: boolean };
type Drop = { id: string; over: number; append: boolean; dy: number };

/**
 * Dragging rows to other places, in one list or from the second list (from `boundary` on) up into the first. Done with
 * plain pointer events (so it works with a finger as well as a mouse): the row follows the pointer, a bar shows where it
 * will land, and the list scrolls near its edges. Letting go hands where it landed to `onDrop`; nothing changes (or is
 * sent to the room) before that.
 */
function useRowDrag(ids: string[], onDrop: (drop: Drop) => void, boundary = Number.POSITIVE_INFINITY) {
	const rows = useRef(new Map<string, HTMLElement>());
	const [drag, setDrag] = useState<Drag | null>(null);
	const idsRef = useRef(ids);
	idsRef.current = ids;
	const session = useRef<{
		id: string;
		startY: number;
		startScroll: number;
		y: number;
		over: number;
		append: boolean;
		dy: number;
		scroller: HTMLElement | null;
		frame: number;
	} | null>(null);

	const measure = () => {
		const s = session.current;
		if (!s) return;
		const dy = s.y - s.startY + ((s.scroller?.scrollTop ?? 0) - s.startScroll);
		let over = idsRef.current.indexOf(s.id);
		let nearest = Number.POSITIVE_INFINITY;
		// Rows are placed by where they sit in the list's layout, not where they are drawn: they move aside and the dragged
		// one follows the pointer, which would make the answer chase itself. Read now rather than when the drag began, as
		// rows scrolled into view can turn out a different height from the placeholder they were drawn as.
		const naturalBox = (id: string) => {
			const el = rows.current.get(id);
			if (!el) return null;
			const box = el.getBoundingClientRect();
			const drawn = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
			return { top: box.top - drawn, bottom: box.bottom - drawn };
		};
		idsRef.current.forEach((id, i) => {
			const box = naturalBox(id);
			if (!box) return;
			const gap = Math.abs(s.y - (box.top + box.bottom) / 2);
			if (gap < nearest) {
				nearest = gap;
				over = i;
			}
		});
		// From the second list, below the middle of the first list's last row and above the second's first means the end of
		// the first (the gap and the "Up Next" heading between them).
		const fromSecond = idsRef.current.indexOf(s.id) >= boundary;
		const lastOfFirst = naturalBox(idsRef.current[boundary - 1] ?? '');
		const firstOfSecond = naturalBox(idsRef.current[boundary] ?? '');
		s.dy = dy;
		s.append =
			fromSecond &&
			!!lastOfFirst &&
			!!firstOfSecond &&
			s.y > (lastOfFirst.top + lastOfFirst.bottom) / 2 &&
			s.y < firstOfSecond.top;
		s.over = over;
		setDrag({ id: s.id, dy, over, append: s.append });
	};

	const lastTick = useRef(0);
	const tick = (now = performance.now()) => {
		const s = session.current;
		if (!s) return;
		const seconds = Math.min((now - (lastTick.current || now)) / 1000, 0.05);
		lastTick.current = now;
		if (s.scroller) {
			// Faster the closer the pointer is to the edge, and by time rather than by frame, so it feels the same on any screen.
			const box = s.scroller.getBoundingClientRect();
			const top = box.top + EDGE - s.y;
			const bottom = s.y - (box.bottom - EDGE);
			const push = top > 0 ? -top : bottom > 0 ? bottom : 0;
			if (push !== 0) s.scroller.scrollTop += Math.sign(push) * Math.min(Math.abs(push) / EDGE, 1) * 700 * seconds;
		}
		measure();
		s.frame = requestAnimationFrame(tick);
	};

	const finish = (save: boolean) => {
		const s = session.current;
		if (!s) return;
		// Where it was let go, not where the last frame saw it.
		measure();
		cancelAnimationFrame(s.frame);
		session.current = null;
		setDrag(null);
		if (save) onDrop({ id: s.id, over: s.over, append: s.append, dy: s.dy });
	};

	useEffect(
		() => () => {
			if (session.current) cancelAnimationFrame(session.current.frame);
		},
		[]
	);

	// A press waits to become a drag: with a mouse once it has moved a little, with a finger after being held (a quick
	// swipe is the list scrolling).
	const pending = useRef<{ id: string; x: number; y: number; timer?: number; touch: boolean } | null>(null);
	const justDragged = useRef(false);
	const lastMeasure = useRef(0);

	const begin = (id: string, element: HTMLElement, pointerId: number, y: number) => {
		pending.current = null;
		try {
			element.setPointerCapture(pointerId);
		} catch {
			// A pointer that is already gone: the drag simply has nothing to follow.
		}
		const scroller = scrollParent(rows.current.get(id) ?? null);
		session.current = {
			id,
			startY: y,
			startScroll: scroller?.scrollTop ?? 0,
			y,
			over: idsRef.current.indexOf(id),
			append: false,
			dy: 0,
			scroller,
			frame: 0
		};
		lastTick.current = 0;
		session.current.frame = requestAnimationFrame(tick);
		measure();
	};

	const cancelPending = () => {
		window.clearTimeout(pending.current?.timer);
		pending.current = null;
	};

	// Once a finger has picked a row up, the page must stop scrolling under it.
	useEffect(() => {
		const stopScroll = (event: TouchEvent) => {
			if (session.current) event.preventDefault();
		};
		window.addEventListener('touchmove', stopScroll, { passive: false });
		return () => window.removeEventListener('touchmove', stopScroll);
	}, []);

	const grip = (id: string) => ({
		onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
			if (event.button > 0 || session.current) return;
			// Buttons and fields keep their own clicks.
			if ((event.target as HTMLElement).closest('button, input, textarea, select')) return;
			const element = event.currentTarget;
			const { pointerId, clientX: x, clientY: y } = event;
			const touch = event.pointerType === 'touch';
			pending.current = {
				id,
				x,
				y,
				touch,
				timer: touch ? window.setTimeout(() => begin(id, element, pointerId, pending.current?.y ?? y), 350) : undefined
			};
		},
		onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
			if (session.current) {
				session.current.y = event.clientY;
				// Not only on animation frames: those pause when the page isn't in view.
				const now = performance.now();
				if (now - lastMeasure.current > 16) {
					lastMeasure.current = now;
					measure();
				}
				return;
			}
			const wait = pending.current;
			if (!wait) return;
			const moved = Math.hypot(event.clientX - wait.x, event.clientY - wait.y);
			if (wait.touch) {
				// Moving before the hold is up means scrolling.
				if (moved > 8) cancelPending();
				else wait.y = event.clientY;
			} else if (moved > 5) {
				window.clearTimeout(wait.timer);
				begin(id, event.currentTarget, event.pointerId, event.clientY);
			}
		},
		onPointerUp: () => {
			cancelPending();
			if (session.current) {
				justDragged.current = true;
				window.setTimeout(() => {
					justDragged.current = false;
				}, 0);
				finish(true);
			}
		},
		onPointerCancel: () => {
			cancelPending();
			finish(false);
		},
		// Dropping a row ends in a click on it, which would start the song.
		onClickCapture: (event: React.MouseEvent) => {
			if (justDragged.current) {
				event.stopPropagation();
				event.preventDefault();
			}
		}
	});

	const register = (id: string) => (el: HTMLElement | null) => {
		if (el) rows.current.set(id, el);
		else rows.current.delete(id);
	};

	return { drag, grip, register, rows };
}

/** A queue row's height: a 60px cover with 6px above and below it. */
const ROW_HEIGHT = '72px';

/** One row of a list the host can rearrange: drag it anywhere, and a bar shows where it would land. */
const QueueRow = memo(function QueueRow({
	media,
	index,
	dragging,
	dy,
	anyDrag,
	shift,
	grip,
	register,
	playingRow,
	onRemove
}: Readonly<{
	media: Media;
	index: number;
	dragging: boolean;
	dy: number;
	anyDrag: boolean;
	/** How far this row has moved aside for the dragged one. */
	shift: number;
	grip: React.HTMLAttributes<HTMLElement>;
	register: (el: HTMLElement | null) => void;
	playingRow?: React.RefObject<HTMLDivElement> | undefined;
	/** Shows a button inside the row that takes it out of its list. */
	onRemove?: (() => void) | undefined;
}>) {
	// Read once, when the row is first drawn.
	const [arrived] = useState(() => justMoved(media.id));
	const box = useRef<HTMLDivElement | null>(null);
	// Only its place is kept until it comes near: a queue can be hundreds of songs long. The one playing is there at once, and
	// so is one that has just moved, to slide to where it goes.
	const near = useNearView(box, '[role=tabpanel]', arrived || !!playingRow);
	// Rows built while scrolling are just there; the arrival is for the ones the list opens with.
	const [openedAt] = useState(() => Date.now());
	// Decided once, as it is built: changing it later would build the row again.
	const arrives = useRef<boolean>();
	if (near) arrives.current ??= !arrived && Date.now() - openedAt < 600;
	return (
		<Box
			{...grip}
			data-queue-row
			ref={(el: HTMLDivElement | null) => {
				register(el);
				box.current = el;
				if (playingRow) (playingRow as { current: HTMLDivElement | null }).current = el;
			}}
			position='relative'
			zIndex={dragging ? 5 : undefined}
			cursor={anyDrag ? 'grabbing' : undefined}
			userSelect='none'
			// Picked up: solid, so the rows under it don't show through, and a shadow small enough for the panel not to cut off.
			// The rest ease out of its way while one is held; the easing is off otherwise, or when the order changes
			// at the drop it would drag the rows from where they were to where they now are.
			style={
				dragging
					? { transform: `translateY(${dy}px)`, boxShadow: '0 2px 10px #000000B0', background: '#232323' }
					: { transform: shift ? `translateY(${shift}px)` : undefined, transition: anyDrag ? 'transform 0.2s ease' : undefined }
			}
			borderRadius='10px'
		>
			{!near ? (
				<Box h={ROW_HEIGHT} />
			) : !arrives.current ? (
				<ContentItem item={media} onRemove={onRemove} plainLinks />
			) : (
				// One after another, but only so far: row 100 shouldn't turn up two seconds late.
				<Arrive delay={Math.min(index, 12) * 0.02}>
					<ContentItem item={media} onRemove={onRemove} plainLinks />
				</Arrive>
			)}
		</Box>
	);
});

/** The queue, and Up Next under it. The host can reorder either, and drag a song from Up Next into the queue. */
const QueueLists = memo(function QueueLists() {
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	const [currentMedia] = useAtom(currentMediaAtom);
	const [upNext, setUpNext] = useAtom(upNextAtom);
	const isHost = useAtomValue(isHostAtom);
	// A guest given control reorders the queue too (their order goes to the host); Up Next is the host's own list.
	const canControl = useAtomValue(canControlAtom);
	const { setOrder, addMedia } = useQueueActions();
	// Where the dragged row was let go, for the slide to its new place (or back to its old one) to start from.
	const dropped = useRef<{ id: string; dy: number; reordered: boolean } | null>(null);
	// A long queue takes a while to draw: the click and the player are shown first, the rows right after. Not just after a
	// drop: the rows already show the new order (they moved aside for it), so the list has to as well, in the same moment,
	// or it would show the old order for a beat and then the new one.
	const deferredQueue = useDeferredValue(currentPlaylist);
	const queue = Object.values(dropped.current ? currentPlaylist : deferredQueue);
	const [isWhole, setIsWhole] = useState(false);
	useEffect(() => startTransition(() => setIsWhole(true)), []);
	// Until then, as far as a screenful past the playing song.
	const songs = isWhole ? queue : queue.slice(0, queue.findIndex((media) => media.id === currentMedia?.id) + 12);
	// Only once it is in the list: a song can start a moment before its row exists.
	const playingId = songs.some((media) => media.id === currentMedia?.id) ? currentMedia?.id : undefined;
	const playingRow = useFollowPlaying(playingId);
	// The arrival runs on down from the first row in view (the one above the playing song), through the queue and on into
	// Up Next without starting over.
	const firstInView = Math.max(0, songs.findIndex((media) => media.id === playingId) - 1);

	// Up Next holds what the queue doesn't. Going by the queue as it is drawn (not as it is stored), a song moved into the
	// queue leaves Up Next in the same moment it shows up there, and isn't in neither for a beat.
	const drawn = new Set(queue.map((media) => media.id));
	const upNextShown = upNext.filter((media) => !drawn.has(media.id));
	const queueIds = songs.map((media) => media.id);
	const upNextIds = upNextShown.map((media) => media.id);
	// A song that was in Up Next and is now in the queue has moved over, whoever did it (the player does when it carries on
	// into Up Next), so its row there isn't an arrival.
	const seen = useRef({ queue: new Set<string>(), upNext: new Set<string>() });
	for (const id of queueIds) {
		if (!seen.current.queue.has(id) && seen.current.upNext.has(id)) moved.set(id, Date.now());
	}
	useLayoutEffect(() => {
		seen.current = { queue: new Set(queueIds), upNext: new Set(upNextIds) };
	});
	const ids = [...queueIds, ...upNextIds];
	const inQueue = queueIds.length;
	const canDrag = canControl && isWhole;

	const putUpNext = (order: string[]) =>
		setUpNext((previous) => {
			const byId = new Map(previous.map((media) => [media.id, media] as const));
			return [...order.flatMap((id) => byId.get(id) ?? []), ...previous.filter((media) => !order.includes(media.id))];
		});

	const onDrop = ({ id, over, append, dy }: Drop) => {
		const from = ids.indexOf(id);
		if (from < 0) return;
		dropped.current = { id, dy, reordered: false };
		const reordered = () => {
			if (dropped.current) dropped.current.reordered = true;
		};

		if (from < inQueue) {
			// Within the queue; let go over Up Next and it goes to the end.
			const to = Math.min(over, inQueue - 1);
			if (to === from) return;
			const next = queueIds.filter((queued) => queued !== id);
			next.splice(to, 0, id);
			reordered();
			setOrder(next);
			return;
		}

		const media = upNextShown[from - inQueue];
		if (!media) return;
		if (append || over < inQueue) {
			// From Up Next into the queue, at the row it was let go over (or the end).
			const at = append ? inQueue : over;
			reordered();
			moved.set(id, Date.now());
			addMedia([media]);
			const next = [...queueIds];
			next.splice(at, 0, id);
			setOrder(next);
			return;
		}

		// Within Up Next.
		if (!isHost) return;
		const to = over - inQueue;
		if (to === from - inQueue) return;
		const next = upNextIds.filter((entry) => entry !== id);
		next.splice(to, 0, id);
		reordered();
		putUpNext(next);
	};

	const { drag, grip, register, rows } = useRowDrag(ids, onDrop, inQueue);

	// When the order changes (a drop, a removal, an insertion) the rows slide from where they were to where they are, as
	// if they had moved, instead of jumping. Where a row was is measured in the list, so scrolling between two renders
	// doesn't count; the row that was dragged starts from where it was let go.
	const where = useRef(new Map<string, number>());
	const lastOrder = useRef('');
	// Where the queue ends counts: the first of Up Next joining the end of the queue leaves the rows in the same order.
	const order = `${inQueue}#${ids.join('|')}`;
	useLayoutEffect(() => {
		const changed = lastOrder.current !== '' && lastOrder.current !== order;
		lastOrder.current = order;
		const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const slide = (el: HTMLElement, from: number) =>
			el.animate([{ transform: `translateY(${from}px)` }, { transform: 'translateY(0)' }], {
				duration: 240,
				easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
			});
		// The drop is settled once the new order has arrived (a drop that changed nothing settles at once).
		const drop = !drag && dropped.current && (changed || !dropped.current.reordered) ? dropped.current : null;

		rows.current.forEach((el, id) => {
			const top = el.offsetTop;
			let before = where.current.get(id);
			if (drop?.id === id && before !== undefined) before += drop.dy;
			if (!still && !drag && before !== undefined && Math.abs(before - top) > 1 && (changed || drop?.id === id)) {
				slide(el, before - top);
			}
			// While dragged, a row's place is the slot it came from, not where the pointer has taken it.
			if (!drag || drag.id !== id) where.current.set(id, top + (shifts.current.get(id) ?? 0));
		});
		// Settled by the first draw after the drop, which carries both the new order and the end of the drag.
		if (!drag) dropped.current = null;
	});

	// Where the dragged song would land, among all the rows.
	const from = drag ? ids.indexOf(drag.id) : -1;
	const fromQueue = from >= 0 && from < inQueue;
	const target = !drag
		? -1
		: fromQueue
			? Math.min(drag.over, inQueue - 1)
			: drag.append
				? inQueue
				: drag.over;
	// The rows between where it was and where it would land move aside by its own height (and the gap between rows).
	const draggedBox = drag ? rows.current.get(drag.id)?.getBoundingClientRect() : undefined;
	const room = draggedBox ? draggedBox.height + 20 : 0;
	const shifts = useRef(new Map<string, number>());
	const shiftOf = (index: number) => {
		if (!drag || from < 0 || index === from || target < 0) return 0;
		if (from < target && index > from && index <= target) return -room;
		if (from > target && index >= target && index < from) return room;
		return 0;
	};
	const row = (media: Media, index: number, local: number, remove?: () => void) => (
		<QueueRow
			key={media.id}
			media={media}
			index={local}
			dragging={drag?.id === media.id}
			dy={drag?.dy ?? 0}
			anyDrag={!!drag}
			shift={shifts.current.set(media.id, shiftOf(index)).get(media.id) ?? 0}
			// The same row whether or not it can be dragged, so it isn't drawn (and slid in) again when that changes.
			grip={canDrag ? grip(media.id) : {}}
			register={register(media.id)}
			playingRow={media.id === playingId ? playingRow : undefined}
			onRemove={remove}
		/>
	);

	// Scrolling and the fade at the edges belong to the panel around the lists.
	return (
		<>
			<Flex w='100%' direction='column' gap='0px'>
				{songs.map((media, i) => row(media, i, Math.max(0, i - firstInView)))}
			</Flex>

			{upNextShown.length > 0 && (
				<Flex w='100%' direction='column' gap='10px' mt='20px'>
					{/* Arrives where the queue's arrival has got to, just ahead of the rows it heads. */}
					<Arrive delay={Math.min(songs.length - firstInView, 12) * 0.02}>
						<Text fontWeight='bold' fontSize='sm' color='whiteAlpha.600' px='6px'>
							UP NEXT
						</Text>
					</Arrive>
					<Flex w='100%' direction='column' gap='0px'>
						{upNextShown.map((media, i) =>
							row(
								media,
								inQueue + i,
								songs.length - firstInView + i,
								isHost && isWhole ? () => setUpNext((previous) => previous.filter((entry) => entry.id !== media.id)) : undefined
							)
						)}
					</Flex>
				</Flex>
			)}
		</>
	);
});

function Lyric({ l, timestamp, scale = 1 }: Readonly<{ l: string; timestamp?: number; scale?: number }>) {
	const [isHovering, setIsHovering] = useState(false);
	const [canControl] = useAtom(canControlAtom);

	const handleClick = () => {
		if (!canControl) return;
		if (timestamp !== undefined) {
			window.dispatchEvent(new CustomEvent('harmony-seek', { detail: { seconds: timestamp } }));
		}
	};

	return (
		<Flex
			as={motion.div}
			data-lyric-line
			initial={{
				backgroundColor: '#FFFFFF00'
			}}
			whileHover={{
				backgroundColor: '#FFFFFF10'
			}}
			borderRadius='2px'
			w='100%'
			maxW='100%'
			gap='10px'
			px='5px'
			alignItems='center'
			onMouseEnter={() => setIsHovering(true)}
			onMouseLeave={() => setIsHovering(false)}
			onClick={handleClick}
			cursor={timestamp !== undefined && canControl ? 'pointer' : 'default'}
		>
			<Text w='100%' fontSize={`${16 * scale}px`} wordBreak='break-word' overflowWrap='break-word' whiteSpace='pre-wrap' maxW='100%' mr='6px'>
				{l}
			</Text>
			<Fade in={isHovering} delay={0.08}>
				<MdContentCopy />
			</Fade>
		</Flex>
	);
}

// The soft highlight that travels along the line being sung (same look as before: a faint, feathered bar).
const SWEEP_BAND = 'linear-gradient(90deg, #FFFFFF00 0%, #FFFFFF40 45%, #FFFFFF30 50%, #FFFFFF00 100%)';

// The band is 6% of the line wide; sliding it by a percentage of its own width puts its centre at `progress` (0 to 1).
const sweepAt = (progress: number) => `translateX(${progress * 1666.67 - 50}%)`;
/** How far it may be from the song before it is put back in step (ms). */
const SWEEP_DRIFT = 120;

const isBlankText = (text: string) =>
	text === undefined ||
	text === null ||
	text.split('').length === 0 ||
	text.replace(/[\s\u00A0\u1680\u180E\u2000-\u200D\u202F\u205F\u3000\uFEFF]/g, '') === '';

type LyricState = 'active' | 'past' | 'future';

const lineState = (index: number, current: number): LyricState =>
	current >= 0 && index === current ? 'active' : current >= 0 && index < current ? 'past' : 'future';

/** One lyric line. Memoized, so a tick of playback time re-renders only the lines whose state changed. */
const LyricLine = memo(function LyricLine({
	index,
	text,
	words,
	isPlaying,
	highlight,
	timestamp,
	state,
	canControl,
	setRef,
	onSeek,
 delay,
 scale
 }: Readonly<{
 /** How big the text is next to the side panel's usual. */
 scale: number;
 /** Seconds before this line arrives, so the ones near the line being sung come first. */
	delay: number;
	index: number;
	text: string;
	words?: Word[] | undefined;
	/** Only meaningful for the active line, so the others don't re-render on play and pause. */
	isPlaying: boolean;
	/** Whether the line being sung has a box lit behind it. */
	highlight: boolean;
	timestamp: number;
	state: LyricState;
	canControl: boolean;
	setRef: (index: number, element: HTMLDivElement | null) => void;
	onSeek: (timestamp: number) => void;
}>) {
	const isActive = state === 'active';
	const isPast = state === 'past';
	const ref = useCallback((element: HTMLDivElement | null) => setRef(index, element), [index, setRef]);

	return (
		// Arrives like the queue's rows, the lines around the one being sung first.
		<Arrive delay={delay}>
		<motion.div
			ref={ref}
			initial={{ opacity: 0, y: 0 }}
			animate={{
				opacity: isActive ? 1 : isPast ? 0.8 : 0.5,
				y: 0,
				scaleY: isActive ? 1.06 : 1,
				color: isActive ? '#FFFFFF' : isPast ? '#CCCCCC' : '#979797'
			}}
			transition={{ duration: 0.4, ease: EASE_OUT }}
			style={{ transformOrigin: 'left center', width: '100%' }}
		>
			<Box
				data-lyric-line
				data-now={isActive || undefined}
				position='relative'
				py='8px'
				px='5px'
				borderRadius='4px'
				bg={isActive && highlight ? '#FFFFFF20' : 'transparent'}
				transition='background-color 0.3s ease'
				overflow='hidden'
				cursor={canControl ? 'pointer' : 'default'}
				onClick={() => onSeek(timestamp)}
				_hover={{ bg: isActive && highlight ? '#FFFFFF30' : '#FFFFFF10' }}
			>
				{isActive && isBlankText(text) ? (
					<Fade in unmountOnExit>
						<Center py='4px'>
							<LogoIcon width='auto' height='20px' color='#FFFFFF' />
						</Center>
					</Fade>
				) : isActive && words ? (
					<SungWords words={words} isPlaying={isPlaying} fontSize={`${18 * scale}px`} />
				) : (
					<Text
						fontSize={`${(isActive ? 18 : 16) * scale}px`}
						fontWeight={isActive ? 'bold' : 'normal'}
						wordBreak='break-word'
						overflowWrap='break-word'
						whiteSpace='pre-wrap'
						maxW='100%'
						w='100%'
						mr='6px'
						position='relative'
						zIndex={2}
					>
						{text}
					</Text>
				)}
				{/* The sweep across the line being sung; only the active line has one. */}
				{isActive && !words && (
					<Box
						data-sweep
						position='absolute'
						top='0'
						left='0'
						h='100%'
						w='6%'
						zIndex={1}
						style={{ transform: sweepAt(0), background: SWEEP_BAND, willChange: 'transform' }}
					/>
				)}
			</Box>
		</motion.div>
		</Arrive>
	);
});


// How far above the middle the line being sung sits: all of it from a 400px box up, none at 150px or less.
const LINE_LIFT = 80;
const NO_LIFT_HEIGHT = 150;
const LIFT_PER_PX = LINE_LIFT / (400 - NO_LIFT_HEIGHT);

const SyncedLyrics = memo(function SyncedLyrics({
	lyrics,
 currentMedia,
 canControl,
 scale = 1
}: Readonly<{ lyrics: SyncedLyric[]; currentMedia: any; canControl: boolean; scale?: number }>) {
	const store = useStore();
	const clock = useLyricsClock();
	// Only which line, not the time: the list is drawn again when it changes, not on every tick.
	// Worked out from the first render: starting at the first line and finding the right one a beat later made the box
	// slide from the top to it every time the tab was opened.
	const lineAtom = useMemo(() => atom((get) => lineAt(lyrics, get(clock))), [lyrics, clock]);
	const currentLineIndex = useAtomValue(lineAtom);
	// Where it was opened: the lines arrive outwards from there, and stay as they were while the song plays.
	const [openedAt] = useState(() => Math.max(0, currentLineIndex));
	const containerRef = useRef<HTMLDivElement>(null);
	const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
	const highlight = useAtomValue(lyricsHighlightAtom);

	const handleLyricClick = useCallback(
		(timestamp: number) => {
			if (!canControl) return;
			window.dispatchEvent(new CustomEvent('harmony-seek', { detail: { seconds: timestamp } }));
		},
		[canControl]
	);
	const setLineRef = useCallback((index: number, element: HTMLDivElement | null) => {
		lineRefs.current[index] = element;
	}, []);

	// The glide in progress, and whether the box has been put at its line yet: the first time it is set straight, so
	// opening the tab (or loading the lyrics) shows the right place at once instead of sliding there from the top.
	const glide = useRef(0);
	const placed = useRef(false);
	const smoothScrollTo = (container: HTMLDivElement, targetScrollTop: number) => {
		cancelAnimationFrame(glide.current);
		const startScrollTop = container.scrollTop;
		const distance = targetScrollTop - startScrollTop;
		const duration = 500;
		let startTime: number | null = null;

		const animateScroll = (currentTime: number) => {
			if (startTime === null) startTime = currentTime;
			const timeElapsed = currentTime - startTime;
			const progress = Math.min(timeElapsed / duration, 1);

			const easeOutQuart = 1 - Math.pow(1 - progress, 4);

			container.scrollTop = startScrollTop + distance * easeOutQuart;

			if (progress < 1) {
				glide.current = requestAnimationFrame(animateScroll);
			}
		};

		glide.current = requestAnimationFrame(animateScroll);
	};

	/**
	 * Where to scroll so that the line being sung sits a little above the middle of the box. The lift shrinks with
	 * the box and is gone in a short one, where it would push the line out of view.
	 */
	const lineScrollTop = (container: HTMLDivElement, line: HTMLDivElement) => {
		// Measured on screen: offsetTop counts from the panel around the box, not from the box.
		const lineRect = line.getBoundingClientRect();
		const top = lineRect.top - container.getBoundingClientRect().top + container.scrollTop;
		const lift = Math.min(LINE_LIFT, Math.max(0, (container.clientHeight - NO_LIFT_HEIGHT) * LIFT_PER_PX));
		return Math.max(0, top - (container.clientHeight - lineRect.height) / 2 + lift);
	};

	useEffect(() => {
		const container = containerRef.current;
		const line = lineRefs.current[currentLineIndex];
		// A hidden tab has no size to measure: it is placed when it is shown (below).
		if (!container || !line || container.clientHeight === 0) return;
		if (placed.current) {
			smoothScrollTo(container, lineScrollTop(container, line));
		} else {
			container.scrollTop = lineScrollTop(container, line);
			placed.current = true;
		}
	}, [currentLineIndex]);

	// Better lyrics replacing these while the song plays: the line being sung is found again by time (above), and since the
	// new lines can be taller or shorter, the box is put straight back on it (no glide, so there is nothing to notice).
	const firstLyrics = useRef(lyrics);
	useLayoutEffect(() => {
		if (firstLyrics.current === lyrics) return;
		firstLyrics.current = lyrics;
		const container = containerRef.current;
		const line = lineRefs.current[lineAt(lyrics, store.get(clock))];
		if (!container || !line || container.clientHeight === 0) return;
		cancelAnimationFrame(glide.current);
		container.scrollTop = lineScrollTop(container, line);
	}, [lyrics]);

	// A resized window moves the middle, and the next line may be a while away.
	const lineIndexRef = useRef(currentLineIndex);
	lineIndexRef.current = currentLineIndex;

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const observer = new ResizeObserver(() => {
			const line = lineRefs.current[lineIndexRef.current];
			if (!line || container.clientHeight === 0) return;
			cancelAnimationFrame(glide.current);
			container.scrollTop = lineScrollTop(container, line);
			placed.current = true;
		});
		observer.observe(container);
		return () => observer.disconnect();
	}, []);

	const isPlaying = useAtomValue(isPlayingAtom);

	useEffect(() => {
		const activeLyric = lyrics[currentLineIndex];
		// A line whose words fill as they are sung has no sweep to move.
		if (!activeLyric || activeLyric.words) return;

		const totalDuration =
			(activeLyric.nextTimestamp ?? currentMedia?.duration ?? activeLyric.timestamp + 2) - activeLyric.timestamp;
		const band = lineRefs.current[currentLineIndex]?.querySelector('[data-sweep]');
		if (!band) return;
		// The browser's own animation, which runs without the page: a scripted one set a style on every frame.
		const length = Math.max(1, totalDuration * 1000);
		const sweep = band.animate([{ transform: sweepAt(0) }, { transform: sweepAt(1) }], {
			duration: length,
			fill: 'both',
			// 30 steps a second: a couple of pixels each, on a band that is all soft edge. Smooth, it had the whole window drawn
			// again for every frame of the screen, which was over half of what the lyrics cost the graphics card.
			easing: `steps(${Math.max(1, Math.ceil(length / 33))})`
		});
		sweep.pause();
		// Kept in step with the song each time the player says where it is.
		const follow = () => {
			const elapsed = Math.min(length, Math.max(0, (store.get(clock) - activeLyric.timestamp) * 1000));
			const runs = isPlaying && elapsed < length;
			if (runs && sweep.playState === 'running' && Math.abs(Number(sweep.currentTime) - elapsed) < SWEEP_DRIFT) return;
			sweep.currentTime = elapsed;
			if (runs) sweep.play();
			else sweep.pause();
		};
		follow();
		const unsubscribe = store.sub(clock, follow);
		return () => {
			unsubscribe();
			sweep.cancel();
		};
	}, [store, clock, currentLineIndex, isPlaying, lyrics, currentMedia]);

	return (
		<Flex
			ref={containerRef}
			w='100%'
			h='100%'
			pr='10px'
			pt='12px'
			pb='24px'
			direction='column'
			overflowY='auto'
				// Pulling down past the top of this list scrolls nothing else, so it can't refresh the page mid-song.
				overscrollBehavior='contain'
			overflowX='hidden'
			userSelect='text'
			style={{
				mask: 'linear-gradient(to top, transparent 0%, #000000 5%, #000000 95%, transparent 100%)',
				maskMode: 'alpha'
			}}
		>
			{lyrics.map((lyric, index) => (
				<LyricLine
					key={index}
					index={index}
					text={lyric.text}
					words={lyric.words}
					isPlaying={lineState(index, currentLineIndex) === 'active' && isPlaying}
					highlight={highlight}
					timestamp={lyric.timestamp}
					state={lineState(index, currentLineIndex)}
					canControl={canControl}
					setRef={setLineRef}
					onSeek={handleLyricClick}
					delay={Math.min(Math.abs(index - openedAt), 10) * 0.025}
 scale={scale}
				/>
			))}
		</Flex>
	);
});

const SKELETON = { startColor: '#FFFFFF10', endColor: '#FFFFFF24' } as const;

/**
 * What the Lyrics tab shows while the lyrics load: lines of different lengths where the sung ones will be, or, for the
 * styles that show a few big lines in the middle, a couple of those.
 */
function LyricsSkeleton({ stage, center }: Readonly<{ stage?: boolean; center?: boolean }>) {
	if (stage) {
		return (
			<Flex direction='column' gap='18px' w='100%' h='100%' justify='center' align={center ? 'center' : 'flex-start'} px='16px' overflow='hidden' aria-busy aria-label='Loading lyrics'>
				<Skeleton {...SKELETON} h='44px' w='88%' borderRadius='10px' />
				<Skeleton {...SKELETON} h='44px' w='62%' borderRadius='10px' />
				<Skeleton {...SKELETON} h='24px' w='72%' borderRadius='8px' opacity={0.5} mt='6px' />
			</Flex>
		);
	}
	const widths = ['82%', '58%', '70%', '90%', '46%', '76%', '64%', '88%', '52%'];

	return (
		<Flex direction='column' gap='26px' w='100%' h='100%' pt='12px' pl='8px' pr='10px' overflow='hidden' aria-busy aria-label='Loading lyrics'>
			{widths.map((width, i) => (
				<Skeleton key={i} {...SKELETON} h='30px' w={width} borderRadius='8px' opacity={Math.max(0.35, 1 - i * 0.09)} />
			))}
		</Flex>
	);
}

/** What the Related tab shows while it loads: two shelves of rows with a picture and two lines of text. */
function RelatedSkeleton() {
	return (
		<Flex direction='column' gap='24px' w='100%' aria-busy aria-label='Loading related songs'>
			{[0, 1].map((shelf) => (
				<Flex key={shelf} direction='column' gap='4px'>
					<Skeleton {...SKELETON} h='14px' w='120px' borderRadius='6px' mx='6px' mb='8px' />
					{[0, 1, 2, 3, 4].map((row) => (
						<Flex key={row} align='center' gap='12px' p='6px' opacity={Math.max(0.35, 1 - row * 0.15)}>
							<Skeleton {...SKELETON} boxSize='52px' flexShrink={0} borderRadius='6px' />
							<Flex direction='column' gap='8px' flex='1' minW={0}>
								<Skeleton {...SKELETON} h='14px' w={`${70 - ((row * 11) % 30)}%`} borderRadius='6px' />
								<Skeleton {...SKELETON} h='12px' w={`${48 - ((row * 7) % 20)}%`} borderRadius='6px' />
							</Flex>
						</Flex>
					))}
				</Flex>
			))}
		</Flex>
	);
}

/** Where the lyrics of the song are at: still being looked for, found or not, and whether they have times. */
export type LyricsStatus = { loading: boolean; found: boolean; timed: boolean };

export const Lyrics = memo(function Lyrics({
	mediaId,
	mediaName,
	mediaArtist,
	mediaAlbum,
	large,
	alignTo,
	picker = true,
	onStatus
}: Readonly<{
	mediaId?: string;
	mediaName?: string;
	mediaArtist?: string;
	mediaAlbum?: string;
	/** The full screen player's, where the lyrics have the room to be bigger. */
	large?: boolean;
	/** For the styles with a stage: what the line being sung is lined up with (the full screen player's cover). */
	alignTo?: RefObject<HTMLElement | null>;
	/** False when the style buttons are shown somewhere else (the full screen player has them in its top bar). */
	picker?: boolean;
	/** Told whether the lyrics are loading, found and timed, for whoever shows the style buttons or lays out around them. */
	onStatus?: (status: LyricsStatus) => void;
}>) {
	const style = useAtomValue(lyricsStyleAtom);
	const size = useAtomValue(lyricsSizeAtom);
	const align = useAtomValue(lyricsAlignAtom);
	// The full screen player's room depends on the window: a phone has little, a big screen a lot.
	const room = useBreakpointValue({ base: 0.6, md: 1, lg: 1.6 }) ?? 1;
	const scale = size * (large ? room : 1);
	// A list is ordinary text, not a few big lines: it is never made smaller than in the side panel.
	const listScale = size * (large ? Math.max(room, 1) : 1);
	// What has been found, and for which song: the last song's lyrics are never shown as this one's.
	const [loaded, setLoaded] = useState<{ id: string; result: LyricsResult | null; done: boolean } | null>(null);
	// The song these are the lyrics of: through a mix, the one going until the coming one takes over.
	const playing = useAtomValue(currentMediaAtom);
	const shownSong = useAtomValue(shownSongAtom);
	const currentMedia = shownSong?.id === mediaId ? shownSong : playing;
	const clock = useSongSeconds(mediaId);
	const mixed = useAtomValue(handoverAtom)?.to === mediaId;
	// What is there when the lyrics are first shown is simply there.
	const [opened, setOpened] = useState(false);
	useEffect(() => setOpened(true), []);
	const canControl = useAtomValue(canControlAtom) && playing?.id === mediaId;
	const shown = useRef<{ id: string; result: LyricsResult | null; done: boolean } | null>(null);

	// The length picks which version of the lyrics to use; it can arrive a moment after the song does.
	const duration = currentMedia?.duration ?? 0;

	useEffect(() => {
		if (!mediaId) return;
		// Every provider is asked at once. The first answer replaces the skeleton; a better one that comes later replaces
		// that answer in place (no skeleton, and the view follows the song's time, so it stays on the line being sung).
		// The cleanup stops listening when the song changes, so a slow answer for the last one can't replace this one's.
		// Asked again for the same song (its length turned up), what is showing stays until something better is found.
		// Lyrics fetched ahead of the song (see util/lyricsPrefetch.ts) show at once, with no skeleton.
		if (shown.current?.id !== mediaId) {
			shown.current = { id: mediaId, result: prefetchedLyrics(mediaId), done: false };
			setLoaded(shown.current);
		}
		return loadLyrics({
			...lyricsQuery(mediaId, mediaName, mediaArtist, mediaAlbum, duration),
			showing: shown.current.result,
			onResult: (result) => {
				shown.current = { id: mediaId, result, done: false };
				setLoaded(shown.current);
			},
			onDone: () => {
				shown.current = { id: mediaId, result: shown.current?.result ?? null, done: true };
				setLoaded(shown.current);
			}
		});
	}, [mediaId, mediaName, mediaArtist, mediaAlbum, duration]);

	const lyricsRes = loaded && loaded.id === mediaId ? loaded.result : null;
	const isLoading = !!mediaId && !lyricsRes && !(loaded?.id === mediaId && loaded.done);

	const syncedLyrics = useMemo(
		() => (lyricsRes?.type === 'synced' ? parseSyncedLyrics(lyricsRes.lyrics, lyricsRes.words) : []),
		[lyricsRes]
	);

	const seekTo = (seconds: number) => {
		if (canControl) window.dispatchEvent(new CustomEvent('harmony-seek', { detail: { seconds } }));
	};
	const timed = syncedLyrics.length > 0;
	const staged = timed && style !== 'list';
	const found = !!lyricsRes?.lyrics;

	useEffect(() => {
		onStatus?.({ loading: isLoading, found, timed });
	}, [onStatus, isLoading, found, timed]);

	// What shows under the row of buttons. Each is keyed, so one going and the next coming crossfade (a song's lyrics
	// arriving, another style being chosen) instead of swapping in a frame.
	let key: string;
	let body: ReactNode;
	if (isLoading) {
		key = staged ? 'loading-stage' : 'loading-list';
		body = <LyricsSkeleton stage={staged} center={align === 'center'} />;
	} else if (!lyricsRes?.lyrics) {
		key = 'none';
		body = (
			<Center w='100%' h='100%'>
				<Text>This song does not have lyrics.</Text>
			</Center>
		);
	} else if (timed) {
		key = style;
		body =
			style === 'list' ? (
				<SyncedLyrics key={mediaId} lyrics={syncedLyrics} currentMedia={currentMedia} canControl={canControl} scale={listScale} />
			) : (
				<StageLyrics
					lyrics={syncedLyrics}
					mode={style}
					scale={scale}
					align={align}
					duration={currentMedia?.duration ?? 0}
					alignTo={alignTo}
					onSeek={seekTo}
				/>
			);
	} else {
		// For plain lyrics, estimate timestamps based on line position and song duration
		const lines = lyricsRes.lyrics;
		key = 'plain';
		body = (
			<Flex
				key={mediaId}
				w='100%'
				h='100%'
				pr='10px'
				pt='12px'
				pb='24px'
				direction='column'
				overflowY='auto'
				// Pulling down past the top of this list scrolls nothing else, so it can't refresh the page mid-song.
				overscrollBehavior='contain'
				overflowX='hidden'
				userSelect='text'
				style={{
					mask: 'linear-gradient(to top, transparent 0%, #000000 5%, #000000 95%, transparent 100%)',
					maskMode: 'alpha'
				}}
			>
				{lines.map((l, i) => (
					<Lyric
						key={i + '-' + l}
						l={l}
						timestamp={canControl && currentMedia?.duration ? (i / lines.length) * currentMedia.duration : undefined}
						scale={listScale}
					/>
				))}
			</Flex>
		);
	}

	return (
		<Flex direction='column' w='100%' h='100%' minH={0}>
			{/* Always there, so the lyrics arriving don't push anything down. */}
			{picker && <LyricStylePicker timed={timed || isLoading} inFullscreen={large} ready={!isLoading && found} />}
			<Box flex='1' minH={0} position='relative'>
				{/* In a mix the two songs' lines pass each other; otherwise one goes before the next comes. */}
				<AnimatePresence mode={mixed ? 'sync' : 'wait'} initial={false}>
					{/* By song too, so one song's lyrics give way to the next's rather than changing under the reader. */}
					<LyricsSwap key={`${mediaId}-${key}`} songId={mediaId} arrives={opened}>
						<LyricsClock.Provider value={clock}>{body}</LyricsClock.Provider>
					</LyricsSwap>
				</AnimatePresence>
			</Box>
		</Flex>
	);
});

/** YouTube Music's own "Related" tab for the playing song: more like it, playlists, similar artists, the artist's albums. */
const Related = memo(function Related({ songId }: Readonly<{ songId: string }>) {
	const [related, setRelated] = useState<RelatedData | null | undefined>(undefined);
	const fade = useScrollFade({ axis: 'y', fade: 36 });
	const local = isLocalId(songId);

	useEffect(() => {
		if (local) return;
		let current = true;
		setRelated(undefined);
		void api.content.related(songId).then((data) => current && setRelated(data));
		return () => {
			current = false;
		};
	}, [songId, local]);

	let arrival = 0;

	if (local) return <Text opacity={0.7}>Related songs are only available for songs from YouTube Music, not for files from this device.</Text>;

	return (
		<Box ref={fade.ref} onScroll={fade.onScroll} style={fade.style} w='100%' h='100%' pr='10px' pb='24px' overflowY='auto'
				// Pulling down past the top of this list scrolls nothing else, so it can't refresh the page mid-song.
				overscrollBehavior='contain'>
			{related === undefined ? (
				<RelatedSkeleton />
			) : !related || related.shelves.length === 0 ? (
				<Text opacity={0.7}>YouTube Music has nothing related to this song.</Text>
			) : (
				<Flex direction='column' gap='24px'>
					{related.shelves.map((shelf) => (
						<Flex key={shelf.title} direction='column' gap='4px'>
							<Arrive delay={Math.min(arrival++, 12) * 0.02}>
								<Text fontWeight='bold' fontSize='sm' color='whiteAlpha.700' px='6px' pb='4px'>
									{shelf.title}
								</Text>
							</Arrive>
							{shelf.items.map((item) => (
								// The same one-after-another arrival as the queue's rows.
								<Arrive key={`${item.type}-${item.id}`} delay={Math.min(arrival++, 12) * 0.02}>
									<RelatedRow item={item} />
								</Arrive>
							))}
						</Flex>
					))}
					{related.about && (
						<Arrive delay={Math.min(arrival++, 12) * 0.02}>
						<Flex direction='column' gap='6px' px='6px'>
							<Text fontWeight='bold' fontSize='sm' color='whiteAlpha.700'>
								{related.about.title}
							</Text>
							<Text fontSize='sm' opacity={0.85} whiteSpace='pre-line'>
								{related.about.text}
							</Text>
						</Flex>
						</Arrive>
					)}
				</Flex>
			)}
		</Box>
	);
});

export default memo(function LeftMenu() {
	// Top edge only fades once scrolled, so the "Now playing" row isn't dimmed at rest.
	const playlistFade = useScrollFade({ axis: 'y', fade: 36 });
	const [currentMedia] = useAtom(currentMediaAtom);
	const lyricsSong = useAtomValue(shownSongAtom) ?? currentMedia;
	const [currentPlaylist] = useAtom(currentPlaylistAtom);
	const isSidePanelClosed = useAtomValue(isSidePanelClosedAtom);
	const setMediaControls = useSetAtom(mediaControlsAtom);
	const [tab, setTab] = useAtom(sidebarTabAtom);

	return (
		<AnimatePresence mode='popLayout'>
			{(Object.keys(currentPlaylist).length > 0 || currentMedia) && !isSidePanelClosed && (
				<Box
					as={motion.div}
					p='20px'
					pb='10px'
					pl={{ base: '20px', lg: 0 }}
					h='100%'
					w={{ base: '100%', lg: '420px', xl: '500px' }}
					minW={{ base: '100%', lg: '420px', xl: '500px' }}
					initial={{ x: 32, opacity: 0 }}
					animate={{ x: 0, opacity: 1, transition: { duration: 0.36, ease: EASE_OUT } }}
					exit={{ x: 24, opacity: 0, transition: { duration: 0.16, ease: 'easeIn' } }}
				>
					<Tabs
						isManual
						isLazy
						// Lyrics and Related need a song; without one the playlist shows, and the choice is kept.
						index={currentMedia ? tab : 0}
						onChange={setTab}
						display='flex'
						flexDirection='column'
						overflow='hidden'
						minH={0}
						w='100%'
						h='100%'
						p='10px'
						gap='10px'
						variant='unstyled'
						position='relative'
						bg='#FFFFFF10'
						borderRadius='10px'
						zIndex={2}
						alignItems='center'
					>
						<TabList w='100%' position='relative' pb='4px'>
							<Tab>Playlist</Tab>
							<Tab isDisabled={!currentMedia}>Lyrics</Tab>
							<Tab isDisabled={!currentMedia}>Related</Tab>
							<Spacer />
							<CloseButton
								onClick={() =>
									setMediaControls((controls) => ({ ...(controls ?? defaultMediaControls), isSidePanelClosed: true }))
								}
							/>
							<TabIndicator bottom={0} height='2px' bg='white' borderRadius='1px' />
						</TabList>
						<TabPanels flex='1' minH={0} w='100%'>
							<TabPanel
								h='100%'
								w='100%'
								pl='0'
								// The same room before the scrollbar as the Related tab has.
								pr='10px'
								// Room to scroll the first and last songs clear of the panel's edges.
								pt='12px'
								pb='24px'
								overflowY='auto'
				// Pulling down past the top of this list scrolls nothing else, so it can't refresh the page mid-song.
				overscrollBehavior='contain'
								ref={playlistFade.ref}
								onScroll={playlistFade.onScroll}
								style={playlistFade.style}
							>
								<Flex direction='column'>
									<QueueLists />
								</Flex>
							</TabPanel>
							<TabPanel h='100%' w='100%' pr='0' py='0'>
								{currentMedia && lyricsSong ? (
									<Lyrics
										mediaId={lyricsSong.id}
										mediaName={lyricsSong.name}
										mediaArtist={lyricsSong.artist.name}
										mediaAlbum={lyricsSong.album?.name}
									/>
								) : (
									<Text>Select a song to view lyrics.</Text>
								)}
							</TabPanel>
							<TabPanel h='100%' w='100%' pl='0' pr='0' py='0'>
								{currentMedia ? (
									<Related songId={currentMedia.id} />
								) : (
									<Text>Select a song to view related songs.</Text>
								)}
							</TabPanel>
						</TabPanels>
					</Tabs>
				</Box>
			)}
		</AnimatePresence>
	);
});
