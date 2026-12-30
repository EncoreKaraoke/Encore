// #6104: the lists token. A set ENCORE_LISTS_TOKEN wins, and a short or invisible one stops the service; otherwise
// one is made once, 0600, and read back on every boot after.
import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LISTS_TOKEN_MIN, presents, resolveToken, tokenFile } from '../src/token';

const dir = () => mkdtempSync(join(tmpdir(), 'lists-token-'));

test('a set token wins; a short or invisible one refuses to start', () => {
	const good = 'x'.repeat(LISTS_TOKEN_MIN);
	expect(resolveToken({ ENCORE_LISTS_TOKEN: ` ${good}\n`, ENCORE_LISTS_DATA: join(dir(), 'data') })).toEqual({
		token: good,
		note: null
	});
	expect(() => resolveToken({ ENCORE_LISTS_TOKEN: 'x'.repeat(LISTS_TOKEN_MIN - 1) })).toThrow(/at least 24/);
	expect(() => resolveToken({ ENCORE_LISTS_TOKEN: '\u200b\u200b' })).toThrow(/0 characters/);
});

test('with none set, one is made in auth/ beside the data dir, 0600, and the same one is read back', () => {
	const env = { ENCORE_LISTS_DATA: join(dir(), 'data') };
	const made = resolveToken(env);
	const file = tokenFile(env);
	expect(file.endsWith('/auth/lists-token')).toBe(true);
	expect(made.note).toBe(`lists token: made ${file}`);
	expect(made.note).not.toContain(made.token);
	expect(made.token.length).toBeGreaterThanOrEqual(LISTS_TOKEN_MIN);
	expect(statSync(file).mode & 0o777).toBe(0o600);
	expect(resolveToken(env).token).toBe(made.token);
	// A hand edit that left it short is replaced, not used.
	writeFileSync(file, 'short\n');
	const again = resolveToken(env);
	expect(again.token).not.toBe('short');
	expect(readFileSync(file, 'utf8').trim()).toBe(again.token);
});

test('only an exact Bearer header presents it', () => {
	const t = 'y'.repeat(32);
	const h = (v?: string) => new Headers(v === undefined ? {} : { authorization: v });
	expect(presents(h(`Bearer ${t}`), t)).toBe(true);
	expect(presents(h(`bearer  ${t}`), t)).toBe(true);
	for (const v of [undefined, '', t, `Bearer ${t}x`, `Bearer ${t.slice(1)}`, `Token ${t}`])
		expect(presents(h(v), t)).toBe(false);
});
