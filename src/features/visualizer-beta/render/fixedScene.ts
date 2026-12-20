// A fixed, seeded set of particles and the motion they follow. This is a demonstration: nothing here comes from the
// sound, and it is not shown as if it did. The same maths is in the WebGL2 vertex shader and in the Canvas2D drawing.

/** Floats per particle: phase (0..1), speed (0..1), radius (0..1), tone (0..1). */
export const SEED_STRIDE = 4;

/** The brightest any colour channel may be: a fixed ceiling on the final image (no flashes, no full-screen jumps). */
export const MAX_LUMA = 0.72;
export const BACKGROUND = 0.035;

function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The same seed always gives the same particles. */
export function createSeeds(count: number, seed = 0x5eed): Float32Array {
	const rand = mulberry32(seed);
	const out = new Float32Array(count * SEED_STRIDE);
	for (let i = 0; i < out.length; i++) out[i] = rand();
	return out;
}

/** Clip-space position of one particle at `timeSec`, written into `out` (no allocation). Mirrors the vertex shader. */
export function particlePosition(seeds: Float32Array, index: number, timeSec: number, out: Float32Array): void {
	const o = index * SEED_STRIDE;
	const phase = seeds[o] ?? 0;
	const speed = seeds[o + 1] ?? 0;
	const radius = seeds[o + 2] ?? 0;
	const angle = (phase + timeSec * (0.01 + 0.03 * speed)) * Math.PI * 2;
	const r = 0.12 + 0.85 * radius;
	out[0] = Math.cos(angle) * r + 0.02 * Math.sin(timeSec * 0.3 + radius * 20);
	out[1] = Math.sin(angle) * r * 0.62 + 0.02 * Math.cos(timeSec * 0.27 + phase * 20);
}
