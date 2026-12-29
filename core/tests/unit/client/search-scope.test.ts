// ENC-NGSR-001: Search's scopes (a crate, a keyword, Sung before) in the URL, a query narrowing a scope's songs, and
// the Keywords order.
import { describe, expect, test } from 'bun:test';
import {
	ARTISTS_MAX,
	KEYWORDS_MAX,
	artistsOf,
	inScope,
	keywordsOf,
	scopeOf,
	withScope
} from '$lib/client/search/scope';
import type { Song } from '$lib/contract';

const song = (id: string, title: string, artist: string): Song => ({
	id,
	title,
	artist,
	durationSec: 200,
	state: 'ready',
	duet: false,
	hasGuide: false,
	signColour: 'pink'
});

describe('scopeOf and withScope', () => {
	test('one scope at a time: a crate wins over a tag, a tag over Sung before', () => {
		expect(scopeOf(new URLSearchParams('crate=c1&tag=80s&sung=1'))).toEqual({ kind: 'crate', id: 'c1' });
		expect(scopeOf(new URLSearchParams('tag=%2080s%20&sung=1'))).toEqual({ kind: 'tag', tag: '80s' });
		expect(scopeOf(new URLSearchParams('sung=1'))).toEqual({ kind: 'sung' });
		expect(scopeOf(new URLSearchParams('q=abba&tag=&sung=0'))).toBeNull();
	});
	test('writing a scope drops the others and keeps the query', () => {
		const url = new URL('http://x/search?q=abba&crate=c1&sung=1');
		expect(withScope(url, { kind: 'tag', tag: '80s' }).search).toBe('?q=abba&tag=80s');
		expect(withScope(url, null).search).toBe('?q=abba');
		expect(scopeOf(withScope(url, { kind: 'sung' }).searchParams)).toEqual({ kind: 'sung' });
	});
});

describe('inScope', () => {
	const songs = [song('a', 'Dancing Queen', 'ABBA'), song('b', 'Shallow', 'Lady Gaga'), song('c', 'Mamma Mia', 'ABBA')];
	test('a query keeps the songs whose title or artist holds it, case aside', () => {
		expect(inScope(songs, ' abba ').map((s) => s.id)).toEqual(['a', 'c']);
		expect(inScope(songs, 'SHALL').map((s) => s.id)).toEqual(['b']);
		expect(inScope(songs, 'zzz')).toEqual([]);
	});
	test('no query keeps them all, in order', () => {
		expect(inScope(songs, '').map((s) => s.id)).toEqual(['a', 'b', 'c']);
	});
});

describe('keywordsOf', () => {
	test('most songs first, then A to Z, at most KEYWORDS_MAX', () => {
		const facets = [
			{ tag: 'rock', count: 3 },
			{ tag: '80s', count: 9 },
			{ tag: 'acoustic', count: 3 },
			...Array.from({ length: KEYWORDS_MAX }, (_, i) => ({ tag: `t${i}`, count: 1 }))
		];
		const got = keywordsOf(facets);
		expect(got.slice(0, 3)).toEqual(['80s', 'acoustic', 'rock']);
		expect(got).toHaveLength(KEYWORDS_MAX);
	});
});

describe('artistsOf', () => {
	test('counts each artist once trimmed, skips blanks, most songs first then A to Z, at most ARTISTS_MAX', () => {
		const names = ['ABBA', ' ABBA ', 'Queen', '', '  ', 'Blondie', 'Queen', 'ABBA'];
		names.push(...Array.from({ length: ARTISTS_MAX }, (_, i) => `z${i}`));
		const got = artistsOf(names);
		expect(got.slice(0, 4)).toEqual([
			{ name: 'ABBA', count: 3 },
			{ name: 'Queen', count: 2 },
			{ name: 'Blondie', count: 1 },
			{ name: 'z0', count: 1 }
		]);
		expect(got).toHaveLength(ARTISTS_MAX);
	});

	test('#6286: case aside one artist, in its most common spelling; a tie keeps the first seen', () => {
		expect(artistsOf(['Abba', 'ABBA', 'ABBA', 'queen', 'Queen'])).toEqual([
			{ name: 'ABBA', count: 3 },
			{ name: 'queen', count: 2 }
		]);
	});
});
