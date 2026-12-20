import { describe, expect, test } from 'bun:test';
import { PROFILES } from '../core/profiles';
import { probeBackend } from '../render/capabilities';
import { type RenderCanvas, createRenderer } from '../render/createRenderer';
import { SEED_STRIDE, createSeeds, particlePosition } from '../render/fixedScene';
import { type RenderLoopEnv, createRenderLoop } from '../render/renderLoop';
import { ResourceTracker } from '../render/resourceTracker';

// ---- fakes -----------------------------------------------------------------------------------------------------

class FakeGl {
	live = { buffer: 0, shader: 0, program: 0, vao: 0, texture: 0, framebuffer: 0 };
	draws = 0;
	readPixelsCalls = 0;
	lastCount = -1;
	fbComplete = true;
	FRAMEBUFFER = 1;
	TEXTURE_2D = 2;
	RGBA = 3;
	UNSIGNED_BYTE = 4;
	COLOR_ATTACHMENT0 = 5;
	FRAMEBUFFER_COMPLETE = 6;
	COMPILE_STATUS = 7;
	LINK_STATUS = 8;
	POINTS = 0;
	private make(kind: keyof FakeGl['live']) {
		this.live[kind]++;
		return {};
	}
	createShader = () => this.make('shader');
	deleteShader = () => this.live.shader--;
	createProgram = () => this.make('program');
	deleteProgram = () => this.live.program--;
	createBuffer = () => this.make('buffer');
	deleteBuffer = () => this.live.buffer--;
	createVertexArray = () => this.make('vao');
	deleteVertexArray = () => this.live.vao--;
	createTexture = () => this.make('texture');
	deleteTexture = () => this.live.texture--;
	createFramebuffer = () => this.make('framebuffer');
	deleteFramebuffer = () => this.live.framebuffer--;
	getShaderParameter = () => true;
	getProgramParameter = () => true;
	getUniformLocation = () => ({});
	checkFramebufferStatus = () => (this.fbComplete ? this.FRAMEBUFFER_COMPLETE : 0);
	getExtension = () => ({ loseContext() {} });
	drawArrays = (_mode: number, _first: number, count: number) => {
		this.draws++;
		this.lastCount = count;
	};
	readPixels = () => {
		this.readPixelsCalls++;
	};
	shaderSource = () => {};
	compileShader = () => {};
	attachShader = () => {};
	detachShader = () => {};
	linkProgram = () => {};
	bindVertexArray = () => {};
	bindBuffer = () => {};
	bufferData = () => {};
	enableVertexAttribArray = () => {};
	vertexAttribPointer = () => {};
	enable = () => {};
	blendFunc = () => {};
	viewport = () => {};
	clearColor = () => {};
	clear = () => {};
	useProgram = () => {};
	uniform1f = () => {};
	bindTexture = () => {};
	texImage2D = () => {};
	bindFramebuffer = () => {};
	framebufferTexture2D = () => {};
	VERTEX_SHADER = 0;
	FRAGMENT_SHADER = 0;
	ARRAY_BUFFER = 0;
	STATIC_DRAW = 0;
	FLOAT = 0;
	BLEND = 0;
	SRC_ALPHA = 0;
	ONE_MINUS_SRC_ALPHA = 0;
	COLOR_BUFFER_BIT = 0;
}

class FakeCanvas extends EventTarget implements RenderCanvas {
	width = 300;
	height = 150;
	clientWidth = 300;
	gl: FakeGl | null;
	fills = 0;
	listeners = 0;
	private ctx2d = {
		fillStyle: '',
		fillRect: () => {
			this.fills++;
		}
	};
	constructor(gl: FakeGl | null) {
		super();
		this.gl = gl;
	}
	getContext(id: string): unknown {
		if (id === 'webgl2') return this.gl;
		if (id === '2d') return this.gl ? null : this.ctx2d; // a canvas that gave WebGL cannot give 2D
		return null;
	}
	override addEventListener(...args: Parameters<EventTarget['addEventListener']>) {
		this.listeners++;
		super.addEventListener(...args);
	}
	override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>) {
		this.listeners--;
		super.removeEventListener(...args);
	}
}

class FakeLoopEnv implements RenderLoopEnv {
	hidden = false;
	next = 1;
	pending = new Map<number, (t: number) => void>();
	watchers = new Set<() => void>();
	requestFrame(cb: (t: number) => void) {
		const id = this.next++;
		this.pending.set(id, cb);
		return id;
	}
	cancelFrame(id: number) {
		this.pending.delete(id);
	}
	isHidden() {
		return this.hidden;
	}
	onVisibilityChange(cb: () => void) {
		this.watchers.add(cb);
		return () => this.watchers.delete(cb);
	}
	/** Runs the one pending frame at `t`. */
	step(t: number) {
		const [id, cb] = [...this.pending][0] ?? [];
		if (id === undefined || !cb) return false;
		this.pending.delete(id);
		cb(t);
		return true;
	}
	setHidden(h: boolean) {
		this.hidden = h;
		for (const w of [...this.watchers]) w();
	}
}

const timers = () => {
	const t = { next: 1, items: new Map<number, () => void>() };
	return {
		set: (cb: () => void) => {
			const id = t.next++;
			t.items.set(id, cb);
			return id;
		},
		clear: (id: number) => void t.items.delete(id),
		fire: () => {
			const all = [...t.items.values()];
			t.items.clear();
			for (const cb of all) cb();
		},
		get count() {
			return t.items.size;
		}
	};
};

const setup = (opts: { gl: FakeGl | null; profile?: typeof PROFILES.eco; replace?: boolean }) => {
	const canvas = new FakeCanvas(opts.gl);
	const env = new FakeLoopEnv();
	const tm = timers();
	const replaced: FakeCanvas[] = [];
	const probeGl = opts.gl ? new FakeGl() : null;
	let mediaReads = 0;
	const renderer = createRenderer({
		canvas,
		profile: opts.profile ?? PROFILES.balanced,
		loopEnv: env,
		mediaUs: () => ++mediaReads,
		createProbeCanvas: () => new FakeCanvas(probeGl),
		reducedMotion: () => false,
		devicePixelRatio: () => 1,
		setTimer: tm.set,
		clearTimer: tm.clear,
		replaceCanvas: opts.replace
			? () => {
					const c = new FakeCanvas(null);
					replaced.push(c);
					return c;
				}
			: undefined
	});
	return { canvas, env, tm, renderer, replaced, reads: () => mediaReads };
};

const frames = (env: FakeLoopEnv, from: number, n: number, dt = 1000 / 60) => {
	for (let i = 0; i < n; i++) env.step(from + i * dt);
};

// ---- tests -----------------------------------------------------------------------------------------------------

describe('probeBackend', () => {
	test('webgl2 needs a complete framebuffer, else falls to canvas2d', () => {
		expect(probeBackend(() => new FakeCanvas(new FakeGl())).backend).toBe('webgl2');
		const bad = new FakeGl();
		bad.fbComplete = false;
		// the same fake cannot give 2D when it has gl, so use a canvas that has both
		const both = {
			getContext: (id: string) => (id === 'webgl2' ? bad : id === '2d' ? {} : null)
		};
		expect(probeBackend(() => both).backend).toBe('canvas2d');
		expect(probeBackend(() => ({ getContext: () => null })).backend).toBeNull();
		expect(
			probeBackend(() => {
				throw new Error('x');
			}).backend
		).toBeNull();
	});
});

describe('fixed scene', () => {
	test('is deterministic and finite', () => {
		const a = createSeeds(50);
		expect([...a]).toEqual([...createSeeds(50)]);
		const out = new Float32Array(2);
		for (let i = 0; i < 50; i++) {
			particlePosition(a, i, 12.3, out);
			expect(Number.isFinite(out[0])).toBe(true);
			expect(Math.abs(out[0] ?? 9)).toBeLessThan(1);
		}
		expect(a.length).toBe(50 * SEED_STRIDE);
	});
});

describe('renderLoop', () => {
	test('spaces frames to the target fps and holds one request', () => {
		const env = new FakeLoopEnv();
		const tracker = new ResourceTracker();
		let drawn = 0;
		const loop = createRenderLoop(env, tracker, () => drawn++, 30);
		loop.start();
		expect(env.pending.size).toBe(1);
		// 60 Hz display for one second: about 30 draws
		for (let i = 0; i < 60; i++) env.step(1000 + i * (1000 / 60));
		expect(drawn).toBeGreaterThanOrEqual(29);
		expect(drawn).toBeLessThanOrEqual(31);
		expect(env.pending.size).toBe(1);
		loop.stop();
		expect(env.pending.size).toBe(0);
		expect(tracker.size).toBe(0);
	});
	test('a hidden tab cancels the frame and showing it again resumes', () => {
		const env = new FakeLoopEnv();
		const tracker = new ResourceTracker();
		let drawn = 0;
		const loop = createRenderLoop(env, tracker, () => drawn++, 60);
		loop.start();
		env.step(0);
		env.setHidden(true);
		expect(env.pending.size).toBe(0);
		env.setHidden(false);
		expect(env.pending.size).toBe(1);
		loop.stop();
		expect(env.watchers.size).toBe(0);
	});
});

describe('renderer', () => {
	test('eco uses canvas2d and draws with the clock read each frame', () => {
		const { canvas, env, renderer, reads } = setup({ gl: null, profile: PROFILES.eco });
		expect(renderer.getState()).toEqual({ backend: 'canvas2d', status: 'running' });
		frames(env, 0, 10);
		expect(canvas.fills).toBeGreaterThan(0);
		expect(reads()).toBe(renderer.framesDrawn);
		renderer.dispose();
	});

	test('balanced uses webgl2, draws points without readPixels', () => {
		const gl = new FakeGl();
		const { env, renderer, canvas } = setup({ gl });
		expect(renderer.getState().backend).toBe('webgl2');
		frames(env, 0, 30);
		expect(gl.draws).toBe(renderer.framesDrawn);
		expect(gl.draws).toBeGreaterThan(10);
		expect(gl.lastCount).toBe(PROFILES.balanced.maxParticles);
		expect(gl.readPixelsCalls).toBe(0);
		renderer.setQuality(PROFILES.eco);
		frames(env, 2000, 3);
		expect(gl.lastCount).toBe(PROFILES.eco.maxParticles);
		renderer.dispose();
		expect(canvas.listeners).toBe(0);
	});

	test('mount/unmount 20 times leaves no resources, listeners or frame requests', () => {
		for (let i = 0; i < 20; i++) {
			const gl = new FakeGl();
			const { env, renderer, canvas } = setup({ gl });
			frames(env, 0, 5);
			expect(renderer.tracker.counts().buffer).toBe(1);
			expect(renderer.tracker.counts().program).toBe(1);
			renderer.dispose();
			renderer.dispose(); // twice is fine
			expect(renderer.tracker.size).toBe(0);
			expect(Object.values(gl.live).reduce((a, b) => a + b, 0)).toBe(0);
			expect(canvas.listeners).toBe(0);
			expect(env.pending.size).toBe(0);
			expect(env.watchers.size).toBe(0);
		}
	});

	test('context lost then restored: drawing pauses, resources are rebuilt without growth', () => {
		const gl = new FakeGl();
		const { canvas, env, renderer } = setup({ gl });
		frames(env, 0, 5);
		const before = gl.draws;
		const lost = new Event('webglcontextlost', { cancelable: true });
		canvas.dispatchEvent(lost);
		expect(lost.defaultPrevented).toBe(true);
		expect(renderer.getState().status).toBe('context-lost');
		expect(renderer.tracker.counts().buffer).toBe(0);
		frames(env, 1000, 5);
		expect(gl.draws).toBe(before);
		canvas.dispatchEvent(new Event('webglcontextrestored'));
		expect(renderer.getState()).toEqual({ backend: 'webgl2', status: 'running' });
		expect(renderer.tracker.counts().buffer).toBe(1);
		expect(renderer.tracker.counts().program).toBe(1);
		expect(renderer.tracker.counts().timer).toBe(0);
		frames(env, 2000, 5);
		expect(gl.draws).toBeGreaterThan(before);
		renderer.dispose();
		expect(renderer.tracker.size).toBe(0);
	});

	test('context never restored: degrades to canvas2d on a new canvas', () => {
		const gl = new FakeGl();
		const { canvas, env, tm, renderer, replaced } = setup({ gl, replace: true });
		frames(env, 0, 3);
		canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
		expect(tm.count).toBe(1);
		tm.fire();
		expect(renderer.getState()).toEqual({ backend: 'canvas2d', status: 'degraded' });
		expect(replaced.length).toBe(1);
		frames(env, 1000, 10);
		expect(replaced[0]?.fills).toBeGreaterThan(0);
		renderer.dispose();
		expect(renderer.tracker.size).toBe(0);
		expect(replaced[0]?.listeners).toBe(0);
	});

	test('no way to degrade is reported as failed, not hidden', () => {
		const { canvas, tm, renderer } = setup({ gl: new FakeGl() });
		canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
		tm.fire();
		expect(renderer.getState().status).toBe('failed');
		renderer.dispose();
	});

	test('no backend at all fails without a loop', () => {
		const env = new FakeLoopEnv();
		const renderer = createRenderer({
			canvas: new FakeCanvas(null),
			profile: PROFILES.eco,
			loopEnv: env,
			mediaUs: () => 0,
			createProbeCanvas: () => ({ getContext: () => null }),
			reducedMotion: () => false,
			devicePixelRatio: () => 1
		});
		expect(renderer.getState().status).toBe('failed');
		expect(env.pending.size).toBe(0);
		renderer.dispose();
	});
});
