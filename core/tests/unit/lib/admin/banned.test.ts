import { describe, expect, test } from 'bun:test';
import type { Song } from '$lib/contract';
import { banEnd, markBanned, withLine } from '$lib/admin/banned';

describe('A-26 markBanned (#4905)', () => {
	const song = (id: string, title: string, artist: string) => ({ id, title, artist }) as Song;
	test('every take with the ban key reads Banned; another artist’s song of the name does not', () => {
		const hits = [
			song('a', 'Wonderwall', 'Oasis'),
			song('b', 'Wonderwall (Live)', 'Oasis'),
			song('c', 'Wonderwall', 'Ryan Adams')
		];
		expect(markBanned(hits, 'wonderwall|oasis').map(banEnd)).toEqual(['banned', 'banned', 'ban']);
	});
	test('the built-in key marks Built in', () => {
		expect(banEnd(markBanned([song('s', 'Sweet Caroline', 'Neil Diamond')], 'sweet caroline|neil diamond')[0]!)).toBe(
			'builtin'
		);
	});
});

describe('A-26 banEnd', () => {
	test('a free song gets Ban, a custom ban Banned, Sweet Caroline Built in', () => {
		expect(banEnd({})).toBe('ban');
		expect(banEnd({ banned: true, shame: 'custom' })).toBe('banned');
		expect(banEnd({ banned: true, shame: 'builtin' })).toBe('builtin');
	});
});

describe('A-26 withLine', () => {
	test('trims and appends', () => {
		expect(withLine(['a'], '  Not on my watch.  ')).toEqual(['a', 'Not on my watch.']);
	});
	test('empty or a duplicate sends nothing', () => {
		expect(withLine(['a'], '   ')).toBeNull();
		expect(withLine(['a'], ' a ')).toBeNull();
	});
});
