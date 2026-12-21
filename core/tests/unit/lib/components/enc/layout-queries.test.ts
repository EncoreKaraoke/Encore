import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TABLET_QUERY, WIDE_QUERY, pointerOf, sizeOf } from '../../../../../src/lib/components/enc/layout-queries';

// 01 §4.5 layout store: the size class follows breakpoint.tablet and breakpoint.wide.
test('the queries use the breakpoint tokens', () => {
	const tokens = JSON.parse(readFileSync(resolve(import.meta.dir, '../../../../../design/tokens/tokens.json'), 'utf8'));
	expect(TABLET_QUERY).toBe(`(width > ${tokens.breakpoint.tablet.$value})`);
	expect(WIDE_QUERY).toBe(`(width >= ${tokens.breakpoint.wide.$value})`);
});

test('size and pointer map from the media query results', () => {
	expect(sizeOf(false, false)).toBe('phone');
	expect(sizeOf(true, false)).toBe('tablet');
	expect(sizeOf(true, true)).toBe('wide');
	expect(pointerOf(true)).toBe('coarse');
	expect(pointerOf(false)).toBe('fine');
});
