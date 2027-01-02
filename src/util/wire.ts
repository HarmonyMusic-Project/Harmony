// The connection to a listening session: binary frames over a WebSocket. The protocol is in EventsService/PROTOCOL.md.
// The web app (src/util/wire.ts) and the phone app (src/session/wire.ts) have the same copy of this file.

/** An event's id on the wire is its position here plus one: append only, and in step with EventsService/src/wire.rs. */
const EVENTS = [
	'ready',
	'newHost',
	'syncParticipants',
	'syncMedia',
	'syncPlaylist',
	'seekTo',
	'requestSyncMedia',
	'addMediaToPlaylist',
	'promoteHost',
	'syncSettings',
	'control',
	'setRole',
	'setDefaultRole',
	'updateProfile'
] as const;

export type WireEvent = (typeof EVENTS)[number];

const VERSION = 1;
const Op = { Hello: 1, Welcome: 2, Reject: 3, Event: 4, Bye: 5, Ping: 6, Pong: 7 } as const;

/** Of these only the latest matters, so only that is kept to send while away. */
const LATEST_ONLY = new Set<WireEvent>(['syncMedia', 'syncPlaylist', 'seekTo', 'requestSyncMedia', 'updateProfile']);
/** Requests to the host's player are for that moment: sent late, a few skips would all happen at once. */
const NOW_OR_NEVER = new Set<WireEvent>(['control']);
const MAX_WAITING = 1000;

const OPEN_TIMEOUT_MS = 10_000;
const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 60_000;

function frame(head: number[], json?: string): Uint8Array {
	const body = new TextEncoder().encode(json ?? '');
	const out = new Uint8Array(head.length + body.length);
	out.set(head);
	out.set(body, head.length);
	return out;
}

/** The phone app's JavaScript engine has no TextDecoder. */
export function utf8(bytes: Uint8Array): string {
	if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);

	let out = '';
	let units: number[] = [];
	for (let i = 0; i < bytes.length; ) {
		const first = bytes[i++]!;
		const more = first < 0x80 ? 0 : first < 0xe0 ? 1 : first < 0xf0 ? 2 : 3;
		let code = more === 0 ? first : first & (0x3f >> more);
		for (let n = 0; n < more; n++) code = (code << 6) | (bytes[i++]! & 0x3f);
		if (code > 0xffff) units.push(0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff));
		else units.push(code);
		if (units.length > 4096) {
			out += String.fromCharCode(...units);
			units = [];
		}
	}
	return out + String.fromCharCode(...units);
}

type Listener = (data: any) => void;

export class WireClient {
	private listeners = new Map<WireEvent, Set<Listener>>();
	private socket: WebSocket | null = null;
	private connected = false;
	private ended = false;
	private waiting: { event: WireEvent; data: Uint8Array }[] = [];
	private attempts = 0;
	private retryTimer: ReturnType<typeof setTimeout> | undefined;
	private silenceTimer: ReturnType<typeof setTimeout> | undefined;
	private silenceMs = OPEN_TIMEOUT_MS;
	private heardAt = 0;

	/** Connects at once, and again whenever the connection is lost. `auth` is asked each time, so it can say what changed. */
	constructor(
		private readonly url: string,
		private readonly auth: () => Record<string, unknown>
	) {
		this.open();
	}

	on(event: WireEvent, listener: Listener): this {
		const set = this.listeners.get(event) ?? new Set();
		this.listeners.set(event, set.add(listener));
		return this;
	}

	emit(event: WireEvent, data?: unknown): this {
		const head = [Op.Event, EVENTS.indexOf(event) + 1];
		const bytes = data === undefined ? frame(head) : frame(head, JSON.stringify([data]));
		if (this.connected) this.send(bytes);
		else if (!this.ended && !NOW_OR_NEVER.has(event)) {
			if (LATEST_ONLY.has(event)) this.waiting = this.waiting.filter((entry) => entry.event !== event);
			if (this.waiting.length < MAX_WAITING) this.waiting.push({ event, data: bytes });
		}
		return this;
	}

	/** Leaves for good. */
	disconnect(): void {
		if (this.connected) this.send(frame([Op.Bye]));
		this.ended = true;
		this.listeners.clear();
		this.waiting = [];
		this.close();
	}

	private send(data: Uint8Array): void {
		if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(data);
	}

	private open(): void {
		const socket = new WebSocket(this.url);
		socket.binaryType = 'arraybuffer';
		this.socket = socket;
		this.heard(OPEN_TIMEOUT_MS);

		// What a replaced socket still says is not about this connection.
		socket.onopen = () => {
			if (socket === this.socket) this.send(frame([Op.Hello, VERSION], JSON.stringify(this.auth())));
		};
		socket.onmessage = ({ data }) => {
			if (socket === this.socket && data instanceof ArrayBuffer) this.receive(new Uint8Array(data));
		};
		socket.onclose = () => {
			if (socket === this.socket) this.lost();
		};
		// A close always follows.
		socket.onerror = () => {};
	}

	private receive(data: Uint8Array): void {
		this.heard();
		const text = (from: number) => utf8(data.subarray(from));

		switch (data[0]) {
			case Op.Welcome: {
				const { pingIntervalMs, pingTimeoutMs } = JSON.parse(text(1));
				this.connected = true;
				this.attempts = 0;
				this.heard(pingIntervalMs + pingTimeoutMs);
				for (const { data } of this.waiting.splice(0)) this.send(data);
				break;
			}
			case Op.Reject:
				console.error('The session refused the connection:', text(1));
				this.ended = true;
				this.close();
				break;
			case Op.Event: {
				const event = EVENTS[data[1]! - 1];
				if (!event) break;
				const [value] = data.length > 2 ? JSON.parse(text(2)) : [];
				for (const listener of [...(this.listeners.get(event) ?? [])]) listener(value);
				break;
			}
			case Op.Ping:
				this.send(frame([Op.Pong]));
				break;
		}
	}

	/** Notes that the server is there, and starts over the wait for it to go silent. */
	private heard(silenceMs = this.silenceMs): void {
		this.heardAt = Date.now();
		if (silenceMs === this.silenceMs && this.silenceTimer) return;
		this.silenceMs = silenceMs;
		this.watch(silenceMs);
	}

	private watch(ms: number): void {
		clearTimeout(this.silenceTimer);
		this.silenceTimer = setTimeout(() => {
			const left = this.heardAt + this.silenceMs - Date.now();
			if (left > 0) this.watch(left);
			else this.lost();
		}, ms);
	}

	private lost(): void {
		this.close();
		if (this.ended) return;
		// Spread out, so that a restarted server isn't asked by everyone at once.
		const delay = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** this.attempts++) * (0.5 + Math.random() / 2);
		this.retryTimer = setTimeout(() => this.open(), delay);
	}

	private close(): void {
		clearTimeout(this.retryTimer);
		clearTimeout(this.silenceTimer);
		this.silenceTimer = undefined;
		this.connected = false;
		const socket = this.socket;
		this.socket = null;
		socket?.close();
	}
}
