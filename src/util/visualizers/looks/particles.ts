// The looks made of many small things that move: sparks, stars, drops, points. Their tails are drawn each frame from how
// fast they go, rather than by leaving the last frame on the screen, which never quite went away.

import { TAU, choice, clamp, folded, glow, keep, level, range, slice, tails, toggle } from '../draw';
import type { Frame, Look } from '../types';

type Spark = {
	x: number;
	y: number;
	vx: number;
	vy: number;
	/** From 1, when it is made, to 0. */
	life: number;
	/** How much of it goes in a second. */
	fade: number;
	size: number;
	color: number;
};

/** Moves sparks on, slowed by the air and pulled down, and forgets the ones that are over. */
function fly(list: Spark[], dt: number, drag: number, gravity: number) {
	const slow = Math.exp(-drag * dt);
	for (const spark of list) {
		spark.vy += gravity * dt;
		spark.vx *= slow;
		spark.vy *= slow;
		spark.x += spark.vx * dt;
		spark.y += spark.vy * dt;
		spark.life -= spark.fade * dt;
	}
	keep(list, (spark) => spark.life > 0);
}

/** Draws them: a tail that thins out, and a bright head. `seconds` is how long a flight the tail covers. */
function shine(f: Frame, list: Spark[], seconds: number, width: number) {
	tails(f, (tail) => {
		for (const { x, y, vx, vy, life, color } of list)
			tail(x, y, x - vx * seconds, y - vy * seconds, width, color, life * 1.3);
	});
	for (const { x, y, life, size, color } of list) glow(f, 'dot', x, y, size * (0.5 + life * 0.5), color, life * 1.6);
}

// Sparks thrown out from the cover in its colours, more of them and faster on a beat.
export const sparks: Look = {
	id: 'sparks',
	label: 'Sparks',
	options: [
		range('amount', 'Amount', 1, 0.3, 2.5, 0.05),
		range('size', 'Size', 1, 0.5, 2.5, 0.05),
		range('gravity', 'Gravity', 0, 0, 1.5, 0.05),
		toggle('burst', 'Burst on the beat', true)
	],
	cover: true,
	create: () => ({ list: [] as Spark[], due: 0 }),
	draw(f, state: { list: Spark[]; due: number }) {
		const { w, h, u, core, dt, hit, beat, bass, treble, flow, playing, o } = f;
		const cx = w / 2;
		const cy = h / 2;
		glow(f, 'haze', cx, cy, u * (0.3 + bass * 0.14), 0.3, 0.3 + beat * 0.45);
		const make = (count: number, speed: number) => {
			for (let i = 0; i < count && state.list.length < 480; i++) {
				// Three arms that turn, with some thrown anywhere.
				const arm =
					Math.random() < 0.55 ? Math.floor(Math.random() * 3) * (TAU / 3) + flow * 0.5 : Math.random() * TAU;
				const angle = arm + (Math.random() - 0.5) * 0.9;
				const v = speed * (0.35 + Math.random() ** 2 * 1.1);
				state.list.push({
					x: cx + Math.cos(angle) * core,
					y: cy + Math.sin(angle) * core,
					// A little sideways, so they curl away.
					vx: Math.cos(angle + 0.25) * v,
					vy: Math.sin(angle + 0.25) * v,
					life: 1,
					fade: 0.45 + Math.random() * 0.5,
					size: (3 + Math.random() * 6) * o.size,
					color: Math.random()
				});
			}
		};
		if (playing) {
			state.due += dt * (50 + treble * 260 + bass * 90) * o.amount;
			make(Math.floor(state.due), u * (0.35 + bass * 0.55));
			state.due %= 1;
			if (hit && o.burst) make(Math.round(60 * o.amount), u * 1.25);
		}
		fly(state.list, dt, 0.9, u * o.gravity);
		keep(state.list, ({ x, y }) => x > -30 && x < w + 30 && y > -30 && y < h + 30);
		shine(f, state.list, 0.075, 1.6 * o.size);
	}
};

type Star = { x: number; y: number; z: number; color: number };

// Flying through stars, which stretch into lines of light as the sound gets louder.
export const warp: Look = {
	id: 'warp',
	label: 'Warp',
	options: [
		range('stars', 'Stars', 260, 80, 500, 20),
		range('streak', 'Streak length', 1, 0.3, 2.2, 0.05),
		range('size', 'Size', 1, 0.5, 2.5, 0.05)
	],
	cover: true,
	create: () => ({ stars: [] as Star[] }),
	draw(f, state: { stars: Star[] }) {
		const { ctx, w, h, u, core, dt, bass, beat, energy, flow, o } = f;
		const cx = w / 2;
		const cy = h / 2;
		const far = Math.hypot(w, h) / 2;
		const place = (star: Star) => {
			// Spread evenly over the area, and never so near the middle that it would come through the cover.
			const angle = Math.random() * TAU;
			const away = 0.06 + 0.94 * Math.sqrt(Math.random());
			star.x = Math.cos(angle) * away;
			star.y = Math.sin(angle) * away;
			star.color = clamp(folded(angle / TAU) * 0.7 + Math.random() * 0.3);
			return star;
		};
		if (state.stars.length > o.stars) state.stars.length = o.stars;
		while (state.stars.length < o.stars) state.stars.push(place({ x: 0, y: 0, z: 0.05 + Math.random(), color: 0 }));
		const speed = 0.1 + energy * 0.45 + bass * 0.25 + beat * 0.55;
		const stretch = Math.min(0.4, (0.012 + speed * 0.075) * o.streak);
		glow(f, 'haze', cx, cy, u * (0.36 + bass * 0.12), 0.5, 0.3 + beat * 0.3);
		ctx.save();
		ctx.translate(cx, cy);
		ctx.rotate(Math.sin(flow * 0.11) * 0.35);
		const seen = (z: number) => (far * 0.42) / z;
		tails(f, (tail) => {
			for (const star of state.stars) {
				star.z -= speed * dt;
				if (star.z < 0.05 || Math.hypot(star.x, star.y) * seen(star.z + stretch) > far * 1.1) {
					place(star);
					star.z = 1 + Math.random() * 0.15;
				}
				const near = clamp(1.1 - star.z);
				const head = seen(star.z);
				const end = seen(star.z + stretch);
				const width = (0.8 + near * 1.6) * o.size;
				tail(star.x * head, star.y * head, star.x * end, star.y * end, width, star.color, near * 1.5);
			}
		});
		for (const star of state.stars) {
			const near = clamp(1.1 - star.z);
			const head = seen(star.z);
			if (Math.hypot(star.x, star.y) * head < core * 0.9) continue;
			glow(f, 'dot', star.x * head, star.y * head, (1.5 + near * near * 7) * o.size, star.color, near * 1.2);
		}
		ctx.restore();
	}
};

type Drop = { y: number; speed: number; length: number; depth: number; column: number };
type Splash = { x: number; y: number; age: number; pos: number; size: number };

// Streaks of light falling, near ones and far ones, faster and brighter where the sound is loud, with ripples where they land.
export const rain: Look = {
	id: 'rain',
	label: 'Rain',
	options: [
		range('columns', 'Columns', 48, 16, 96, 4),
		range('length', 'Streak length', 1, 0.4, 2.2, 0.05),
		range('thickness', 'Thickness', 1, 0.4, 3, 0.05),
		toggle('heads', 'Bright tips', true)
	],
	cover: true,
	create: () => ({ drops: [] as Drop[], splashes: [] as Splash[] }),
	draw(f, state: { drops: Drop[]; splashes: Splash[] }) {
		const { ctx, w, h, u, bands, dt, beat, o } = f;
		const { columns } = o;
		const wanted = columns * 3;
		const again = (drop: Drop) => {
			drop.speed = 0.75 + Math.random() * 0.5;
			drop.length = 0.12 + Math.random() * 0.2;
			drop.depth = Math.random();
			drop.column = Math.random();
			return drop;
		};
		if (state.drops.length > wanted) state.drops.length = wanted;
		while (state.drops.length < wanted)
			state.drops.push(again({ y: Math.random() * h, speed: 0, length: 0, depth: 0, column: 0 }));
		for (const drop of state.drops) {
			const column = Math.floor(drop.column * columns);
			const k = (column + 0.5) / columns;
			const loud = slice(bands, column, columns);
			const near = 0.35 + drop.depth * 0.65;
			const x = w * (0.02 + k * 0.96);
			// The near ones land lower down, as on a floor.
			const floor = h * (0.84 + drop.depth * 0.13);
			drop.y += drop.speed * near * h * (0.42 + loud * 1.15 + beat * 0.3) * dt;
			if (drop.y > floor) {
				if (loud > 0.2 && state.splashes.length < 70)
					state.splashes.push({ x, y: floor, age: 0, pos: k, size: near * (0.5 + loud) });
				again(drop);
				drop.y = -drop.length * h * Math.random();
				continue;
			}
			const length = drop.length * h * o.length * near * (0.6 + loud * 0.8);
			const width = (1.2 + near * 1.6 + loud * 2) * o.thickness;
			ctx.globalAlpha = clamp(near * (0.22 + loud * 1.05));
			f.palette.light(ctx, 'veil', k, x - width / 2, drop.y - length, width, length);
			ctx.globalAlpha = 1;
			if (o.heads)
				glow(f, 'dot', x, drop.y, (2 + near * 2 + loud * 6) * Math.sqrt(o.thickness), k, near * (0.2 + loud));
		}
		for (const splash of state.splashes) {
			splash.age += dt * 1.9;
			if (splash.age >= 1) continue;
			const r = u * 0.05 * splash.size * (0.2 + splash.age);
			ctx.beginPath();
			ctx.ellipse(splash.x, splash.y, r, r * 0.3, 0, 0, TAU);
			ctx.strokeStyle = f.blend(splash.pos, (1 - splash.age) * 0.75, 14);
			ctx.lineWidth = 1.3;
			ctx.stroke();
		}
		keep(state.splashes, (splash) => splash.age < 1);
	}
};

type Shell = { x: number; y: number; vy: number; to: number; color: number };
type Flash = { x: number; y: number; age: number; color: number };
type Show = { list: Spark[]; shells: Shell[]; flashes: Flash[]; next: number };

// Fireworks: on the beat they open at once, and between beats one climbs first. Round ones, rings and slow willows.
export const fireworks: Look = {
	id: 'fireworks',
	label: 'Fireworks',
	options: [
		range('size', 'Burst size', 46, 20, 120, 2),
		range('interval', 'Bursts every', 1.6, 0.6, 4, 0.1),
		range('gravity', 'Gravity', 0.22, 0, 1, 0.02),
		toggle('idle', 'Bursts without a beat', true)
	],
	cover: true,
	create: (): Show => ({ list: [], shells: [], flashes: [], next: 0 }),
	draw(f, state: Show) {
		const { w, h, u, dt, hit, t, playing, bass, o } = f;
		const burst = (x: number, y: number, color: number) => {
			const count = Math.round(o.size * 1.5 + bass * 40);
			const kind = Math.random();
			const speed = u * (0.55 + Math.random() * 0.3);
			for (let i = 0; i < count && state.list.length < 900; i++) {
				// As a ball seen from one side, so it is full rather than hollow; or as a flat ring.
				const angle = (i / count) * TAU + Math.random() * 0.1;
				const up = kind < 0.25 ? 1 : Math.sqrt(1 - (Math.random() * 2 - 1) ** 2);
				const v = speed * up * (0.88 + Math.random() * 0.16);
				state.list.push({
					x,
					y,
					vx: Math.cos(angle) * v,
					vy: Math.sin(angle) * v * (kind < 0.25 ? 0.5 : 1),
					life: 1,
					fade: kind > 0.75 ? 0.4 + Math.random() * 0.15 : 0.6 + Math.random() * 0.35,
					size: 3.5 + Math.random() * 4,
					color: clamp(color + (up < 0.6 ? 0.3 : 0) + (Math.random() - 0.5) * 0.15)
				});
			}
			state.flashes.push({ x, y, age: 0, color });
		};
		const across = () => w * (0.1 + Math.random() * 0.8);
		if (hit) {
			burst(across(), h * (0.14 + Math.random() * 0.42), Math.random() * 0.8);
			state.next = t;
		} else if (o.idle && playing && t - state.next > o.interval) {
			const to = h * (0.15 + Math.random() * 0.3);
			state.shells.push({ x: across(), y: h, vy: -h * 1.15, to, color: Math.random() * 0.8 });
			state.next = t;
		}
		for (const shell of state.shells) {
			shell.y += shell.vy * dt;
			glow(f, 'dot', shell.x, shell.y, 5, shell.color);
			tails(f, (tail) => tail(shell.x, shell.y, shell.x, shell.y + h * 0.1, 2, shell.color, 0.8));
			if (shell.y <= shell.to) burst(shell.x, shell.y, shell.color);
		}
		keep(state.shells, (shell) => shell.y > shell.to);
		for (const flash of state.flashes) {
			flash.age += dt * 2.4;
			glow(f, 'haze', flash.x, flash.y, u * 0.38 * (0.5 + flash.age), flash.color, (1 - flash.age) * 0.75);
		}
		keep(state.flashes, (flash) => flash.age < 1);
		fly(state.list, dt, 1.7, u * o.gravity * 1.5);
		shine(f, state.list, 0.11, 1.6);
	}
};

// Jets of light thrown up from a pool and falling back in arcs, higher with the bass, with ripples where they land.
export const fountain: Look = {
	id: 'fountain',
	label: 'Fountain',
	options: [
		range('amount', 'Amount', 1, 0.3, 2.5, 0.05),
		range('height', 'Height', 1, 0.5, 1.6, 0.05),
		range('spread', 'Spread', 1, 0.3, 2.5, 0.05),
		range('size', 'Drop size', 1, 0.5, 2.5, 0.05),
		choice('origin', 'From', 'center', [
			['center', 'The middle'],
			['sides', 'Both sides']
		])
	],
	cover: true,
	create: () => ({ list: [] as Spark[], splashes: [] as Splash[], due: 0 }),
	draw(f, state: { list: Spark[]; splashes: Splash[]; due: number }) {
		const { ctx, w, h, u, dt, bands, bass, beat, playing, o } = f;
		const pool = h * 0.94;
		const gravity = u * 1.25;
		const sources = o.origin === 'sides' ? [0.2, 0.8] : [0.5];
		if (playing) {
			state.due += dt * (170 + bass * 320 + beat * 260) * o.amount;
			for (; state.due >= 1; state.due--) {
				if (state.list.length >= 640) continue;
				// Seven jets in a fan, each as high as its part of the sound.
				const jet = Math.floor(Math.random() * 7);
				const lean = (jet - 3) / 3;
				const loud = level(bands, Math.abs(lean) * 0.8);
				const tall = h * (0.2 + loud * 0.62 + beat * 0.08) * o.height * (1 - Math.abs(lean) * 0.25);
				state.list.push({
					x: sources[Math.floor(Math.random() * sources.length)]! * w + lean * u * 0.03,
					y: pool,
					vx: (lean * 0.34 + (Math.random() - 0.5) * 0.05) * u * o.spread,
					// Just fast enough to reach that high.
					vy: -Math.sqrt(2 * gravity * tall) * (0.93 + Math.random() * 0.1),
					life: 1,
					fade: 0.32,
					size: (3 + Math.random() * 4.5) * o.size,
					color: clamp(Math.abs(lean) * 0.8 + Math.random() * 0.2)
				});
			}
		}
		for (const at of sources) glow(f, 'haze', at * w, pool, u * (0.3 + bass * 0.2), 0, 0.4 + beat * 0.25);
		fly(state.list, dt, 0, gravity);
		for (const drop of state.list) {
			if (drop.y < pool || drop.vy < 0) continue;
			drop.life = 0;
			if (state.splashes.length < 60 && Math.random() < 0.5)
				state.splashes.push({
					x: drop.x,
					y: pool + Math.random() * h * 0.03,
					age: 0,
					pos: drop.color,
					size: 0.8
				});
		}
		keep(state.list, (drop) => drop.life > 0);
		for (const splash of state.splashes) {
			splash.age += dt * 1.8;
			if (splash.age >= 1) continue;
			const r = u * 0.05 * (0.15 + splash.age);
			ctx.beginPath();
			ctx.ellipse(splash.x, splash.y, r, r * 0.26, 0, 0, TAU);
			ctx.strokeStyle = f.blend(splash.pos, (1 - splash.age) * 0.6, 12);
			ctx.lineWidth = 1.2;
			ctx.stroke();
		}
		keep(state.splashes, (splash) => splash.age < 1);
		shine(f, state.list, 0.05, 1.8 * o.size);
	}
};

/** `hx` and `hy` are where it belongs, as shares of the screen: it wanders round there and is drawn back to it. */
type Node = { hx: number; hy: number; x: number; y: number; vx: number; vy: number; band: number; color: number };

// Points drifting about, joined when they come close, pushed out by each beat, each lit by a pitch of its own.
export const network: Look = {
	id: 'network',
	label: 'Network',
	options: [
		range('nodes', 'Points', 52, 20, 120, 2),
		range('distance', 'Link distance', 1, 0.5, 2, 0.05),
		range('size', 'Dot size', 1, 0.5, 2.5, 0.05),
		toggle('lines', 'Links', true)
	],
	cover: true,
	create: () => ({ nodes: [] as Node[] }),
	draw(f, state: { nodes: Node[] }) {
		const { ctx, w, h, u, core, bands, dt, t, hit, beat, energy, o } = f;
		const { nodes } = state;
		if (nodes.length > o.nodes) nodes.length = o.nodes;
		while (nodes.length < o.nodes) {
			const i = nodes.length;
			// Spread evenly (each new one falls in the largest gap).
			const hx = (0.5 + i * 0.7548776662) % 1;
			const hy = (0.5 + i * 0.5698402909) % 1;
			nodes.push({
				hx,
				hy,
				x: hx * w,
				y: hy * h,
				vx: 0,
				vy: 0,
				band: (i * 0.618034) % 1,
				color: hx * 0.8 + Math.random() * 0.2
			});
		}
		const cx = w / 2;
		const cy = h / 2;
		const slow = Math.exp(-2.2 * dt);
		const roam = u * (0.07 + energy * 0.06);
		for (let i = 0; i < nodes.length; i++) {
			const node = nodes[i]!;
			const dx = node.x - cx;
			const dy = node.y - cy;
			const away = Math.hypot(dx, dy) || 1;
			// The beat pushes them out and the cover keeps them off; otherwise each goes round its own place.
			const push = (hit ? (u * 0.13 * u) / (away + u * 0.25) : 0) + (away < core * 1.4 ? u * dt * 5 : 0);
			const toX = node.hx * w + Math.sin(t * (0.21 + (i % 7) * 0.03) + i * 1.7) * roam;
			const toY = node.hy * h + Math.cos(t * (0.17 + (i % 5) * 0.04) + i * 2.3) * roam;
			node.vx = (node.vx + (dx / away) * push + (toX - node.x) * 5 * dt) * slow;
			node.vy = (node.vy + (dy / away) * push + (toY - node.y) * 5 * dt) * slow;
			node.x += node.vx * dt;
			node.y += node.vy * dt;
		}
		if (o.lines) {
			ctx.lineCap = 'butt';
			ctx.lineWidth = 1.3;
			const reach = u * (0.27 + energy * 0.06) * o.distance;
			for (let i = 0; i < nodes.length; i++) {
				const a = nodes[i]!;
				const loud = level(bands, a.band);
				for (let j = i + 1; j < nodes.length; j++) {
					const b = nodes[j]!;
					const dx = a.x - b.x;
					const dy = a.y - b.y;
					const d = dx * dx + dy * dy;
					if (d > reach * reach) continue;
					const lit = (loud + level(bands, b.band)) / 2;
					const near = 1 - Math.sqrt(d) / reach;
					ctx.strokeStyle = f.blend((a.color + b.color) / 2, near * (0.3 + lit * 1.3 + beat * 0.25), 4);
					ctx.beginPath();
					ctx.moveTo(a.x, a.y);
					ctx.lineTo(b.x, b.y);
					ctx.stroke();
				}
			}
		}
		for (const node of nodes) {
			const loud = level(bands, node.band);
			glow(f, 'haze', node.x, node.y, u * (0.02 + loud * 0.07) * o.size, node.color, loud * 0.5);
			glow(f, 'dot', node.x, node.y, u * (0.008 + loud * 0.02) * o.size, node.color, 1);
		}
	}
};
