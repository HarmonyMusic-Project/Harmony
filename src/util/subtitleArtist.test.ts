import { expect, test } from 'bun:test';
import { subtitleArtist } from './subtitleArtist';

test('reads the artist from the start of a subtitle', () => {
	expect(subtitleArtist('Daft Punk • 42M plays')).toBe('Daft Punk');
	expect(subtitleArtist('Daft Punk')).toBe('Daft Punk');
});

test('does not take a length or a play count for an artist', () => {
	expect(subtitleArtist('5:23 • 28M plays')).toBe('');
	expect(subtitleArtist('1:02:03 • Album')).toBe('');
	expect(subtitleArtist('109M plays')).toBe('');
	expect(subtitleArtist('1,204 views')).toBe('');
	expect(subtitleArtist('')).toBe('');
});

test('keeps artists named with numbers', () => {
	expect(subtitleArtist('2 Unlimited • 1M plays')).toBe('2 Unlimited');
	expect(subtitleArtist('1975 • 1M plays')).toBe('1975');
	expect(subtitleArtist('24kGoldn')).toBe('24kGoldn');
});
