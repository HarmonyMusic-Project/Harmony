// How loud the playing song is in four pitch ranges, for the sound wave on its cover. It listens to a copy of the
// audio (captureStream), so what you hear never passes through here and can't be silenced or delayed by it.

// Ranges of frequency bins, low to high (about 190 Hz a bin).
const BANDS = [
	[0, 2],
	[2, 8],
	[8, 24],
	[24, 64]
] as const;

let context: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let source: AudioNode | null = null;
// An element can only be turned into a source once, so each keeps its own.
const elementSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
let volumeGain: GainNode | null = null;
let followed: { media: HTMLMediaElement; apply: () => void } | null = null;

// What the app asks to be heard, or null while a mix is moving the element's volume itself. Taken from the app rather
// than read back from the element, which on Linux can still report the old volume just after it was changed: a click
// on the slider, being a single change, then did nothing.
let appLevel: () => number | null = () => null;

export function setLevelSource(source: () => number | null) {
	appLevel = source;
}

/** To be called when what the app asks for has changed. */
export const refreshVolume = () => followed?.apply();

/** Keeps the gain at the app's volume, since the element's own no longer reaches the speakers. */
function followVolume(media: HTMLMediaElement, gain: GainNode) {
	const apply = () => {
		gain.gain.value = appLevel() ?? (media.muted ? 0 : Math.min(1, Math.max(0, media.volume)));
	};
	if (followed?.media !== media) {
		followed?.media.removeEventListener('volumechange', followed.apply);
		media.addEventListener('volumechange', apply);
		followed = { media, apply };
	}
	apply();
}
let bins: Uint8Array;
// A finer one for the visualizer, which wants many more bins than the four ranges above (about 21 Hz a bin).
let fine: AnalyserNode | null = null;
let fineBins: Uint8Array;
let fineDb: Float32Array;
let waveBins: Uint8Array;
// Each range's recent quietest and loudest, so every bar uses its whole height whatever the song's mix.
const floors = BANDS.map(() => 1);
const peaks = BANDS.map(() => 0);

/** What the Visualizer BETA may read: the context and the fine analyser above. Only read from them. */
export interface AnalysisTap {
	readonly context: AudioContext;
	readonly analyser: AnalyserNode;
	/** Goes up each time a new song is listened to (the source behind the analyser was made again). */
	readonly generation: number;
}
// Added for the BETA (T03); it changes nothing of what listenTo does.
let tap: AnalysisTap | null = null;

/**
 * Asking to read audio that may not be read stops it playing. That is the case in desktop app versions that don't
 * say otherwise, so there the wave keeps its plain animation.
 */
export const canReadAudio = () => {
	if (typeof window === 'undefined') return false;
	const desktop = (window as { api?: { readableAudio?: boolean } }).api;
	return !desktop || !!desktop.readableAudio;
};

const isDesktopApp = () => typeof window !== 'undefined' && !!(window as { api?: unknown }).api;

// Listening costs all the while it goes on, read or not: the song is copied and worked through a second time. So when nothing
// has read it for a while (paused, a hidden page, nothing on screen that moves with the sound) it is let go of, and the
// next one to read it takes it up again.
const REST_AFTER_MS = 4000;
let lastRead = 0;
let restCheck: ReturnType<typeof setTimeout> | undefined;
let captured: MediaStream | null = null;
/** The element that was being listened to when it was let go of. */
let resting: unknown = null;

const letGo = () => {
	source?.disconnect();
	source = null;
	// The copies' own tracks: stopping them does nothing to the song that plays.
	for (const track of captured?.getTracks?.() ?? []) track.stop();
	captured = null;
};

function restWhenUnread(media: unknown) {
	clearTimeout(restCheck);
	lastRead = Date.now();
	const check = () => {
		if (Date.now() - lastRead < REST_AFTER_MS) {
			restCheck = setTimeout(check, REST_AFTER_MS);
			return;
		}
		letGo();
		resting = media;
		void context?.suspend?.();
	};
	restCheck = setTimeout(check, REST_AFTER_MS);
}

/** Called by all that read. */
function reading() {
	lastRead = Date.now();
	if (!resting) return;
	const media = resting;
	resting = null;
	listenTo(media);
}

/** Starts listening to the element's current song. Call each time a song starts playing. */
export function listenTo(element: unknown) {
	const media = element as (HTMLMediaElement & { captureStream?: () => MediaStream }) | null;
	if (!media || !canReadAudio()) return;
	// Firefox and Safari in the browser would need the audio rerouted, so they keep the plain animation. The desktop app's
	// web view on Linux has no captureStream either, but there the song is served with the headers that let it be read, so
	// it is read by routing it through the audio context.
	const viaElement = !media.captureStream && isDesktopApp();
	if (!media.captureStream && !viaElement) return;

	try {
		let stream: MediaStream | null = null;
		if (!viaElement) {
			stream = media.captureStream?.() ?? null;
			if (!stream || stream.getAudioTracks().length === 0) return;
		}

		context ??= new AudioContext();
		void context.resume();
		if (!analyser) {
			analyser = context.createAnalyser();
			analyser.fftSize = 256;
			// Smoothed at each reading, of which there are about 30 a second (pace.ts).
			analyser.smoothingTimeConstant = 0.56;
			bins = new Uint8Array(analyser.frequencyBinCount);
		}
		letGo();
		resting = null;
		if (!fine) {
			fine = context.createAnalyser();
			fine.fftSize = 2048;
			fine.smoothingTimeConstant = 0.55;
			fineBins = new Uint8Array(fine.frequencyBinCount);
			fineDb = new Float32Array(fine.frequencyBinCount);
			waveBins = new Uint8Array(fine.fftSize);
		}
		if (stream) {
			source = context.createMediaStreamSource(stream);
			captured = stream;
			// Not where the song itself plays through here: letting go of it would silence it.
			restWhenUnread(media);
		} else {
			let node = elementSources.get(media);
			if (!node || node.context !== context) {
				node = context.createMediaElementSource(media);
				elementSources.set(media, node);
			}
			// The song now plays through here, so it has to be sent on to the speakers too. The web view on Linux then
			// ignores the element's volume and mute, so a gain applies them instead.
			const gain = (volumeGain ??= context.createGain());
			followVolume(media, gain);
			node.connect(gain);
			gain.connect(context.destination);
			source = node;
		}
		source.connect(analyser);
		source.connect(fine);
		tap = { context, analyser: fine, generation: (tap?.generation ?? 0) + 1 };
	} catch {
		// Audio the page isn't allowed to read: the plain animation stays.
		letGo();
	}
}

/** A level from 0 to 1 for each range, or null when the song can't be heard here. */
export function readLevels(): number[] | null {
	reading();
	if (!analyser || !source || context?.state !== 'running') return null;

	analyser.getByteFrequencyData(bins);
	let heard = 0;
	const levels = BANDS.map(([from, to], i) => {
		let sum = 0;
		for (let bin = from; bin < to; bin++) sum += bins[bin] ?? 0;
		const level = sum / (to - from) / 255;
		heard += level;
		floors[i] = Math.min(level, floors[i]! + 0.0008);
		peaks[i] = Math.max(level, peaks[i]! - 0.002);
		// Partly the plain loudness, so a steady passage doesn't flatten the bars.
		return 0.6 * ((level - floors[i]!) / Math.max(peaks[i]! - floors[i]!, 0.15)) + 0.4 * level;
	});

	return heard > 0 ? levels : null;
}

/** The whole spectrum, 0 to 255 per bin from low to high (about 21 Hz a bin), or null when the song can't be heard here. */
export function readSpectrum(): Uint8Array | null {
	reading();
	if (!fine || !source || context?.state !== 'running') return null;
	fine.getByteFrequencyData(fineBins);
	return fineBins;
}

/**
 * The whole spectrum in decibels per bin (about -100 for nothing, 0 for full scale), from low to high, or null when the
 * song can't be heard here. Unlike the byte one it doesn't stop at -30 dB, where a loud song fills every bin.
 */
export function readSpectrumDb(): Float32Array | null {
	reading();
	if (!fine || !source || context?.state !== 'running') return null;
	fine.getFloatFrequencyData(fineDb);
	return fineDb;
}

/**
 * Read-only access to what is already listening to the song, for the Visualizer BETA, or null when nothing is. The caller
 * only reads: it must not connect, disconnect, resume or close anything, nor change the analyser's settings. Nothing is
 * created here, so asking costs no audio and adds no path to the speakers.
 */
export const getAnalysisTap = (): AnalysisTap | null => {
	reading();
	return source ? tap : null;
};

/** How many hertz each bin of the spectrum is. */
export const binHz = () => (context ? context.sampleRate / (fine?.fftSize ?? 2048) : 21.5);

/** The shape of the sound right now, 0 to 255 around 128 for silence (the last 2048 samples), or null when it can't be heard here. */
export function readWaveform(): Uint8Array | null {
	reading();
	if (!fine || !source || context?.state !== 'running') return null;
	fine.getByteTimeDomainData(waveBins);
	return waveBins;
}
