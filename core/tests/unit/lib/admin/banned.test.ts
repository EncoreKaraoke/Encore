import { describe, expect, test } from 'bun:test';
import { banEnd, withLine } from '$lib/admin/banned';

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
