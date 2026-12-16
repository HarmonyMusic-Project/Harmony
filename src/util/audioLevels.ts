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
let source: MediaStreamAudioSourceNode | null = null;
let bins: Uint8Array;
// Each range's recent quietest and loudest, so every bar uses its whole height whatever the song's mix.
const floors = BANDS.map(() => 1);
const peaks = BANDS.map(() => 0);

/**
 * Asking to read audio that may not be read stops it playing. That is the case in desktop app versions that don't
 * say otherwise, so there the wave keeps its plain animation.
 */
export const canReadAudio = () => {
	if (typeof window === 'undefined') return false;
	const desktop = (window as { api?: { readableAudio?: boolean } }).api;
	return !desktop || !!desktop.readableAudio;
};

/** Starts listening to the element's current song. Call each time a song starts playing. */
export function listenTo(element: unknown) {
	const media = element as (HTMLMediaElement & { captureStream?: () => MediaStream }) | null;
	// Firefox and Safari differ here and would need the audio rerouted, so they keep the plain animation.
	if (!media?.captureStream || !canReadAudio()) return;

	try {
		const stream = media.captureStream();
		if (stream.getAudioTracks().length === 0) return;

		context ??= new AudioContext();
		void context.resume();
		if (!analyser) {
			analyser = context.createAnalyser();
			analyser.fftSize = 256;
			analyser.smoothingTimeConstant = 0.75;
			bins = new Uint8Array(analyser.frequencyBinCount);
		}
		source?.disconnect();
		source = context.createMediaStreamSource(stream);
		source.connect(analyser);
	} catch {
		// Audio the page isn't allowed to read: the plain animation stays.
		source?.disconnect();
		source = null;
	}
}

/** A level from 0 to 1 for each range, or null when the song can't be heard here. */
export function readLevels(): number[] | null {
	if (!analyser || !source || context?.state !== 'running') return null;

	analyser.getByteFrequencyData(bins);
	let heard = 0;
	const levels = BANDS.map(([from, to], i) => {
		let sum = 0;
		for (let bin = from; bin < to; bin++) sum += bins[bin] ?? 0;
		const level = sum / (to - from) / 255;
		heard += level;
		floors[i] = Math.min(level, floors[i]! + 0.0004);
		peaks[i] = Math.max(level, peaks[i]! - 0.001);
		// Partly the plain loudness, so a steady passage doesn't flatten the bars.
		return 0.6 * ((level - floors[i]!) / Math.max(peaks[i]! - floors[i]!, 0.15)) + 0.4 * level;
	});

	return heard > 0 ? levels : null;
}
