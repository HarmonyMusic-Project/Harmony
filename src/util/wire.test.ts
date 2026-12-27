import { expect, test } from 'bun:test';
import { utf8 } from './wire';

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
