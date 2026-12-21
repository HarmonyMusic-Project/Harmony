// Where the sound of a mix comes out. Plainly it is the two elements' own volumes. When it can be, it is instead a small
// Web Audio graph that lets a mix swap the bass: one song's low end is taken out before the other's is let in, so the two
// don't pile up on the kick and the bass line (the mud of two songs played over each other).
//
// The graph is built from copies of the songs (captureStream), not by taking the elements over: the elements go on playing
// as they always did, only muted while the graph speaks for them. That makes it safe to give up at any moment, and it does,
// by turning the elements' volume back up, if the audio context stops running (a phone's screen going off can do that) or
// the graph is heard to go silent while sound is due. A page that has taken over its elements has no way back from that.

import { canReadAudio } from './audioLevels';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

let context: AudioContext | null = null;
/** A graph that has once gone silent is not trusted again until the page is reloaded. */
let distrusted = false;

/** How long the sound takes to move from the elements to the graph, and back. */
const HANDOVER = 0.15;
/** The bass is cut at and below this frequency. */
const BASS_HZ = 220;

type Side = {
	element: HTMLMediaElement;
	stream: MediaStream | null;
	source: MediaStreamAudioSourceNode | null;
	filter: BiquadFilterNode | null;
	gain: GainNode | null;
};

export class MixOutput {
	private readonly sides: [Side, Side];
	private readonly wanted: boolean;
	private readonly began = performance.now();
	private master: GainNode | null = null;
	private meter: AnalyserNode | null = null;
	private bins: Float32Array | null = null;
	/** 0 when the elements make the sound, 1 when the graph does. */
	private blend = 0;
	private target = 0;
	private moved = performance.now();
	private silent = 0;
	private level = { out: 0, in: 0 };
	private attached = false;
	private gaveUp = false;
	private releasing: ReturnType<typeof setInterval> | null = null;

	/** `eq` is whether the bass swap is wanted at all (a quick fade after a skip has no use for it). */
	constructor(outgoing: HTMLMediaElement, incoming: HTMLMediaElement, eq: boolean) {
		const side = (element: HTMLMediaElement): Side => ({
			element,
			stream: null,
			source: null,
			filter: null,
			gain: null
		});
		this.sides = [side(outgoing), side(incoming)];
		this.wanted = eq;
	}

	/** Whether the bass swap is in use right now. */
	get swapping() {
		return this.attached && !this.gaveUp;
	}

	/**
	 * Sets what is heard: each song's volume (0 to 1, with the listener's volume and everything else already in it) and
	 * how far its bass is taken down, in dB (0 or less). Called on every step of the mix.
	 */
	set(out: number, incoming: number, bassOut: number, bassIn: number) {
		this.level = { out, in: incoming };
		const now = performance.now();
		const dt = (now - this.moved) / 1000;
		this.moved = now;

		if (!this.attached && !this.gaveUp && this.wanted) this.tryAttach();
		if (this.attached) {
			this.blend = clamp(this.blend + clamp(this.target - this.blend, -dt / HANDOVER, dt / HANDOVER), 0, 1);
			if (this.watch(dt)) return;
		}
		this.apply(bassOut, bassIn);
	}

	private apply(bassOut: number, bassIn: number) {
		const [from, to] = this.sides;
		const volumes = [this.level.out, this.level.in] as const;
		const bass = [bassOut, bassIn] as const;
		[from, to].forEach((side, i) => {
			// The elements and the graph share the sound by an equal-gain handover: the same signal, a little apart in
			// time, so their volumes add up to the one volume rather than to a louder one.
			side.element.volume = clamp(volumes[i]! * (1 - this.blend), 0, 1);
			if (this.attached && side.gain && side.filter && context) {
				const at = context.currentTime;
				side.gain.gain.setTargetAtTime(volumes[i]! * this.blend, at, 0.01);
				side.filter.gain.setTargetAtTime(bass[i]!, at, 0.04);
			}
		});
	}

	private tryAttach() {
		if (distrusted || !canReadAudio() || typeof AudioContext === 'undefined') return this.giveUp();
		// Late is as good as never: the swap happens in the middle of a mix.
		if (performance.now() - this.began > 2500) return this.giveUp();

		context ??= new AudioContext();
		if (context.state !== 'running') {
			void context.resume().catch(() => {});
			return;
		}

		for (const side of this.sides) {
			const capture = (side.element as HTMLMediaElement & { captureStream?: () => MediaStream }).captureStream;
			if (!capture) return this.giveUp();
			try {
				side.stream ??= capture.call(side.element);
			} catch {
				return this.giveUp();
			}
			// A song that has not started yet has no sound to copy: try again on the next step.
			if (side.stream.getAudioTracks().length === 0 || side.element.paused) return;
		}

		try {
			const master = context.createGain();
			const meter = context.createAnalyser();
			meter.fftSize = 1024;
			master.connect(meter);
			master.connect(context.destination);
			for (const side of this.sides) {
				side.source = context.createMediaStreamSource(side.stream!);
				side.filter = context.createBiquadFilter();
				side.filter.type = 'lowshelf';
				side.filter.frequency.value = BASS_HZ;
				side.filter.gain.value = 0;
				side.gain = context.createGain();
				side.gain.gain.value = 0;
				side.source.connect(side.filter);
				side.filter.connect(side.gain);
				side.gain.connect(master);
			}
			this.master = master;
			this.meter = meter;
			this.bins = new Float32Array(meter.fftSize);
			this.attached = true;
			this.target = 1;
			context.addEventListener('statechange', this.onState);
		} catch {
			this.giveUp();
		}
	}

	private readonly onState = () => {
		if (context && context.state !== 'running') this.fail(false);
	};

	/** Checks that the graph is doing its job. True if it was not, and the elements have taken the sound back. */
	private watch(dt: number) {
		if (!context || context.state !== 'running') {
			this.fail(false);
			return true;
		}
		if (this.meter && this.bins && this.blend > 0.9) {
			this.meter.getFloatTimeDomainData(this.bins);
			let sum = 0;
			for (const sample of this.bins) sum += sample * sample;
			const heard = Math.sqrt(sum / this.bins.length);
			const due = this.level.out + this.level.in;
			const playing = this.sides.some((side) => !side.element.paused);
			this.silent = heard < 0.0003 && due > 0.15 && playing ? this.silent + dt : 0;
			if (this.silent > 0.6) {
				this.fail(true);
				return true;
			}
		}
		return false;
	}

	/** The elements take the sound back, at once. `broken` if the graph was making none. */
	private fail(broken: boolean) {
		if (broken) distrusted = true;
		this.gaveUp = true;
		this.blend = 0;
		this.target = 0;
		this.detach();
		this.sides[0].element.volume = clamp(this.level.out, 0, 1);
		this.sides[1].element.volume = clamp(this.level.in, 0, 1);
	}

	private giveUp() {
		this.gaveUp = true;
	}

	private detach() {
		context?.removeEventListener('statechange', this.onState);
		for (const side of this.sides) {
			try {
				side.source?.disconnect();
				side.filter?.disconnect();
				side.gain?.disconnect();
			} catch {
				// Already apart.
			}
			side.source = null;
			side.filter = null;
			side.gain = null;
		}
		try {
			this.master?.disconnect();
		} catch {
			// Already apart.
		}
		this.master = null;
		this.meter = null;
		this.attached = false;
	}

	/**
	 * The mix is over: the next song's sound goes back to its element, over a short handover, and the graph is taken down.
	 * `volume` is read as it goes, for it is what the listener has chosen. Resolves when it is done.
	 */
	release(volume: () => number): Promise<void> {
		return new Promise((resolve) => {
			this.sides[0].element.volume = 0;
			if (!this.attached) {
				this.sides[1].element.volume = clamp(volume(), 0, 1);
				resolve();
				return;
			}
			this.target = 0;
			let last = performance.now();
			this.releasing = setInterval(() => {
				const now = performance.now();
				const dt = (now - last) / 1000;
				last = now;
				this.blend = clamp(this.blend - dt / HANDOVER, 0, 1);
				const v = volume();
				this.level = { out: 0, in: v };
				this.apply(0, 0);
				if (this.blend <= 0) {
					clearInterval(this.releasing!);
					this.releasing = null;
					this.detach();
					this.sides[1].element.volume = clamp(volume(), 0, 1);
					resolve();
				}
			}, 20);
		});
	}

	/** Stops at once: the graph goes, and the next song is left to its element at the volume given. */
	dispose(volume: number) {
		if (this.releasing) clearInterval(this.releasing);
		this.releasing = null;
		this.blend = 0;
		this.detach();
		this.sides[0].element.volume = 0;
		this.sides[1].element.volume = clamp(volume, 0, 1);
	}
}

/** How far a song's bass is taken down, in dB, at a point (0 to 1) of an overlap: swapped a third of the way in, as the next song comes up to full. */
export function bassFor(side: 'out' | 'in', progress: number) {
	const swap = clamp((progress - 0.28) / 0.2, 0, 1);
	// Smoothstep: the swap is quick in the middle and has no corners.
	const eased = swap * swap * (3 - 2 * swap);
	const CUT = -26;
	return side === 'out' ? CUT * eased : CUT * (1 - eased);
}
