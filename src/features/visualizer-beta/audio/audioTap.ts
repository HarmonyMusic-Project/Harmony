// The BETA's live view of the sound. It shares the analyser that `src/util/audioLevels.ts` already has listening to a copy
// of the song (captureStream), and only reads from it: it creates no node, connects nothing, never resumes, suspends or
// closes the context and never changes the analyser's fftSize, smoothing or decibel range. So it cannot add a path to the
// speakers, and what is heard, its volume and the mix's bass swap (`src/util/mixOutput.ts`) are exactly as without it.
//
// Where the browser gives no copy of the sound (Safari and iOS have no captureStream; Firefox only has mozCaptureStream,
// which the player does not use), or the page may not read it, the tap says `unavailable`. Nothing is made up in its place
// and nothing is rerouted to get around it.

/** The parts of an AudioContext the tap reads. `AudioContext` fits it. */
export interface TapContext {
	readonly state: string;
	readonly sampleRate: number;
	readonly currentTime: number;
	readonly baseLatency?: number;
	readonly outputLatency?: number;
	getOutputTimestamp?(): { contextTime?: number; performanceTime?: number };
}

/** The parts of an AnalyserNode the tap reads. `AnalyserNode` fits it. */
export interface TapAnalyser {
	readonly fftSize: number;
	readonly frequencyBinCount: number;
	readonly minDecibels: number;
	readonly maxDecibels: number;
	getFloatFrequencyData(array: Float32Array): void;
	getFloatTimeDomainData(array: Float32Array): void;
}

/** What `getAnalysisTap()` of audioLevels gives. */
export interface TapSource {
	readonly context: TapContext;
	readonly analyser: TapAnalyser;
	readonly generation: number;
}

export type TapUnavailableReason =
	/** No song element yet. */
	| 'no-player'
	/** The desktop app forbids reading its audio (reading it would stop it). */
	| 'not-readable'
	/** This browser gives no copy of the sound (Safari, iOS, Firefox). */
	| 'no-capture'
	/** Nothing is listening yet: the song has not started, or the browser refused the copy (CORS). */
	| 'not-started'
	/** The context is not running (for example it waits for a user gesture). The tap does not resume it. */
	| 'suspended';

export type TapStatus =
	| { readonly kind: 'live'; readonly generation: number }
	| { readonly kind: 'unavailable'; readonly reason: TapUnavailableReason };

/** Energy of three ranges, each 0..1 on the analyser's own decibel scale. Filled in place. */
export interface BandLevels {
	bass: number;
	mid: number;
	treble: number;
}

export interface TapEnv {
	getSource(): TapSource | null;
	canRead(): boolean;
	/** The playing element, only to tell why there is no tap. */
	getElement(): unknown;
}

export interface AudioTap {
	status(): TapStatus;
	/** Decibels per bin, low to high, in the tap's own buffer (do not keep it), or null when not live. Never NaN. */
	readSpectrumDb(): Float32Array | null;
	/** The last samples, -1..1, in the tap's own buffer (do not keep it), or null when not live. Never NaN. */
	readWaveform(): Float32Array | null;
	readBands(out: BandLevels): boolean;
	/** Hertz per bin, or null when not live. */
	binHz(): number | null;
	/** The borrowed context, or null. Never close or resume it. */
	getContext(): TapContext | null;
	/**
	 * How long a sample takes from the context to the speakers, in ms, from `getOutputTimestamp()` when it gives a sane
	 * answer, else from `outputLatency + baseLatency`, else null. A measure of the device, not of the song element.
	 */
	outputLatencyMs(perfNowMs: number): number | null;
	dispose(): void;
}

const BASS_HZ: readonly [number, number] = [20, 250];
const MID_HZ: readonly [number, number] = [250, 4000];
const TREBLE_HZ: readonly [number, number] = [4000, 16000];
/** Latencies above this are taken as a broken reading. */
const MAX_LATENCY_MS = 500;

const UNAVAILABLE: Readonly<Record<TapUnavailableReason, TapStatus>> = {
	'no-player': { kind: 'unavailable', reason: 'no-player' },
	'not-readable': { kind: 'unavailable', reason: 'not-readable' },
	'no-capture': { kind: 'unavailable', reason: 'no-capture' },
	'not-started': { kind: 'unavailable', reason: 'not-started' },
	suspended: { kind: 'unavailable', reason: 'suspended' }
};

const hasCapture = (element: unknown): boolean =>
	typeof element === 'object' &&
	element !== null &&
	typeof (element as { captureStream?: unknown }).captureStream === 'function';

export function createAudioTap(env: TapEnv): AudioTap {
	let disposed = false;
	let spectrum = new Float32Array(0);
	let wave = new Float32Array(0);
	let live: TapStatus = UNAVAILABLE['not-started'];

	const liveSource = (): TapSource | null => {
		if (disposed) return null;
		const source = env.getSource();
		return source && source.context.state === 'running' ? source : null;
	};

	const status = (): TapStatus => {
		if (disposed) return UNAVAILABLE['not-started'];
		if (!env.canRead()) return UNAVAILABLE['not-readable'];
		const element = env.getElement();
		if (!element) return UNAVAILABLE['no-player'];
		if (!hasCapture(element)) return UNAVAILABLE['no-capture'];
		const source = env.getSource();
		if (!source) return UNAVAILABLE['not-started'];
		if (source.context.state !== 'running') return UNAVAILABLE.suspended;
		if (live.kind !== 'live' || live.generation !== source.generation) {
			live = { kind: 'live', generation: source.generation };
		}
		return live;
	};

	const readSpectrumDb = (): Float32Array | null => {
		const source = liveSource();
		if (!source) return null;
		const { analyser } = source;
		if (spectrum.length !== analyser.frequencyBinCount) spectrum = new Float32Array(analyser.frequencyBinCount);
		analyser.getFloatFrequencyData(spectrum);
		// Silence reads as -Infinity: it is the bottom of the scale, so it is stored as that, not as a number made up.
		const floor = analyser.minDecibels;
		for (let i = 0; i < spectrum.length; i++) {
			const db = spectrum[i] ?? floor;
			if (!Number.isFinite(db) || db < floor) spectrum[i] = floor;
		}
		return spectrum;
	};

	const readWaveform = (): Float32Array | null => {
		const source = liveSource();
		if (!source) return null;
		const { analyser } = source;
		if (wave.length !== analyser.fftSize) wave = new Float32Array(analyser.fftSize);
		analyser.getFloatTimeDomainData(wave);
		for (let i = 0; i < wave.length; i++) if (!Number.isFinite(wave[i] ?? 0)) wave[i] = 0;
		return wave;
	};

	const binHz = (): number | null => {
		const source = liveSource();
		return source ? source.context.sampleRate / source.analyser.fftSize : null;
	};

	const bandLevel = (db: Float32Array, hz: number, range: readonly [number, number], min: number, max: number) => {
		const from = Math.max(0, Math.floor(range[0] / hz));
		const to = Math.min(db.length, Math.ceil(range[1] / hz));
		if (to <= from) return 0;
		const span = max - min;
		let sum = 0;
		for (let i = from; i < to; i++) {
			const level = span > 0 ? ((db[i] ?? min) - min) / span : 0;
			sum += level < 0 ? 0 : level > 1 ? 1 : level;
		}
		return sum / (to - from);
	};

	const readBands = (out: BandLevels): boolean => {
		const db = readSpectrumDb();
		const hz = binHz();
		const source = liveSource();
		if (!db || !hz || !source) return false;
		const { minDecibels: min, maxDecibels: max } = source.analyser;
		out.bass = bandLevel(db, hz, BASS_HZ, min, max);
		out.mid = bandLevel(db, hz, MID_HZ, min, max);
		out.treble = bandLevel(db, hz, TREBLE_HZ, min, max);
		return true;
	};

	const outputLatencyMs = (perfNowMs: number): number | null => {
		const source = liveSource();
		if (!source || !Number.isFinite(perfNowMs)) return null;
		const { context } = source;
		const stamp = context.getOutputTimestamp?.();
		if (
			stamp &&
			typeof stamp.contextTime === 'number' &&
			typeof stamp.performanceTime === 'number' &&
			Number.isFinite(stamp.contextTime) &&
			Number.isFinite(stamp.performanceTime) &&
			stamp.performanceTime > 0
		) {
			// The sample at contextTime is heard at performanceTime; the one heard now is that one plus the time since.
			const heardNow = stamp.contextTime + (perfNowMs - stamp.performanceTime) / 1000;
			const latency = (context.currentTime - heardNow) * 1000;
			if (Number.isFinite(latency) && latency >= 0 && latency <= MAX_LATENCY_MS) return latency;
		}
		const fallback = (context.outputLatency ?? Number.NaN) + (context.baseLatency ?? 0);
		if (Number.isFinite(fallback) && fallback >= 0 && fallback * 1000 <= MAX_LATENCY_MS) return fallback * 1000;
		return null;
	};

	return {
		status,
		readSpectrumDb,
		readWaveform,
		readBands,
		binHz,
		getContext: () => liveSource()?.context ?? null,
		outputLatencyMs,
		dispose: () => {
			// Only forgets: the nodes belong to audioLevels and stay as they are.
			disposed = true;
			spectrum = new Float32Array(0);
			wave = new Float32Array(0);
		}
	};
}
