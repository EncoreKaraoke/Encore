// #3906: the host and join-address checks read the app singleton without building it, and public-origin.ts no longer
// imports app.ts (the cycle app.ts → checks/service → checks/facts → public-origin → app.ts).
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_KEY, peekApp } from '$lib/server/app-key';
import { declaredOrigins } from '$lib/server/public-origin';

const g = globalThis as Record<PropertyKey, unknown>;
let before: unknown;
let env: string | undefined;
beforeEach(() => {
	before = g[APP_KEY];
	env = process.env.ENCORE_PUBLIC_ORIGIN;
	delete g[APP_KEY];
	delete process.env.ENCORE_PUBLIC_ORIGIN;
});
afterEach(() => {
	if (before === undefined) delete g[APP_KEY];
	else g[APP_KEY] = before;
	if (env === undefined) delete process.env.ENCORE_PUBLIC_ORIGIN;
	else process.env.ENCORE_PUBLIC_ORIGIN = env;
});

test('with no app, the declared addresses are read without building one', () => {
	expect(declaredOrigins()).toEqual([]);
	expect(peekApp()).toBeUndefined();
	expect(g[APP_KEY]).toBeUndefined();
});

test("a built app's saved join address is read through the slot", () => {
	g[APP_KEY] = { settings: { getGlobal: () => ({ joinOrigin: 'http://karaoke.local:5173' }) } };
	process.env.ENCORE_PUBLIC_ORIGIN = 'https://party.example';
	expect(declaredOrigins()).toEqual(['http://karaoke.local:5173', 'https://party.example']);
});

test('a malformed ENCORE_PUBLIC_ORIGIN is warned about once per value, not on every request', () => {
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		process.env.ENCORE_PUBLIC_ORIGIN = 'ftp://once.example';
		expect([declaredOrigins(), declaredOrigins(), declaredOrigins()]).toEqual([[], [], []]);
		expect(warn).toHaveBeenCalledTimes(1);
		process.env.ENCORE_PUBLIC_ORIGIN = 'ftp://twice.example';
		declaredOrigins();
		expect(warn).toHaveBeenCalledTimes(2);
	} finally {
		warn.mockRestore();
	}
});

test('public-origin.ts has no value import of app.ts', () => {
	const src = readFileSync(join(import.meta.dir, '../../../src/lib/server/public-origin.ts'), 'utf8');
	expect(src).not.toMatch(/^import (?!type )[^;]*from '\.\/app';/m);
});
