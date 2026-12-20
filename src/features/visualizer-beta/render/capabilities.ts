// Asks the browser what it can really do, by making the thing, never by reading the user agent. WebGPU is not used.

import type { RenderBackend } from '../core/types';

export interface ProbeCanvas {
	getContext(id: string, options?: unknown): unknown;
}

export interface ProbeResult {
	readonly backend: RenderBackend | null;
	readonly reason: string;
}

/** The slice of WebGL2 the probe touches (so a test can give a fake). */
interface ProbeGl {
	createFramebuffer(): unknown;
	createTexture(): unknown;
	bindFramebuffer(target: number, fb: unknown): void;
	bindTexture(target: number, tex: unknown): void;
	texImage2D(...args: unknown[]): void;
	framebufferTexture2D(...args: unknown[]): void;
	checkFramebufferStatus(target: number): number;
	deleteFramebuffer(fb: unknown): void;
	deleteTexture(tex: unknown): void;
	getExtension(name: string): { loseContext(): void } | null;
	readonly FRAMEBUFFER: number;
	readonly TEXTURE_2D: number;
	readonly RGBA: number;
	readonly UNSIGNED_BYTE: number;
	readonly COLOR_ATTACHMENT0: number;
	readonly FRAMEBUFFER_COMPLETE: number;
}

/**
 * WebGL2 only if a context can be made and a framebuffer with a texture is complete; else Canvas2D if a 2D context can be
 * made; else null. It works on a throwaway canvas and gives the context back, so the real canvas stays untouched.
 */
export function probeBackend(createCanvas: () => ProbeCanvas | null): ProbeResult {
	let webglReason = 'no WebGL2 context';
	try {
		const gl = createCanvas()?.getContext('webgl2', { failIfMajorPerformanceCaveat: true }) as
			| ProbeGl
			| null
			| undefined;
		if (gl) {
			const fb = gl.createFramebuffer();
			const tex = gl.createTexture();
			gl.bindTexture(gl.TEXTURE_2D, tex);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
			gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
			const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.deleteFramebuffer(fb);
			gl.deleteTexture(tex);
			gl.getExtension('WEBGL_lose_context')?.loseContext();
			if (complete) return { backend: 'webgl2', reason: 'WebGL2 with a complete framebuffer' };
			webglReason = 'WebGL2 framebuffer incomplete';
		}
	} catch {
		webglReason = 'WebGL2 probe threw';
	}
	try {
		if (createCanvas()?.getContext('2d')) return { backend: 'canvas2d', reason: `${webglReason}; Canvas2D works` };
	} catch {
		// falls through
	}
	return { backend: null, reason: `${webglReason}; no 2D context` };
}
