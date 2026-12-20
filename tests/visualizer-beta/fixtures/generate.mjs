#!/usr/bin/env node
/*
 * Fixtures WAV propios + ground truth JSON para el Visualizador BETA (T17, punto 1).
 * Audio sintetizado aqui mismo: sin audio protegido, sin dependencias, determinista (semillas fijas).
 *
 * Uso (desde la raiz del repo):
 *   node tests/visualizer-beta/fixtures/generate.mjs            genera todo en tests/visualizer-beta/fixtures/out
 *   node tests/visualizer-beta/fixtures/generate.mjs --check    relee cada WAV y valida cabecera y frames contra su JSON
 *
 * Formato: PCM 16 bit little-endian. Cada fixture se genera en mono/estereo a 44100 y 48000 Hz
 * (la pista larga solo a 44100). Todos los tiempos del ground truth son enteros en microsegundos
 * calculados a partir del indice de muestra, para que coincidan exactamente con el WAV.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, 'out');
const SCHEMA_VERSION = 1;
const TAU = Math.PI * 2;
const GENERATOR = 'tests/visualizer-beta/fixtures/generate.mjs';

const ALL_FORMATS = [
	{ sr: 44100, ch: 1 },
	{ sr: 44100, ch: 2 },
	{ sr: 48000, ch: 1 },
	{ sr: 48000, ch: 2 },
];
const LONG_FORMATS = [
	{ sr: 44100, ch: 1 },
	{ sr: 44100, ch: 2 },
];

// ---------- utilidades ----------

// mulberry32: PRNG determinista de 32 bits. Devuelve valores en [0, 1).
function mulberry32(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const frameOf = (sec, sr) => Math.round(sec * sr);
const usOf = (frame, sr) => Math.round((frame * 1e6) / sr);
const tUs = (sec, sr) => usOf(frameOf(sec, sr), sr);
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
const r3 = (x) => Math.round(x * 1000) / 1000;

function assertFinite(arr, label) {
	for (let i = 0; i < arr.length; i++) {
		if (!Number.isFinite(arr[i])) throw new Error(`${label}: muestra no finita en ${i}`);
	}
}

// Suma una voz con muestra generada por sampleAt(t), t en segundos desde startSec.
function addVoice(out, sr, startSec, lenSec, sampleAt) {
	const s0 = frameOf(startSec, sr);
	const n = frameOf(lenSec, sr);
	for (let i = 0; i < n; i++) {
		const k = s0 + i;
		if (k >= 0 && k < out.length) out[k] += sampleAt(i / sr);
	}
}

// Oscilador con fase acumulada (frecuencia y amplitud dependientes de t). Sin saltos de fase.
function sineVoice(out, sr, startSec, lenSec, freqAt, ampAt) {
	const s0 = frameOf(startSec, sr);
	const n = frameOf(lenSec, sr);
	let ph = 0;
	for (let i = 0; i < n; i++) {
		const t = i / sr;
		ph += (TAU * freqAt(t)) / sr;
		const k = s0 + i;
		if (k >= 0 && k < out.length) out[k] += Math.sin(ph) * ampAt(t);
	}
}

function addKick(out, sr, t0, amp) {
	sineVoice(
		out,
		sr,
		t0,
		0.3,
		(t) => 45 + 105 * Math.exp(-t / 0.04),
		(t) => 0.9 * amp * Math.exp(-t / 0.09),
	);
}

function addBass(out, sr, t0, len, midi, amp) {
	sineVoice(
		out,
		sr,
		t0,
		len,
		() => midiHz(midi),
		(t) => amp * Math.min(1, t / 0.005) * Math.max(0, 1 - t / len),
	);
}

function addClick(out, sr, t0, freq, amp) {
	sineVoice(
		out,
		sr,
		t0,
		0.02,
		() => freq,
		(t) => amp * Math.exp(-t / 0.003),
	);
}

function addSnare(out, sr, t0, rand, amp) {
	addVoice(out, sr, t0, 0.25, (t) => {
		const noise = (rand() * 2 - 1) * Math.exp(-t / 0.05);
		const body = Math.sin(TAU * 180 * t) * Math.exp(-t / 0.08);
		return amp * (0.7 * noise + 0.4 * body);
	});
}

function addHat(out, sr, t0, rand, amp) {
	let prev = 0; // primera diferencia: energia de alta frecuencia
	addVoice(out, sr, t0, 0.06, (t) => {
		const x = rand() * 2 - 1;
		const y = x - prev;
		prev = x;
		return amp * 0.5 * y * Math.exp(-t / 0.02);
	});
}

function addPad(out, sr, startSec, durSec, midis, amp) {
	for (const m of midis) {
		sineVoice(
			out,
			sr,
			startSec,
			durSec,
			() => midiHz(m),
			(t) => amp * Math.min(1, t / 0.4) * Math.min(1, (durSec - t) / 0.4),
		);
	}
}

function addNote(out, sr, startSec, lenSec, midi, amp) {
	sineVoice(
		out,
		sr,
		startSec,
		lenSec,
		() => midiHz(midi),
		(t) => amp * Math.min(1, t / 0.01) * Math.max(0, 1 - t / lenSec),
	);
	sineVoice(
		out,
		sr,
		startSec,
		lenSec,
		() => 2 * midiHz(midi),
		(t) => 0.3 * amp * Math.min(1, t / 0.01) * Math.max(0, 1 - t / lenSec),
	);
}

const BASS_PATTERN = [33, 33, 36, 33, 40, 36, 33, 31]; // midi por octavo (cada 4 negras)
const CHORD_PAD = [48, 55, 60, 64];

// Renderiza secciones con rejilla propia por seccion. Devuelve L (mono) y ground truth.
function renderSections(sections, sr, rand) {
	const last = sections[sections.length - 1];
	const out = new Float32Array(frameOf(last.startSec + last.durSec, sr));
	const gt = { sections: [], tempo: [], beatsUs: [], kicksUs: [], snaresUs: [], hatsUs: [], bassNotes: [] };

	for (const sec of sections) {
		const { name, startSec: s, durSec: d, bpm = null, layers = {}, chord = CHORD_PAD } = sec;
		const kickSubdiv = sec.kickSubdiv ?? 1;
		const fadeOut = sec.fadeOut ?? false;
		const gain = (t) => (fadeOut ? Math.max(0, 1 - (t - s) / d) : 1);

		gt.sections.push({ name, startUs: tUs(s, sr), endUs: tUs(s + d, sr) });
		if (layers.pad) addPad(out, sr, s, d, chord, 0.07);
		if (layers.noiseRise) addVoice(out, sr, s, d, (t) => 0.2 * (t / d) * (rand() * 2 - 1));
		if (!bpm) continue;

		const beat = 60 / bpm;
		gt.tempo.push({ startUs: tUs(s, sr), bpm });

		if (layers.kick || layers.snare || layers.hat || layers.bass) {
			for (let k = 0; k * beat < d - 1e-9; k++) gt.beatsUs.push(tUs(s + k * beat, sr));
		}
		if (layers.kick) {
			const subdivAt = (rel) => {
				if (kickSubdiv !== 'ramp') return kickSubdiv;
				return rel < 0.5 ? 1 : rel < 0.75 ? 2 : 4;
			};
			for (let t = s; t < s + d - 1e-9; t += beat / subdivAt((t - s) / d)) {
				addKick(out, sr, t, gain(t));
				gt.kicksUs.push(tUs(t, sr));
			}
		}
		if (layers.hat) {
			for (let k = 0; (k * beat) / 2 < d - 1e-9; k++) {
				const t = s + (k * beat) / 2;
				addHat(out, sr, t, rand, 0.12 * gain(t));
				gt.hatsUs.push(tUs(t, sr));
			}
		}
		if (layers.snare) {
			for (let k = 1; k * beat < d - 1e-9; k += 2) {
				const t = s + k * beat;
				addSnare(out, sr, t, rand, 0.35 * gain(t));
				gt.snaresUs.push(tUs(t, sr));
			}
		}
		if (layers.bass) {
			for (let k = 0; (k * beat) / 2 < d - 1e-9; k++) {
				const t = s + (k * beat) / 2;
				const midi = BASS_PATTERN[k % BASS_PATTERN.length];
				const len = (beat / 2) * 0.9;
				addBass(out, sr, t, len, midi, 0.3 * gain(t));
				gt.bassNotes.push({ startUs: tUs(t, sr), endUs: tUs(t + len, sr), midi });
			}
		}
	}
	return { L: out, R: null, gt };
}

// ---------- fixtures ----------

const STRUCTURE_SECTIONS = [
	{ name: 'intro', startSec: 0, durSec: 8, bpm: null, layers: { pad: true }, chord: [48, 55, 60, 64] },
	{ name: 'build', startSec: 8, durSec: 8, bpm: 120, layers: { kick: true, noiseRise: true }, kickSubdiv: 'ramp' },
	{
		name: 'drop',
		startSec: 16,
		durSec: 8,
		bpm: 120,
		layers: { kick: true, bass: true, hat: true, snare: true },
	},
	{ name: 'silence', startSec: 24, durSec: 2, bpm: null, layers: {} },
	{ name: 'outro', startSec: 26, durSec: 6, bpm: 120, layers: { kick: true, bass: true }, fadeOut: true },
];

function longTrackSections() {
	const names = ['intro', 'build', 'drop', 'outro', 'silence'];
	const layersByName = {
		intro: { pad: true },
		build: { kick: true, noiseRise: true },
		drop: { pad: true, kick: true, bass: true, hat: true, snare: true },
		outro: { kick: true, bass: true },
		silence: {},
	};
	const bpms = [120, 124, 128, 132];
	const sections = [];
	for (let i = 0; i < 20; i++) {
		const name = names[i % names.length];
		const bpm = name === 'intro' || name === 'silence' ? null : bpms[Math.floor(i / names.length)];
		sections.push({
			name,
			startSec: i * 30,
			durSec: 30,
			bpm,
			layers: layersByName[name],
			kickSubdiv: name === 'build' ? 'ramp' : 1,
			fadeOut: name === 'outro',
		});
	}
	return sections;
}

function clickTrain(bpm) {
	return {
		name: `click_${bpm}bpm`,
		description: `Clicks de 1 kHz en cada pulso a ${bpm} BPM, primer click en t=0.5 s, 12 s.`,
		render(sr) {
			const dur = 12;
			const out = new Float32Array(frameOf(dur, sr));
			const beat = 60 / bpm;
			const beatsUs = [];
			for (let k = 0; 0.5 + k * beat < dur - 0.05; k++) {
				const t = 0.5 + k * beat;
				addClick(out, sr, t, 1000, 0.8);
				beatsUs.push(tUs(t, sr));
			}
			return { L: out, R: null, gt: { bpm, beatsUs, onsetsUs: beatsUs } };
		},
	};
}

const FIXTURES = [
	{
		name: 'silence_2s',
		description: 'Silencio digital puro. Debe dar cero onsets y cero energia.',
		render(sr) {
			return { L: new Float32Array(frameOf(2, sr)), R: null, gt: { silent: true, onsetsUs: [] } };
		},
	},
	{
		name: 'impulse_2s',
		description: 'Un unico impulso de 1 muestra en t=1.000 s, amplitud 0.9.',
		render(sr) {
			const out = new Float32Array(frameOf(2, sr));
			const f = frameOf(1, sr);
			out[f] = 0.9;
			return { L: out, R: null, gt: { impulses: [{ tUs: usOf(f, sr), amplitude: 0.9 }], onsetsUs: [usOf(f, sr)] } };
		},
	},
	clickTrain(60),
	clickTrain(90),
	clickTrain(128),
	clickTrain(180),
	{
		name: 'tempo_variable_40s',
		description: 'Kick por pulso con BPM 100 -> 140 lineal en los primeros 30 s y 140 despues. Sin swing.',
		render(sr) {
			const dur = 40;
			const out = new Float32Array(frameOf(dur, sr));
			const bpmAt = (t) => (t < 30 ? 100 + (40 * t) / 30 : 140);
			const beatsUs = [];
			for (let t = 0.5; t < dur - 0.1; t += 60 / bpmAt(t)) {
				addKick(out, sr, t, 1);
				beatsUs.push(tUs(t, sr));
			}
			const bpmCurve = [];
			for (let s = 0; s < dur; s++) bpmCurve.push({ tUs: tUs(s, sr), bpm: r3(bpmAt(s)) });
			return {
				L: out,
				R: null,
				gt: { bpmMin: 100, bpmMax: 140, bpmCurve, beatsUs, onsetsUs: beatsUs },
			};
		},
	},
	{
		name: 'swing_120bpm_16s',
		description: 'Corcheas a 120 BPM con swing 2/3: off-beat en 2/3 del pulso (0.333 s), en lugar de 0.25 s.',
		render(sr) {
			const bpm = 120;
			const beat = 60 / bpm;
			const swing = 2 / 3;
			const dur = 16.5;
			const out = new Float32Array(frameOf(dur, sr));
			const beatsUs = [];
			const offbeatsUs = [];
			for (let b = 0; 0.5 + b * beat + swing * beat < dur; b++) {
				const on = 0.5 + b * beat;
				const off = on + swing * beat;
				addClick(out, sr, on, 1500, 0.8);
				addClick(out, sr, off, 1500, 0.5);
				beatsUs.push(tUs(on, sr));
				offbeatsUs.push(tUs(off, sr));
			}
			const onsetsUs = [...beatsUs, ...offbeatsUs].sort((a, b) => a - b);
			return {
				L: out,
				R: null,
				gt: { bpm, swingRatio: r3(swing), straightOffbeatSec: 0.25, beatsUs, offbeatsUs, onsetsUs },
			};
		},
	},
	{
		name: 'kick_bass_120bpm_16s',
		description: 'Kick en cada pulso y bajo en corcheas (patron de 8 notas). Un pico grave no es un kick.',
		render(sr, rand) {
			return renderSections([{ name: 'kick_bass', startSec: 0, durSec: 16, bpm: 120, layers: { kick: true, bass: true } }], sr, rand);
		},
	},
	{
		name: 'snare_hat_noise_8s',
		description: 'Snare (ruido + cuerpo 180 Hz) en pulsos 2 y 4, hi-hat (ruido paso alto) en corcheas, 120 BPM.',
		render(sr, rand) {
			return renderSections(
				[{ name: 'snare_hat', startSec: 0, durSec: 8, bpm: 120, layers: { snare: true, hat: true } }],
				sr,
				rand,
			);
		},
	},
	{
		name: 'chord_c_major_4s',
		description: 'Acorde de Do mayor (C4 E4 G4) sostenido 4 s, sin transitorio de ataque.',
		render(sr) {
			const dur = 4;
			const out = new Float32Array(frameOf(dur, sr));
			const midis = [60, 64, 67];
			for (const m of midis) {
				sineVoice(
					out,
					sr,
					0,
					dur,
					() => midiHz(m),
					(t) => 0.25 * Math.min(1, t / 0.02) * Math.min(1, (dur - t) / 0.1),
				);
			}
			return {
				L: out,
				R: null,
				gt: {
					chordMidi: midis,
					chordHz: midis.map((m) => r3(midiHz(m))),
					sustain: { startUs: 0, endUs: tUs(dur, sr) },
				},
			};
		},
	},
	{
		name: 'f0_sweep_bend_8s',
		description: 'Barrido log 100 -> 1000 Hz (0-4 s), F0 fija 440 Hz (4-6 s), bend lineal de 2 semitonos (6-8 s).',
		render(sr) {
			const dur = 8;
			const out = new Float32Array(frameOf(dur, sr));
			const freqAt = (t) => {
				if (t < 4) return 100 * 10 ** (t / 4);
				if (t < 6) return 440;
				return 440 * 2 ** ((t - 6) / 12);
			};
			sineVoice(out, sr, 0, dur, freqAt, (t) => 0.5 * Math.min(1, t / 0.01) * Math.min(1, (dur - t) / 0.01));
			const pitchCurve = [];
			for (let i = 0; i < dur * 10; i++) {
				const t = i / 10;
				pitchCurve.push({ tUs: tUs(t, sr), f0Hz: r3(freqAt(t)) });
			}
			return {
				L: out,
				R: null,
				gt: {
					segments: [
						{ startUs: 0, endUs: tUs(4, sr), kind: 'log_sweep', fromHz: 100, toHz: 1000 },
						{ startUs: tUs(4, sr), endUs: tUs(6, sr), kind: 'hold', hz: 440 },
						{ startUs: tUs(6, sr), endUs: tUs(8, sr), kind: 'bend_up', fromHz: 440, toHz: r3(440 * 2 ** (2 / 12)), semitones: 2 },
					],
					pitchCurve,
				},
			};
		},
	},
	{
		name: 'pan_lr_4s',
		description: 'Tono 1 kHz: 0-1 s solo izquierda, 1-2 s solo derecha, 2-3 s centro (equal power), 3-4 s izquierda.',
		render(sr) {
			const dur = 4;
			const L = new Float32Array(frameOf(dur, sr));
			const R = new Float32Array(frameOf(dur, sr));
			const segs = [
				{ from: 0, to: 1, gl: 1, gr: 0, pan: -1 },
				{ from: 1, to: 2, gl: 0, gr: 1, pan: 1 },
				{ from: 2, to: 3, gl: Math.SQRT1_2, gr: Math.SQRT1_2, pan: 0 },
				{ from: 3, to: 4, gl: 1, gr: 0, pan: -1 },
			];
			let ph = 0;
			for (let i = 0; i < L.length; i++) {
				const t = i / sr;
				const seg = segs.find((s) => t >= s.from && t < s.to);
				ph += (TAU * 1000) / sr;
				if (!seg) continue;
				const v = 0.5 * Math.sin(ph);
				L[i] = v * seg.gl;
				R[i] = v * seg.gr;
			}
			return {
				L,
				R,
				gt: {
					stereoNative: true,
					pan: segs.map((s) => ({ startUs: tUs(s.from, sr), endUs: tUs(s.to, sr), pan: s.pan })),
					note: 'pan: -1 izquierda, 0 centro, 1 derecha. En mono se mezcla (L+R)/2.',
				},
			};
		},
	},
	{
		name: 'motif_aba_transposed_6s',
		description: 'Motivo A (C4 D4 E4 G4), B = A transpuesto +5 semitonos, A de nuevo. Negras de 0.5 s.',
		render(sr) {
			const A = [60, 62, 64, 67];
			const B = A.map((m) => m + 5);
			const seq = [...A, ...B, ...A];
			const dur = 6.5;
			const out = new Float32Array(frameOf(dur, sr));
			const notes = [];
			seq.forEach((midi, i) => {
				const t = 0.5 + i * 0.5;
				const len = 0.45;
				addNote(out, sr, t, len, midi, 0.25);
				notes.push({ startUs: tUs(t, sr), endUs: tUs(t + len, sr), midi, motif: i < 4 ? 'A' : i < 8 ? 'B' : 'A' });
			});
			return { L: out, R: null, gt: { form: 'ABA', transpositionSemitonesB: 5, notes } };
		},
	},
	{
		name: 'structure_32s',
		description: 'Intro (pad) 0-8 s, build 8-16 s (kick con subdivision creciente y ruido), drop 16-24 s (kick, bajo, hat, snare), silencio 24-26 s, outro 26-32 s (kick y bajo con fade).',
		render(sr, rand) {
			return renderSections(STRUCTURE_SECTIONS, sr, rand);
		},
	},
	{
		name: 'long_track_10min',
		description: 'Pista de 10 min: 20 secciones de 30 s (intro, build, drop, outro, silencio) con BPM 120-132 por vuelta.',
		formats: LONG_FORMATS,
		seed: 7,
		render(sr, rand) {
			return renderSections(longTrackSections(), sr, rand);
		},
	},
];

// ---------- escritura y lectura de WAV ----------

function packChannels(L, R, ch) {
	if (ch === 1) return [R ? L.map((v, i) => (v + R[i]) / 2) : L];
	return [L, R ?? L];
}

function writeWav(path, chans, sr) {
	const ch = chans.length;
	const frames = chans[0].length;
	const dataBytes = frames * ch * 2;
	const buf = Buffer.alloc(44 + dataBytes);
	buf.write('RIFF', 0, 'ascii');
	buf.writeUInt32LE(36 + dataBytes, 4);
	buf.write('WAVE', 8, 'ascii');
	buf.write('fmt ', 12, 'ascii');
	buf.writeUInt32LE(16, 16);
	buf.writeUInt16LE(1, 20); // PCM
	buf.writeUInt16LE(ch, 22);
	buf.writeUInt32LE(sr, 24);
	buf.writeUInt32LE(sr * ch * 2, 28);
	buf.writeUInt16LE(ch * 2, 32);
	buf.writeUInt16LE(16, 34);
	buf.write('data', 36, 'ascii');
	buf.writeUInt32LE(dataBytes, 40);
	let o = 44;
	for (let i = 0; i < frames; i++) {
		for (let c = 0; c < ch; c++) {
			const x = Math.max(-1, Math.min(1, chans[c][i]));
			buf.writeInt16LE(Math.round(x * 32767), o);
			o += 2;
		}
	}
	writeFileSync(path, buf);
}

function readWavHeader(buf) {
	if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
		throw new Error('no es RIFF/WAVE');
	}
	let off = 12;
	let fmt = null;
	let dataLen = null;
	while (off + 8 <= buf.length) {
		const id = buf.toString('ascii', off, off + 4);
		const size = buf.readUInt32LE(off + 4);
		if (id === 'fmt ') {
			fmt = {
				format: buf.readUInt16LE(off + 8),
				channels: buf.readUInt16LE(off + 10),
				sampleRate: buf.readUInt32LE(off + 12),
				bitsPerSample: buf.readUInt16LE(off + 22),
			};
		} else if (id === 'data') {
			dataLen = size;
		}
		off += 8 + size + (size & 1);
	}
	if (!fmt || dataLen === null) throw new Error('faltan chunk fmt o data');
	if (dataLen > buf.length - 44) throw new Error('chunk data mayor que el fichero');
	return { ...fmt, frames: dataLen / (fmt.channels * (fmt.bitsPerSample / 8)) };
}

// ---------- generacion y comprobacion ----------

function buildFixture(def, fmt) {
	const rand = mulberry32(def.seed ?? 1);
	const { L, R = null, gt } = def.render(fmt.sr, rand);
	const chans = packChannels(L, R, fmt.ch);
	for (const c of chans) assertFinite(c, def.name);
	const frames = L.length;
	const base = `${def.name}_${fmt.sr / 1000}k_${fmt.ch === 1 ? 'mono' : 'stereo'}`;
	writeWav(join(OUT_DIR, `${base}.wav`), chans, fmt.sr);
	const json = {
		schemaVersion: SCHEMA_VERSION,
		fixture: def.name,
		file: `${base}.wav`,
		description: def.description,
		generator: GENERATOR,
		sampleRate: fmt.sr,
		channels: fmt.ch,
		bitsPerSample: 16,
		frames,
		durationUs: usOf(frames, fmt.sr),
		stereoMode: fmt.ch === 2 ? (R ? 'native' : 'duplicated-mono') : R ? 'mixdown-of-native' : 'mono',
		...gt,
	};
	writeFileSync(join(OUT_DIR, `${base}.json`), `${JSON.stringify(json, null, 2)}\n`);
	return json;
}

function generate() {
	mkdirSync(OUT_DIR, { recursive: true });
	const rows = [];
	for (const def of FIXTURES) {
		for (const fmt of def.formats ?? ALL_FORMATS) {
			const j = buildFixture(def, fmt);
			rows.push(`${j.file}\t${j.sampleRate} Hz\t${j.channels} ch\t${j.frames} frames\t${(j.durationUs / 1e6).toFixed(3)} s`);
		}
	}
	console.log(rows.join('\n'));
	console.log(`\n${rows.length} WAV generados en ${OUT_DIR}`);
}

function check() {
	const jsonFiles = readdirSync(OUT_DIR).filter((f) => f.endsWith('.json'));
	let bad = 0;
	for (const jf of jsonFiles) {
		const j = JSON.parse(readFileSync(join(OUT_DIR, jf), 'utf8'));
		const h = readWavHeader(readFileSync(join(OUT_DIR, j.file)));
		const durSec = h.frames / h.sampleRate;
		const ok =
			h.format === 1 &&
			h.sampleRate === j.sampleRate &&
			h.channels === j.channels &&
			h.bitsPerSample === 16 &&
			h.frames === j.frames &&
			usOf(h.frames, h.sampleRate) === j.durationUs;
		if (!ok) bad++;
		console.log(
			`${ok ? 'OK  ' : 'FAIL'} ${j.file}\t${h.sampleRate} Hz\t${h.channels} ch\t${h.bitsPerSample} bit\t${h.frames} frames\t${durSec.toFixed(3)} s`,
		);
	}
	console.log(`\n${jsonFiles.length - bad}/${jsonFiles.length} fixtures verificados`);
	if (bad > 0) process.exitCode = 1;
}

if (process.argv.includes('--check')) check();
else generate();
