import { describe, expect, test } from 'bun:test';
import {
	isKnownUnplayable,
	isLocalId,
	localIdFor,
	looksLikeAudio,
	namesFromFileName,
	usableDuration
} from './localFiles';

describe('looksLikeAudio', () => {
	test('takes the common formats by extension', () => {
		for (const name of ['a.mp3', 'a.M4A', 'a.flac', 'a.ogg', 'a.opus', 'a.wav', 'a.webm', 'a.aac'])
			expect(looksLikeAudio({ name, type: '' })).toBe(true);
	});

	test('takes anything that says it is audio', () => {
		expect(looksLikeAudio({ name: 'track', type: 'audio/x-whatever' })).toBe(true);
	});

	test('passes over pictures, text and formats a browser cannot play', () => {
		expect(looksLikeAudio({ name: 'cover.jpg', type: 'image/jpeg' })).toBe(false);
		expect(looksLikeAudio({ name: 'notes.txt', type: 'text/plain' })).toBe(false);
		expect(looksLikeAudio({ name: 'old.wma', type: 'audio/x-ms-wma' })).toBe(false);
		expect(isKnownUnplayable({ name: 'old.WMA' })).toBe(true);
	});
});

describe('localIdFor', () => {
	const file = { name: 'a.mp3', size: 100, lastModified: 5 };

	test('is local and the same for the same file', () => {
		expect(isLocalId(localIdFor(file))).toBe(true);
		expect(localIdFor(file)).toBe(localIdFor({ ...file }));
	});

	test('differs when the file does', () => {
		expect(localIdFor(file)).not.toBe(localIdFor({ ...file, size: 101 }));
		expect(localIdFor(file)).not.toBe(localIdFor({ ...file, name: 'b.mp3' }));
		expect(localIdFor(file)).not.toBe(localIdFor({ ...file, lastModified: 6 }));
	});

	test('a YouTube id is not local', () => {
		expect(isLocalId('dQw4w9WgXcQ')).toBe(false);
		expect(isLocalId(undefined)).toBe(false);
	});
});

describe('namesFromFileName', () => {
	test('splits "Artist - Title"', () => {
		expect(namesFromFileName('Daft Punk - Around the World.mp3')).toEqual({ artist: 'Daft Punk', title: 'Around the World' });
	});

	test('drops a track number', () => {
		expect(namesFromFileName('03 - Some Song.flac')).toEqual({ artist: null, title: 'Some Song' });
		expect(namesFromFileName('07. Artist - Song.m4a')).toEqual({ artist: 'Artist', title: 'Song' });
	});

	test('reads underscores as spaces and keeps a plain name', () => {
		expect(namesFromFileName('my_cool_song.ogg')).toEqual({ artist: null, title: 'my cool song' });
	});

	test('keeps a name that is only a number', () => {
		expect(namesFromFileName('2024.mp3').title).toBe('2024');
	});
});

describe('usableDuration', () => {
	test('rounds a real one and drops the rest', () => {
		expect(usableDuration(12.4)).toBe(12);
		expect(usableDuration(Number.POSITIVE_INFINITY)).toBe(0);
		expect(usableDuration(Number.NaN)).toBe(0);
		expect(usableDuration(null)).toBe(0);
	});
});
