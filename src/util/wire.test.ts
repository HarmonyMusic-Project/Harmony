import { expect, test } from 'bun:test';
import { WireClient, utf8 } from './wire';

test('text is read the same with and without a TextDecoder', () => {
	const text = `plain ñ € 🎵 作词 ${'🎵a'.repeat(5000)}`;
	const bytes = new TextEncoder().encode(text);
	expect(utf8(bytes)).toBe(text);

	const native = globalThis.TextDecoder;
	try {
		(globalThis as any).TextDecoder = undefined;
		expect(utf8(bytes) === text).toBe(true);
	} finally {
		globalThis.TextDecoder = native;
	}
});

test('a request to the host made while away is dropped, not sent on return', () => {
	const native = globalThis.WebSocket;
	const sent: Uint8Array[] = [];
	let socket: any;
	(globalThis as any).WebSocket = class {
		static OPEN = 1;
		readyState = 1;
		constructor() {
			socket = this;
		}
		send(data: Uint8Array) {
			sent.push(data);
		}
		close() {}
	};
	try {
		const client = new WireClient('ws://test', () => ({}));
		client.emit('control', { type: 'next' });
		client.emit('addMediaToPlaylist', { id: 'song' });
		const welcome = new TextEncoder().encode(' {"pingIntervalMs":3000,"pingTimeoutMs":20000}');
		welcome[0] = 2;
		socket.onmessage({ data: welcome.buffer });
		// Only the song: event 8.
		expect(sent.map((frame) => [frame[0], frame[1]])).toEqual([[4, 8]]);
		client.disconnect();
	} finally {
		(globalThis as any).WebSocket = native;
	}
});
