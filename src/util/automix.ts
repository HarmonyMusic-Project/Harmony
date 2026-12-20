// Automix: the next song comes in under the end of this one, the way a DJ brings it in.
//
// Each song is fetched whole once, as the next one is made ready, and read (automixDsp.ts): where its sound starts and
// ends, its tempo, where its beats and bars fall, and its key. Between two songs with a clear and similar tempo the mix
// is beatmatched: the next song is sped up or slowed a few percent, without changing its pitch, so its beats land on the
// outgoing song's, and it starts on a bar line of the outgoing song. A small correction runs all through the overlap, so
// the two stay locked however late the next song actually started. Songs whose tempo can't be trusted, or differ too
// much, get an equal-power crossfade sized to the music (a song that fades out on its own isn't overlapped longer than
// its fade; a soft intro is given room).
//
// What is not here: EQ swaps (taking the bass out of one song as it comes into the other) and stem separation.

import { api } from './api';
import { isLocalId } from './localFiles';
import { localFileOf } from './localLibrary';
import { type Analysis, type Key, analyse } from './automixDsp';
import { mixLive } from './mixLive';
import { MixOutput, bassFor } from './mixOutput';

export type { Analysis };

const analyses = new Map<string, Analysis>();
export const analysisOf = (id: string) => analyses.get(id);

let fadeSupport: boolean | undefined;
/** iPhones and iPads don't let a page set the volume, so there a song can't be faded: it ends and the next begins. */
export function canFade() {
	if (typeof window === 'undefined') return false;
	if (fadeSupport === undefined) {
		try {
			const probe = new Audio();
			probe.volume = 0.5;
			fadeSupport = probe.volume === 0.5;
		} catch {
			fadeSupport = false;
		}
	}
	return fadeSupport;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// ---------------------------------------------------------------- reading a song

let worker: Worker | null | undefined;
let requests = 0;
const waiting = new Map<number, (analysis: Analysis | null) => void>();

function analyseAway(channels: Float32Array[], sampleRate: number): Promise<Analysis | null> {
	if (worker === undefined) {
		try {
			worker = new Worker(new URL('./automixWorker.ts', import.meta.url));
			worker.onmessage = ({ data }: MessageEvent<{ id: number; analysis: Analysis | null }>) => {
				waiting.get(data.id)?.(data.analysis);
				waiting.delete(data.id);
			};
			worker.onerror = () => {
				worker = null;
				waiting.forEach((resolve) => resolve(null));
				waiting.clear();
			};
		} catch {
			worker = null;
		}
	}
	if (!worker) {
		// No worker to be had: it is done here, which is slower but works.
		try {
			return Promise.resolve(analyse(channels, sampleRate));
		} catch {
			return Promise.resolve(null);
		}
	}
	return new Promise((resolve) => {
		const id = ++requests;
		waiting.set(id, resolve);
		worker!.postMessage(
			{ id, channels, sampleRate },
			channels.map((channel) => channel.buffer as ArrayBuffer)
		);
	});
}

const RATE = 22050;
/** The biggest local file read whole for Automix: past it the song just plays, with a plain fade. */
const LOCAL_READ_LIMIT = 80 * 1024 * 1024;
const reading = new Map<string, Promise<Analysis | null>>();

/** Decodes the sound to a low-rate mono copy (all the analysis needs) and has it read. */
function read(id: string, bytes: ArrayBuffer): Promise<Analysis | null> {
	const known = analyses.get(id);
	if (known) return Promise.resolve(known);
	let job = reading.get(id);
	if (!job) {
		job = (async () => {
			try {
				const decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
				// Copies: the decoder's own arrays can't be handed on, and the worker does the rest of the work.
				const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) =>
					decoded.getChannelData(c).slice()
				);
				const analysis = await analyseAway(channels, decoded.sampleRate);
				if (analysis) analyses.set(id, analysis);
				return analysis;
			} catch {
				// A song that can't be read still plays; it just gets the plain transition.
				return null;
			} finally {
				reading.delete(id);
			}
		})();
		reading.set(id, job);
	}
	return job;
}

/**
 * Fetches a song whole, once, and reads it. The player then plays that copy, so the song is not downloaded twice.
 * Null if it can't be fetched, in which case the song simply streams as usual.
 */
export async function prepare(id: string): Promise<{ url: string; analysis: Analysis | null } | null> {
	if (isLocalId(id)) {
		// A file from this device is played from the file itself; it is only read, and only if it is not too big to hold in memory.
		const file = localFileOf(id);
		if (!file) return null;
		const analysis = file.size <= LOCAL_READ_LIMIT ? await read(id, await file.arrayBuffer()).catch(() => null) : null;
		return { url: URL.createObjectURL(file), analysis };
	}
	try {
		const response = await fetch(api.getStreamURL(id));
		if (!response.ok) return null;
		const bytes = await response.arrayBuffer();
		const url = URL.createObjectURL(
			new Blob([bytes], {
				type: response.headers.get('content-type') || 'audio/mp4'
			})
		);
		return { url, analysis: await read(id, bytes) };
	} catch {
		return null;
	}
}

/** Reads a song that is already playing (so it has no copy of its own to read), once. */
export async function study(id: string): Promise<Analysis | null> {
	const known = analyses.get(id);
	if (known) return known;
	const pending = reading.get(id);
	if (pending) return pending;
	if (isLocalId(id)) {
		const file = localFileOf(id);
		return file && file.size <= LOCAL_READ_LIMIT ? await read(id, await file.arrayBuffer()).catch(() => null) : null;
	}
	try {
		const response = await fetch(api.getStreamURL(id));
		return response.ok ? await read(id, await response.arrayBuffer()) : null;
	} catch {
		return null;
	}
}

// ---------------------------------------------------------------- beats on a timeline

/** How many beats into the song a moment is, with the fraction of the beat gone by. Before and after the beats it carries on at the nearest beat's pace. */
export function beatAt(beats: number[], time: number) {
	const last = beats.length - 1;
	if (last < 1) return 0;
	if (time <= beats[0]!) return (time - beats[0]!) / (beats[1]! - beats[0]!);
	if (time >= beats[last]!) return last + (time - beats[last]!) / (beats[last]! - beats[last - 1]!);
	let low = 0;
	let high = last;
	while (high - low > 1) {
		const middle = (low + high) >> 1;
		if (beats[middle]! <= time) low = middle;
		else high = middle;
	}
	return low + (time - beats[low]!) / (beats[high]! - beats[low]!);
}

/** The moment a beat (counted as in beatAt) falls on. */
export function timeOfBeat(beats: number[], beat: number) {
	const last = beats.length - 1;
	if (beat <= 0) return beats[0]! + beat * (beats[1]! - beats[0]!);
	if (beat >= last) return beats[last]! + (beat - last) * (beats[last]! - beats[last - 1]!);
	const index = Math.floor(beat);
	return beats[index]! + (beat - index) * (beats[index + 1]! - beats[index]!);
}

/**
 * The tempo around a beat, from the typical spacing of the beats near it (the median, so the odd late or early beat that a
 * live recording or a slowing end gives doesn't move it): a song that speeds up or slows is not held to its overall average.
 */
function tempoNear(beats: number[], index: number) {
	const from = Math.max(0, index - 12);
	const to = Math.min(beats.length - 1, index + 12);
	const gaps: number[] = [];
	for (let i = from + 1; i <= to; i++) gaps.push(beats[i]! - beats[i - 1]!);
	gaps.sort((x, y) => x - y);
	return 60 / (gaps[Math.floor(gaps.length / 2)] ?? 0.5);
}

// ---------------------------------------------------------------- planning

/** How much quieter, as a multiple of the volume, each song is held while they overlap so that neither drowns the other. */
export type Trims = { out: number; in: number };

type Plan = { trims: Trims };
export type FadeMix = Plan & { kind: 'fade'; overlap: number; startAt: number };
export type BeatMix = Plan & {
	kind: 'beat';
	/** The moment in the outgoing song where the next one comes in, on one of its bar lines. */
	startAt: number;
	/** How long the two overlap, in seconds of the outgoing song. */
	overlap: number;
	/**
	 * Whether the tempos are matched. If so the next song is sped up or slowed to the outgoing tempo and kept in step with
	 * it; if not it plays at its own speed from the bar line, for a short overlap only, as a DJ would cut between two
	 * tempos that can't be mixed.
	 */
	sync: boolean;
	/** How much faster (1.04) or slower (0.96) the next song plays to keep to the outgoing tempo. */
	rate: number;
	/** How many of the outgoing song's beats make one of the next one's: 1, or 2 / 0.5 when one is in half time. */
	m: number;
	/** The tempo the two share while they overlap. */
	bpm: number;
	/** The beat of each song where they meet. */
	outBeat: number;
	inBeat: number;
	outBeats: number[];
	inBeats: number[];
	/**
	 * Set for a mix that brings the next song in on its drop. The outgoing song plays until then (`at`, in its own time) and
	 * is gone within `tail` seconds after it; the next song starts the bar before its drop, under the outgoing song's last bar.
	 */
	drop: { at: number; tail: number } | null;
};
export type Mix = FadeMix | BeatMix;

/** Songs in clashing keys play together for less time. Unknown or unsure keys clash with nothing. */
function clash(a: Key | null, b: Key | null) {
	if (!a || !b || a.confidence < 0.3 || b.confidence < 0.3) return false;
	// Position on the circle of fifths of the major key sharing the key's notes.
	const place = (key: Key) => ((key.minor ? key.tonic + 3 : key.tonic) * 7) % 12;
	const gap = (place(a) - place(b) + 12) % 12;
	const distance = Math.min(gap, 12 - gap);
	return !(distance === 0 || (distance === 1 && a.minor === b.minor));
}

/** Where the bars begin: every fourth beat from the one found, or every beat if the bar line couldn't be told. */
const onBar = (analysis: Analysis, index: number) => analysis.downbeat < 0 || index % 4 === analysis.downbeat;

/** About how long, in seconds, two songs overlap when the music doesn't say otherwise. */
export const MIX_SECONDS = 10;
/** The longest an overlap goes. */
const MAX_OVERLAP = 18;

export const MIN_TEMPO_CONFIDENCE = 0.35;
const MAX_STRETCH = 0.08;

/**
 * Songs differ in loudness, and the quieter is drowned by the louder where they meet. The louder is held down to the other's
 * level (by at most 8 dB, and not at all within 1.5 dB), which an element's volume can do, where it couldn't raise the quiet.
 * The next song is held down at first if it is the louder and then eased up to its own volume once the other has gone.
 */
export function levelTrims(outgoing: Analysis | undefined, incoming: Analysis | undefined): Trims {
	if (!outgoing || !incoming) return { out: 1, in: 1 };
	const louder = outgoing.lufs - incoming.lufs;
	if (Math.abs(louder) < 1.5) return { out: 1, in: 1 };
	const factor = 10 ** (-Math.min(8, Math.abs(louder)) / 20);
	return louder > 0 ? { out: factor, in: 1 } : { out: 1, in: factor };
}

/**
 * The music decides how long the songs overlap: where the outgoing song has an outro (it fades or thins out) and the
 * incoming one an intro (it builds), they overlap for as long as the shorter lasts, so one's outro is the other's intro;
 * with only one of those, for as long as it lasts; with neither, the length chosen. In whole bars of 2, 4, 8 or 16.
 */
function wantedBars(out: Analysis, inn: Analysis, barLength: number) {
	const outro = out.outroLen >= 3 ? out.outroLen : 0;
	const intro = inn.introLen >= 3 ? inn.introLen : 0;
	const want = clamp(outro && intro ? Math.min(outro, intro) : outro || intro || MIX_SECONDS, 6, MAX_OVERLAP);
	const options = [2, 4, 8, 16].filter((bars) => bars * barLength <= MAX_OVERLAP);
	return options.reduce(
		(best, bars) => (Math.abs(bars * barLength - want) < Math.abs(best * barLength - want) ? bars : best),
		options[0] ?? 2
	);
}

/**
 * Whether the `count` beats from beat `from` can be held to: struck as firmly as the song's beats are on the whole, and
 * spaced like a steady tempo spaces them. A beat grid slips in a breakdown or a change of tempo, and a mix laid on a
 * slipped grid would have the beats of one song fall between those of the other.
 */
export function steadyBeats(analysis: Analysis, from: number, count: number) {
	const to = Math.min(analysis.beats.length - 1, from + count);
	const n = to - from + 1;
	if (from < 0 || n < 5) return false;

	const strengths = analysis.beatStrength;
	const overall = strengths.reduce((sum, value) => sum + value, 0) / Math.max(1, strengths.length);
	let here = 0;
	for (let i = from; i <= to; i++) here += strengths[i] ?? 0;
	if (here / n < 0.6 * overall) return false;

	// How far the beats stray from the straight line through them.
	let sx = 0;
	let sy = 0;
	let sxx = 0;
	let sxy = 0;
	for (let k = 0; k < n; k++) {
		const y = analysis.beats[from + k]!;
		sx += k;
		sy += y;
		sxx += k * k;
		sxy += k * y;
	}
	const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
	const start = (sy - slope * sx) / n;
	let error = 0;
	for (let k = 0; k < n; k++) error += (analysis.beats[from + k]! - (start + slope * k)) ** 2;
	return Math.sqrt(error / n) <= 0.015;
}

function planBeats(out: Analysis, inn: Analysis): BeatMix | null {
	if (out.tempoConfidence < MIN_TEMPO_CONFIDENCE || inn.tempoConfidence < MIN_TEMPO_CONFIDENCE) return null;
	if (out.beats.length < 16 || inn.beats.length < 16) return null;

	const barLength = 240 / out.bpm;
	let bars = wantedBars(out, inn, barLength);
	if (clash(out.keyOut, inn.keyIn)) bars = Math.min(bars, 2);

	// The latest bar line from which the overlap still ends with the sound, but not so early the song has barely begun.
	let outIndex = -1;
	for (; bars >= 1; bars = Math.floor(bars / 2)) {
		const limit = out.lastAudible + 0.5 - bars * barLength;
		outIndex = -1;
		for (let i = out.beats.length - 1; i >= 0; i--) {
			if (out.beats[i]! <= limit && onBar(out, i) && steadyBeats(out, i, bars * 4)) {
				outIndex = i;
				break;
			}
			// Further back than a little way, the song's own earlier parts are being mixed out: not what was wanted.
			if (out.beats[i]! < limit - 30) break;
		}
		if (outIndex >= 0 && out.beats[outIndex]! >= out.duration * 0.4) break;
		outIndex = -1;
	}
	if (outIndex < 0 || bars < 1) return null;

	// The next song comes in on its first bar line that has sound and a beat that can be held to (within a few bars).
	const inIndex = inn.beats.findIndex(
		(time, i) =>
			time >= inn.firstAudible - 0.1 &&
			onBar(inn, i) &&
			steadyBeats(inn, i, bars * 4) &&
			time < inn.firstAudible + 20
	);
	if (inIndex < 0) return null;

	const outBpm = tempoNear(out.beats, outIndex);
	const inBpm = tempoNear(inn.beats, inIndex);
	const shared = {
		kind: 'beat' as const,
		startAt: out.beats[outIndex]!,
		outBeat: outIndex,
		inBeat: inIndex,
		outBeats: out.beats,
		inBeats: inn.beats,
		drop: null,
		trims: levelTrims(out, inn)
	};

	// Match tempos, allowing for one song being in half time of the other.
	let best: { m: number; rate: number } | null = null;
	for (const m of [1, 2, 0.5]) {
		const rate = outBpm / m / inBpm;
		if (Math.abs(rate - 1) <= MAX_STRETCH && (!best || Math.abs(rate - 1) < Math.abs(best.rate - 1)))
			best = { m, rate };
	}
	if (best) {
		return { ...shared, sync: true, overlap: bars * 4 * (60 / outBpm), rate: best.rate, m: best.m, bpm: outBpm };
	}

	// Tempos that can't be matched: still on the bar line, but quickly, two bars, with neither song stretched, for two
	// songs at different tempos overlapped for long only flam. Unless one is already fading out or the other builds up
	// from nearly nothing: where that masks the clash, they take the time the music gives them.
	const masked = out.outroLen >= 3 || inn.introLen >= 3;
	const overlap = masked ? bars * 4 * (60 / outBpm) : clamp(2 * 4 * (60 / outBpm), 3, 6);
	return { ...shared, sync: false, overlap, rate: 1, m: 1, bpm: outBpm };
}

/** How many bars of the next song, before its drop, play under the end of the outgoing one. */
const PRE_BARS = 1;
/** An intro shorter than this isn't worth skipping. */
const MIN_SKIPPED_INTRO = 12;

/**
 * The mix Spotify makes (and DJs do) when the next song opens with a long build: it is brought in on its drop, the first
 * point where it comes in at full weight, not at its start. The outgoing song plays out to its end; the next song starts a
 * bar before its drop, under the outgoing song's last bar, sped or slowed to the outgoing tempo, and the drop falls on the
 * outgoing song's last bar line. Where the outgoing song fades out instead of ending, the drop falls where its fade begins.
 */
function planDrop(out: Analysis, inn: Analysis): BeatMix | null {
	if (inn.dropBeat < 0 || out.beats.length < 16 || inn.beats.length < 16) return null;
	if (out.tempoConfidence < MIN_TEMPO_CONFIDENCE || inn.tempoConfidence < MIN_TEMPO_CONFIDENCE) return null;
	const dropTime = inn.beats[inn.dropBeat]!;
	if (dropTime - inn.firstAudible < MIN_SKIPPED_INTRO) return null;
	const pre = 4 * PRE_BARS;
	if (inn.dropBeat - pre < 0 || !steadyBeats(inn, inn.dropBeat - pre, pre + 8)) return null;

	// Where the drop falls in the outgoing song: on its last beat (a song that ends on a hit ends on the one), or where a
	// long fade-out begins. The end of a song is where its beats are least steady (a live recording slows, a track
	// ritards), so no steadiness is asked of it: all that is at stake is where its last bar meets the next song's build.
	const soft = out.outroLen >= 6;
	let outDrop = -1;
	if (soft) {
		const from = out.lastAudible - Math.min(out.outroLen, 16);
		outDrop = out.beats.findIndex((time, i) => time >= from && onBar(out, i));
	} else {
		for (let i = out.beats.length - 1; i >= 0; i--) {
			if (out.beats[i]! <= out.lastAudible + 0.2) {
				outDrop = i;
				break;
			}
		}
	}
	if (outDrop - pre < 0 || out.beats[outDrop - pre]! < out.duration * 0.4) return null;

	const outBpm = tempoNear(out.beats, outDrop);
	const inBpm = tempoNear(inn.beats, inn.dropBeat);
	let best: { m: number; rate: number } | null = null;
	for (const m of [1, 2, 0.5]) {
		const rate = outBpm / m / inBpm;
		if (Math.abs(rate - 1) <= MAX_STRETCH && (!best || Math.abs(rate - 1) < Math.abs(best.rate - 1)))
			best = { m, rate };
	}

	const startAt = out.beats[outDrop - pre]!;
	const at = out.beats[outDrop]!;
	const tail = soft ? clamp(Math.min(out.outroLen, 8), 2, 8) : 0.3;
	return {
		kind: 'beat',
		startAt,
		overlap: at - startAt + tail,
		sync: !!best,
		rate: best?.rate ?? 1,
		m: best?.m ?? 1,
		bpm: outBpm,
		outBeat: outDrop,
		inBeat: inn.dropBeat,
		outBeats: out.beats,
		inBeats: inn.beats,
		drop: { at, tail },
		trims: levelTrims(out, inn)
	};
}

/**
 * A fade like Mixxx's Auto DJ, for songs whose beats can't be used: a song that fades out on its own is not overlapped
 * longer than its fade, and one that opens softly is given room to; two that start and stop abruptly get the full length.
 * Missing analysis (a song that couldn't be read) means the plain length.
 */
export function planFade(
	outgoing: Analysis | undefined,
	incoming: Analysis | undefined,
	max: number,
	duration: number
): FadeMix {
	let overlap = max;
	if (outgoing && outgoing.outroLen >= 2) overlap = Math.min(overlap, outgoing.outroLen + 1);
	if (incoming && incoming.introLen >= 2) overlap = Math.max(overlap, Math.min(incoming.introLen, max));
	// Never so long that the song is mostly overlap.
	overlap = clamp(overlap, 1, Math.max(1, Math.min(max, duration / 3)));

	const end = outgoing ? outgoing.lastAudible : duration;
	return { kind: 'fade', overlap, startAt: Math.max(0, end - overlap), trims: levelTrims(outgoing, incoming) };
}

export function planMix(
	outgoing: Analysis | undefined,
	incoming: Analysis | undefined,
	max: number,
	duration: number
): Mix {
	const beat = outgoing && incoming ? (planDrop(outgoing, incoming) ?? planBeats(outgoing, incoming)) : null;
	return beat ?? planFade(outgoing, incoming, max, duration);
}

// ---------------------------------------------------------------- playing the overlap

/** How long the next song takes to return to its own tempo and volume once the other has gone. */
const SETTLE = 8000;

/**
 * Lowers one element while raising the other, with equal power: the two volumes together stay as loud as one, so the
 * middle doesn't sag. The volume is read on every step, so a change by the listener during it is respected. The trims
 * hold the louder song down to the other's level; the next song's is then eased away once the first has gone. In a long
 * enough overlap the bass is swapped as well (see mixOutput.ts).
 */
export function crossfade(
	from: HTMLMediaElement,
	to: HTMLMediaElement,
	seconds: number,
	level: () => number,
	trims: Trims,
	onDone: () => void,
	onSettled: () => void
) {
	const started = performance.now();
	const output = new MixOutput(from, to, seconds >= 2.5);
	let done = false;
	let cancelled = false;
	let settling: ReturnType<typeof setInterval> | undefined;

	const finish = () => {
		if (done) return;
		done = true;
		clearInterval(timer);
		onDone();
		void output
			.release(() => level() * trims.in)
			.then(() => {
				if (cancelled) return;
				if (trims.in < 0.99 && !to.paused) {
					const began = performance.now();
					settling = setInterval(() => {
						const q = clamp((performance.now() - began) / SETTLE, 0, 1);
						to.volume = clamp(level() * (trims.in + (1 - trims.in) * q), 0, 1);
						if (q >= 1) {
							clearInterval(settling);
							settling = undefined;
							onSettled();
						}
					}, 100);
				} else {
					to.volume = clamp(level(), 0, 1);
					onSettled();
				}
			});
	};
	const step = () => {
		const progress = clamp((performance.now() - started) / (seconds * 1000), 0, 1);
		mixLive.progress = progress;
		mixLive.gone = 1 - Math.cos((progress * Math.PI) / 2);
		const held = 1 - (1 - trims.out) * clamp(progress / 0.4, 0, 1);
		output.set(
			level() * held * Math.cos((progress * Math.PI) / 2),
			level() * trims.in * Math.sin((progress * Math.PI) / 2),
			bassFor('out', progress),
			bassFor('in', progress)
		);
		if (progress >= 1) finish();
	};
	const timer = setInterval(step, 40);
	step();

	return {
		finish,
		/** Stops everything at once, the next song at its own volume. */
		cancel() {
			cancelled = true;
			done = true;
			clearInterval(timer);
			if (settling) clearInterval(settling);
			output.dispose(level());
			onSettled();
		}
	};
}

/**
 * Plays out a mix on the bar line. With the tempos matched, the next song is put where it must be for its beats to fall
 * on the outgoing song's and started at the matched tempo; from then on, its position is compared with where the
 * outgoing song says it should be and its speed nudged (never more than 4%) until they agree. The fade follows the
 * outgoing song's position rather than the clock, so a pause or a stall in either can't leave the volumes out of step.
 * Once the outgoing song is gone the next one eases back to its own tempo (and volume). Without matched tempos it is
 * only placed on the bar line and left to play at its own speed. The caller starts the next song playing.
 */
export function beatMix(
	outgoing: HTMLMediaElement,
	incoming: HTMLMediaElement,
	mix: BeatMix,
	level: () => number,
	onDone: () => void,
	onSettled: () => void
) {
	const wall = (60 / mix.bpm) * mix.m; // seconds one of the next song's beats takes while the two are matched
	const wanted = (time: number) => mix.inBeat + (beatAt(mix.outBeats, time) - mix.outBeat) / mix.m;
	// Without matched tempos the next song just plays from its own bar line at its own speed.
	const where = (time: number) =>
		Math.max(
			0,
			mix.sync
				? timeOfBeat(mix.inBeats, wanted(time))
				: mix.inBeats[mix.inBeat]! + (time - (mix.drop?.at ?? mix.startAt))
		);
	const { trims } = mix;
	const output = new MixOutput(outgoing, incoming, mix.overlap >= 2.5 || !!mix.drop);

	(incoming as HTMLMediaElement & { preservesPitch?: boolean }).preservesPitch = true;
	incoming.playbackRate = mix.rate;
	incoming.volume = 0;
	try {
		incoming.currentTime = where(outgoing.currentTime);
	} catch {
		// It starts from the beginning, and the correction below does what it can.
	}

	let finished = false;
	let cancelled = false;
	let settling: ReturnType<typeof setInterval> | undefined;
	let relocked = false;
	// The position the element reports moves in small steps, so the error is smoothed before it is acted on.
	let smooth = 0;

	const settle = () => {
		const from = incoming.playbackRate;
		const began = performance.now();
		settling = setInterval(() => {
			const q = clamp((performance.now() - began) / SETTLE, 0, 1);
			incoming.playbackRate = 1 + (from - 1) * (1 - q);
			incoming.volume = clamp(level() * (trims.in + (1 - trims.in) * q), 0, 1);
			if (q >= 1) {
				clearInterval(settling);
				settling = undefined;
				onSettled();
			}
		}, 100);
	};

	const finish = () => {
		if (finished) return;
		finished = true;
		clearInterval(timer);
		onDone();
		void output
			.release(() => level() * trims.in)
			.then(() => {
				if (cancelled) return;
				if ((Math.abs(incoming.playbackRate - 1) > 0.002 || trims.in < 0.99) && !incoming.paused) settle();
				else {
					incoming.playbackRate = 1;
					incoming.volume = clamp(level(), 0, 1);
					onSettled();
				}
			});
	};

	const step = () => {
		const time = outgoing.currentTime;
		const progress = clamp((time - mix.startAt) / mix.overlap, 0, 1);
		mixLive.progress = progress;
		mixLive.gone = 1 - Math.cos((progress * Math.PI) / 2);
		const volume = level();
		if (mix.drop) {
			// A mix on a drop: the outgoing song is at full until the drop, then gone; the next one is there from the start of
			// its build. The bass is swapped on the drop itself, so its low end lands clean.
			const since = time - mix.drop.at;
			const gone = since <= 0 ? 1 : Math.cos(clamp(since / mix.drop.tail, 0, 1) * (Math.PI / 2));
			mixLive.gone = 1 - gone;
			const held = 1 - (1 - trims.out) * clamp(since / 0.3, 0, 1);
			const swap = clamp((since + 0.05) / 0.15, 0, 1);
			const eased = swap * swap * (3 - 2 * swap);
			output.set(
				volume * held * gone,
				volume * trims.in * clamp((time - mix.startAt) / 0.08, 0, 1),
				-26 * eased,
				-18 * (1 - eased)
			);
		} else {
			const held = 1 - (1 - trims.out) * clamp(progress / 0.4, 0, 1);
			output.set(
				volume * held * Math.cos((progress * Math.PI) / 2),
				volume * trims.in * Math.sin((progress * Math.PI) / 2),
				bassFor('out', progress),
				bassFor('in', progress)
			);
		}

		if (mix.sync && !incoming.paused && incoming.readyState >= 2) {
			// Seconds the next song is behind where it should be (negative: ahead).
			const behind = (wanted(time) - beatAt(mix.inBeats, incoming.currentTime)) * wall;
			if ((relocked || progress >= 0.3) && Math.abs(behind) > 0.8) {
				// The listener has moved the song they are hearing: the beats are theirs to follow now, not the mix's.
				finish();
				return;
			}
			if (!relocked && progress < 0.3 && Math.abs(behind) > 0.15) {
				// Further out than speeding up can mend: put it right, now, while it's still too quiet to hear the jump.
				relocked = true;
				incoming.currentTime = where(time);
			} else {
				smooth = smooth * 0.75 + behind * 0.25;
				// Within 6 ms the beats are as together as the ear can tell: left alone, rather than hunted.
				const push = Math.abs(smooth) < 0.006 ? 0 : smooth;
				incoming.playbackRate = mix.rate * (1 + clamp(push * 1.2, -0.04, 0.04));
			}
		}
		if (progress >= 1 || outgoing.ended || outgoing.paused) finish();
	};
	const timer = setInterval(step, 20);
	step();

	return {
		finish,
		/** Stops everything at once, back at the song's own tempo and volume. */
		cancel() {
			cancelled = true;
			finished = true;
			clearInterval(timer);
			if (settling) clearInterval(settling);
			output.dispose(level());
			incoming.playbackRate = 1;
			onSettled();
		}
	};
}
