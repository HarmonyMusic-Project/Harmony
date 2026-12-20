import { BACKGROUND, MAX_LUMA, SEED_STRIDE, createSeeds } from './fixedScene';
import type { ResourceTracker } from './resourceTracker';
import type { FrameBackend, SceneFrame } from './types';

const VERTEX = `#version 300 es
layout(location = 0) in vec4 aSeed;
uniform float uTime;
uniform float uPx;
out float vTone;
void main() {
	float a = (aSeed.x + uTime * (0.01 + 0.03 * aSeed.y)) * 6.2831853;
	float r = 0.12 + 0.85 * aSeed.z;
	vec2 p = vec2(cos(a) * r + 0.02 * sin(uTime * 0.3 + aSeed.z * 20.0),
		sin(a) * r * 0.62 + 0.02 * cos(uTime * 0.27 + aSeed.x * 20.0));
	gl_Position = vec4(p, 0.0, 1.0);
	gl_PointSize = (1.5 + 2.5 * aSeed.w) * uPx;
	vTone = aSeed.w;
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in float vTone;
uniform float uMaxLuma;
out vec4 outColor;
void main() {
	float d = length(gl_PointCoord - 0.5) * 2.0;
	float soft = clamp(1.0 - d, 0.0, 1.0);
	vec3 c = vec3(0.55 + 0.15 * floor(vTone * 4.0), 0.8, 1.0) * uMaxLuma * 0.75;
	outColor = vec4(c, soft * 0.9);
}`;

/** Fixed per-particle seeds in one static buffer; the motion is computed in the vertex shader, so a frame uploads nothing. */
export function createWebgl2Backend(
	gl: WebGL2RenderingContext,
	maxParticles: number,
	tracker: ResourceTracker
): FrameBackend {
	const seeds = createSeeds(maxParticles);
	let scope = tracker.child();
	let program: WebGLProgram | null = null;
	let vao: WebGLVertexArrayObject | null = null;
	let uTime: WebGLUniformLocation | null = null;
	let uPx: WebGLUniformLocation | null = null;
	let uMax: WebGLUniformLocation | null = null;
	let count = maxParticles;
	let width = 1;
	let height = 1;
	let ratio = 1;
	let suspended = false;

	const compile = (type: number, source: string): WebGLShader => {
		const shader = gl.createShader(type);
		if (!shader) throw new Error('createShader failed');
		scope.add('shader', () => gl.deleteShader(shader));
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Shader did not compile');
		return shader;
	};

	const build = () => {
		const vs = compile(gl.VERTEX_SHADER, VERTEX);
		const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
		const prog = gl.createProgram();
		if (!prog) throw new Error('createProgram failed');
		scope.add('program', () => gl.deleteProgram(prog));
		gl.attachShader(prog, vs);
		gl.attachShader(prog, fs);
		gl.linkProgram(prog);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Program did not link');
		// Shaders are not needed once linked.
		gl.detachShader(prog, vs);
		gl.detachShader(prog, fs);
		const buffer = gl.createBuffer();
		const array = gl.createVertexArray();
		if (!buffer || !array) throw new Error('Buffer or vertex array failed');
		scope.add('buffer', () => gl.deleteBuffer(buffer));
		scope.add('vao', () => gl.deleteVertexArray(array));
		gl.bindVertexArray(array);
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, SEED_STRIDE, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);
		program = prog;
		vao = array;
		uTime = gl.getUniformLocation(prog, 'uTime');
		uPx = gl.getUniformLocation(prog, 'uPx');
		uMax = gl.getUniformLocation(prog, 'uMaxLuma');
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	};

	build();

	return {
		kind: 'webgl2',
		resize(w, h, pixelRatio) {
			width = Math.max(1, w);
			height = Math.max(1, h);
			ratio = pixelRatio > 0 ? pixelRatio : 1;
		},
		setParticleCount(n) {
			count = Math.max(0, Math.min(maxParticles, Math.floor(n)));
		},
		draw(frame: SceneFrame) {
			if (suspended || !program || !vao) return;
			gl.viewport(0, 0, width, height);
			gl.clearColor(BACKGROUND, BACKGROUND, BACKGROUND * 1.3, 1);
			gl.clear(gl.COLOR_BUFFER_BIT);
			gl.useProgram(program);
			gl.uniform1f(uTime, frame.timeSec);
			gl.uniform1f(uPx, ratio);
			gl.uniform1f(uMax, MAX_LUMA);
			gl.bindVertexArray(vao);
			gl.drawArrays(gl.POINTS, 0, count);
			gl.bindVertexArray(null);
		},
		suspend() {
			suspended = true;
			tracker.discardChild(scope);
			scope = tracker.child();
			program = null;
			vao = null;
		},
		restore() {
			try {
				build();
				suspended = false;
				return true;
			} catch {
				return false;
			}
		},
		dispose() {
			suspended = true;
			tracker.discardChild(scope);
			program = null;
			vao = null;
		}
	};
}
