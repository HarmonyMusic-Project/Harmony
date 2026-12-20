'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { getImageProxyURL } from '../../util/api';

const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';

/**
 * The playing song's cover, drawn several times. Each copy is a square of the artwork that drifts and turns, and is
 * "twisted": inside a radius around an offset the pixels are rotated by an angle that grows with the distance from
 * the offset, scaled by (distance / radius)². Outside the radius nothing moves, which leaves the hard seams. The
 * copies are stacked over a dark, blurred whole cover. It is drawn small and stretched over the window, which is all
 * the softness it needs.
 */
const FRAG = `
precision highp float;
uniform sampler2D from;
uniform sampler2D to;
uniform vec2 res;
uniform float t, fade;

const float SWIRL = 4.2;
const float ZOOM = 1.9;
const float BLUR = 1.8;
const float DARK = 1.0;
const float LIGHT = 0.42;

mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

vec3 art(sampler2D tex, vec2 q, float scale, float bias){
	vec2 uv = q / scale + 0.5;
	uv = abs(mod(uv + 1.0, 2.0) - 1.0);
	return texture2D(tex, uv, bias).rgb;
}

vec4 layer(sampler2D tex, vec2 p, float i){
	float k = i + 1.0;
	float s = mod(k, 2.0) < 1.0 ? 1.0 : -1.0;

	vec2 c = vec2(sin(t * (0.19 + 0.06 * k) + k * 2.1), cos(t * (0.15 + 0.05 * k) + k * 1.3)) * vec2(0.3, 0.5);
	vec2 q = rot(t * 0.1 * s + k * 1.1) * (p - c);
	float size = ZOOM * (0.85 + 0.12 * k) * (1.0 + 0.1 * sin(t * 0.23 + k * 1.7));

	vec2 off = vec2(sin(t * 0.31 + k * 1.9), cos(t * 0.27 + k * 0.7)) * 0.18 * size;
	float radius = size * (0.55 + 0.12 * sin(t * 0.21 + k));
	vec2 d = q - off;
	float dist = length(d);
	if (dist < radius){
		float ratio = dist / radius;
		float angle = SWIRL * (0.8 + 0.4 * sin(t * 0.37 + k * 2.3)) * ratio * ratio * s;
		q = off + rot(angle) * d;
	}

	vec2 uv = q / size + 0.5;
	vec2 e = min(uv, 1.0 - uv);
	float m = smoothstep(0.0, 0.02, min(e.x, e.y));
	vec3 col = texture2D(tex, clamp(uv, 0.0, 1.0), BLUR * 0.5).rgb;
	return vec4(col, m);
}

vec3 scene(sampler2D tex, vec2 p){
	vec2 bp = rot(t * 0.05) * p;
	vec3 col = art(tex, bp + vec2(sin(t * 0.1) * 0.1, 0.0), ZOOM * 1.6, BLUR + 1.5) * 0.3;
	for (int i = 0; i < 4; i++){
		vec4 l = layer(tex, p, float(i));
		col = mix(col, l.rgb, l.a);
	}
	return col;
}

void main(){
	float aspect = res.x / res.y;
	vec2 p = (gl_FragCoord.xy / res - 0.5) * vec2(aspect, 1.0);
	// a wide window would otherwise show mostly the dark base
	p /= max(1.0, aspect * 0.6);

	vec3 col = scene(to, p);
	if (fade < 1.0) col = mix(scene(from, p), col, fade);

	// Deep, but not dim: the colours stay, the brightness is squeezed so even a white cover sits behind the text
	float g = dot(col, vec3(0.299, 0.587, 0.114));
	col = mix(vec3(g), col, 1.55);
	col = LIGHT * (1.0 - exp(-col * 2.6 * DARK));
	vec2 uv = gl_FragCoord.xy / res - 0.5;
	col *= 1.0 - 0.3 * smoothstep(0.3, 0.9, length(uv));
	// Blacks are lifted to a dark shade of the cover's own colour, never pure black
	vec3 avg = texture2D(to, vec2(0.5), 10.0).rgb;
	if (fade < 1.0) avg = mix(texture2D(from, vec2(0.5), 10.0).rgb, avg, fade);
	vec3 tint = avg / max(max(avg.r, max(avg.g, avg.b)), 0.001);
	col = col * 0.88 + tint * 0.17;
	gl_FragColor = vec4(col, 1.0);
}`;

/** How much smaller than the window it is drawn. The stretch is the blur. */
const SHRINK = 8;
const FADE_MS = 1500;
const TEXTURE = 512;
const FRAME_MS = 33;
/** How fast the copies drift and twist, 1 being the test page's pace. */
const SPEED = 0.4;

type Api = { load: (image: HTMLImageElement, fadeMs: number) => void; start: () => void; stop: () => void };

/** What is drawn when there is no picture, as at first: the app's own background image, which the cover takes the place of. */
const INITIAL = '/backdrop.webp';

const loadImage = (src: string) =>
	new Promise<HTMLImageElement | null>((resolve) => {
		const img = new Image();
		img.crossOrigin = 'anonymous';
		let viaProxy = false;
		img.onload = () => resolve(img);
		img.onerror = () => {
			// Some thumbnail hosts send no CORS headers, which blocks reading their pixels: retry through the API once.
			if (!viaProxy) {
				viaProxy = true;
				img.src = getImageProxyURL(src);
				return;
			}
			resolve(null);
		};
		img.src = src;
	});

function compile(gl: WebGLRenderingContext, type: number, source: string) {
	const shader = gl.createShader(type)!;
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
	return shader;
}

/**
 * The app's background while something plays: the song's cover, twisted and drifting. Sits over the plain
 * colour backdrop and fades in once the cover has loaded, so a missing WebGL or a slow image leaves the colours.
 */
export default memo(function ArtBackdrop({
	src,
	active,
	fadeMs
}: Readonly<{ src: string | null; active: boolean; fadeMs?: number }>) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const api = useRef<Api | null>(null);
	const [ready, setReady] = useState(false);
	const fade = useRef(FADE_MS);
	fade.current = fadeMs ?? FADE_MS;

	useEffect(() => {
		const element = canvas.current;
		const gl = element?.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
		if (!element || !gl) return;

		let program: WebGLProgram;
		try {
			program = gl.createProgram()!;
			gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
			gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
			gl.linkProgram(program);
			if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
		} catch {
			return;
		}
		gl.useProgram(program);

		const buffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
		const position = gl.getAttribLocation(program, 'a');
		gl.enableVertexAttribArray(position);
		gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

		const uniform = (name: string) => gl.getUniformLocation(program, name);
		const uFrom = uniform('from');
		const uTo = uniform('to');
		const uRes = uniform('res');
		const uT = uniform('t');
		const uFade = uniform('fade');
		gl.uniform1i(uFrom, 0);
		gl.uniform1i(uTo, 1);

		// Changing a canvas's size empties it, so it is drawn again at once, in the same turn, before anything is shown:
		// waiting for the next frame left a black background for a moment while a window was being resized.
		let redraw = () => {};
		const resize = () => {
			element.width = Math.max(48, Math.ceil(window.innerWidth / SHRINK));
			element.height = Math.max(48, Math.ceil(window.innerHeight / SHRINK));
			gl.viewport(0, 0, element.width, element.height);
			redraw();
		};
		resize();
		window.addEventListener('resize', resize);

		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		let to: WebGLTexture | null = null;
		let from: WebGLTexture | null = null;
		let fadeStart = 0;
		let fadeLength = FADE_MS;
		let time = 14;
		let last = 0;
		let drawn = 0;
		let frame = 0;
		let running = false;

		const bind = (unit: number, texture: WebGLTexture | null) => {
			gl.activeTexture(gl.TEXTURE0 + unit);
			gl.bindTexture(gl.TEXTURE_2D, texture);
		};

		const draw = (now: number) => {
			if (!to) return;
			const progress = from ? Math.min(1, (now - fadeStart) / fadeLength) : 1;
			if (progress === 1 && from) {
				gl.deleteTexture(from);
				from = null;
			}
			bind(0, from ?? to);
			bind(1, to);
			gl.uniform2f(uRes, element.width, element.height);
			gl.uniform1f(uT, time);
			gl.uniform1f(uFade, from ? progress * progress * (3 - 2 * progress) : 1);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		};

		redraw = () => draw(performance.now());

		const loop = (now: number) => {
			if (!running) return;
			frame = requestAnimationFrame(loop);
			if (now - drawn < FRAME_MS) return;
			if (!reduced) time += Math.min(0.1, (now - (last || now)) / 1000) * SPEED;
			last = now;
			drawn = now;
			draw(now);
		};

		api.current = {
			load: (image, fadeMs) => {
				// Power-of-two so it can be mipmapped, which is what softens the copies.
				const square = document.createElement('canvas');
				square.width = square.height = TEXTURE;
				square.getContext('2d')?.drawImage(image, 0, 0, TEXTURE, TEXTURE);
				const texture = gl.createTexture();
				gl.bindTexture(gl.TEXTURE_2D, texture);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, square);
				gl.generateMipmap(gl.TEXTURE_2D);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

				// A cover arriving mid-fade fades from what is showing now, which is the old pair mixed.
				if (from) gl.deleteTexture(from);
				from = to;
				to = texture;
				fadeStart = performance.now();
				fadeLength = fadeMs;
				draw(fadeStart);
				setReady(true);
			},
			start: () => {
				if (running) return;
				running = true;
				last = 0;
				frame = requestAnimationFrame(loop);
			},
			stop: () => {
				running = false;
				cancelAnimationFrame(frame);
			}
		};

		return () => {
			api.current?.stop();
			api.current = null;
			window.removeEventListener('resize', resize);
			if (to) gl.deleteTexture(to);
			if (from) gl.deleteTexture(from);
			gl.deleteProgram(program);
		};
	}, []);

	// With no picture, the background is the app's own image, so it has the same look from the first moment.
	const picture = src ?? INITIAL;
	useEffect(() => {
		let cancelled = false;
		loadImage(picture).then((image) => {
			if (!cancelled && image) api.current?.load(image, fade.current);
		});
		return () => {
			cancelled = true;
		};
	}, [picture]);

	const shown = active && ready;
	useEffect(() => {
		if (shown) {
			api.current?.start();
			return;
		}
		// Let it fade out before it stops drawing.
		const timer = setTimeout(() => api.current?.stop(), 1000);
		return () => clearTimeout(timer);
	}, [shown]);

	return (
		<canvas
			ref={canvas}
			aria-hidden
			style={{
				position: 'absolute',
				inset: 0,
				width: '100%',
				height: '100%',
				opacity: shown ? 1 : 0,
				transition: 'opacity 0.8s ease',
				// Drawn small, so this blur works on few pixels' worth of detail; the scale hides the soft edge it leaves.
				filter: 'blur(46px)',
				transform: 'scale(1.25)'
			}}
		/>
	);
});
