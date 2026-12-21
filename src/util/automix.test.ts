import { afterEach, describe, expect, test } from 'bun:test';
import { type Analysis, crossfade, planMix, prepare, study } from './automix';
import { analyse } from './automixDsp';

const BEAT = 0.5;
/** A steady song at 120 bpm, `duration` seconds long, with its first drop at `drop` seconds (none if left out). */
function song(duration: number, drop?: number): Analysis {
	const beats = Array.from({ length: Math.floor(duration / BEAT) }, (_, i) => i * BEAT);
	return {
		duration,
		firstAudible: 0,
		lastAudible: duration,
		introLen: 0,
		outroLen: 0,
		lufs: -9,
		beats,
		beatStrength: beats.map(() => 1),
		bpm: 120,
		tempoConfidence: 1,
		dropBeat: drop === undefined ? -1 : drop / BEAT,
		dropRise: drop === undefined ? 0 : 6,
		downbeat: 0,
		keyIn: null,
		keyOut: null
	};
}

describe('planning a mix', () => {
	test('two steady songs are beatmatched, ending with the first', () => {
		const mix = planMix(song(200), song(200), 10, 200);
		expect(mix.kind).toBe('beat');
		expect(mix.startAt + mix.overlap).toBeCloseTo(200, 0);
	});

	test('an intro is skipped to its drop, a whole verse is not', () => {
		const skips = (drop: number) => {
			const mix = planMix(song(200), song(200, drop), 10, 200);
			return mix.kind === 'beat' && mix.drop !== null;
		};
		expect(skips(30)).toBe(true);
		expect(skips(90)).toBe(false);
	});

	test('a long ending is mixed from where it thins out, not from its last seconds', () => {
		const ending = { ...song(200), outroLen: 18 };
		const atDrop = planMix(ending, song(200, 20), 10, 200);
		expect(atDrop.kind === 'beat' && Math.abs(atDrop.drop!.at - 182)).toBeLessThanOrEqual(1);
		expect(planMix(ending, song(200), 10, 200).startAt).toBeLessThanOrEqual(182.5);
		// The same without beats to go by, and past the next song's quiet intro.
		const fade = planMix({ ...ending, tempoConfidence: 0 }, song(200, 20), 10, 200);
		expect(fade).toMatchObject({ kind: 'fade', startAt: 182, from: 18 });
	});

	test('a song that breaks in from silence still lands on its drop', () => {
		const next = song(200, 20);
		next.beatStrength = next.beatStrength.map((_, i) => (i < 40 ? 0 : 1));
		const mix = planMix({ ...song(200), outroLen: 18 }, next, 10, 200);
		expect(mix.kind === 'beat' && mix.drop).toBeTruthy();
		expect(mix.kind === 'beat' && mix.inBeat).toBe(40);
	});

	test('a stray note in a quiet ending is not the song going on', () => {
		const rate = 22050;
		const sound = new Float32Array(rate * 60);
		for (let i = 0; i < sound.length; i++) {
			const t = i / rate;
			const level = t < 40 ? 0.5 : t > 50 && t < 50.4 ? 0.3 : 0.05;
			sound[i] = level * Math.sin(2 * Math.PI * 220 * t);
		}
		const read = analyse([sound], rate);
		expect(Math.abs(read.lastAudible - read.outroLen - 40)).toBeLessThan(0.6);
	});

	test('a song that could not be read still gets a fade', () => {
		expect(planMix(undefined, song(200), 10, 200)).toMatchObject({ kind: 'fade', overlap: 10, startAt: 190 });
	});
});

type Player = HTMLMediaElement & { ended: boolean; paused: boolean; readyState: number };
const player = (state: object = {}) => ({ volume: 1, paused: false, ended: false, readyState: 4, ...state }) as Player;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('fading', () => {
	const fade = (from: Player, to: Player, seconds: number) => {
		let done = false;
		const mix = crossfade(from, to, seconds, () => 1, { out: 1, in: 1 }, () => { done = true; }, () => {});
		return { mix, isDone: () => done };
	};

	test('waits for a next song that has stopped arriving, then goes on', async () => {
		const from = player();
		const to = player({ readyState: 1 });
		const { isDone } = fade(from, to, 0.3);
		await wait(600);
		expect(isDone()).toBe(false);
		expect(from.volume).toBe(1);
		to.readyState = 4;
		await wait(600);
		expect(isDone()).toBe(true);
		expect(to.volume).toBe(1);
	});

	test('comes up quickly once the song before is over', async () => {
		const from = player();
		const to = player();
		const { isDone } = fade(from, to, 2);
		from.ended = true;
		await wait(800);
		expect(isDone()).toBe(true);
	});
});

describe('fetching the next song', () => {
	const original = globalThis.fetch;
	afterEach(() => {
		globalThis.fetch = original;
	});

	test('stops at once when it is no longer wanted', async () => {
		let options: RequestInit | undefined;
		globalThis.fetch = ((_: string, init: RequestInit) => {
			options = init;
			return new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
		}) as unknown as typeof fetch;
		const stop = new AbortController();
		const fetching = prepare('aaaaaaaaaaa', stop.signal);
		stop.abort();
		expect(await fetching).toBeNull();
		// Through the cache it would make the player's own request for the song wait.
		expect(options?.cache).toBe('no-store');
	});

	test('a refused song is null, not an error', async () => {
		globalThis.fetch = (async () => new Response('no', { status: 502 })) as unknown as typeof fetch;
		expect(await prepare('bbbbbbbbbbb')).toBeNull();
		expect(await study('ccccccccccc')).toBeNull();
	});
});
