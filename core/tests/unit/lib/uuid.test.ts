// A phone on the LAN reaches the box over plain http, where crypto.randomUUID doesn't exist, so a join crashed with
// "crypto.randomUUID is not a function". Every non-server file takes ids from $lib/uuid, which falls back to
// getRandomValues. e2e runs on localhost (a secure context), so only these tests see the http case.
import { afterEach, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { at } from '$test';
import { uuid } from '$lib/uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const real = crypto.randomUUID;
afterEach(() => void Object.defineProperty(crypto, 'randomUUID', { value: real, configurable: true, writable: true }));

test('outside a secure context (no randomUUID) uuid() still gives distinct v4 UUIDs', () => {
	Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true, writable: true });
	expect(typeof crypto.randomUUID).toBe('undefined');
	const ids = Array.from({ length: 50 }, uuid);
	for (const id of ids) expect(id).toMatch(V4);
	expect(new Set(ids).size).toBe(ids.length);
});

test('in a secure context uuid() is randomUUID', () => {
	Object.defineProperty(crypto, 'randomUUID', { value: () => 'from-randomUUID', configurable: true, writable: true });
	expect(uuid()).toBe('from-randomUUID');
});

test('guard: no client or shared file calls crypto.randomUUID itself (server code under lib/server keeps it)', () => {
	const src = at('src');
	const offenders: string[] = [];
	const walk = (dir: string): void => {
		for (const e of readdirSync(dir, { withFileTypes: true })) {
			const p = join(dir, e.name);
			const rel = relative(src, p);
			if (e.isDirectory()) {
				if (rel !== join('lib', 'server')) walk(p);
			} else if (
				/\.(ts|js|svelte)$/.test(e.name) &&
				!/(^\+|\.)server\.(ts|js)$/.test(e.name) &&
				rel !== join('lib', 'uuid.ts')
			)
				if (readFileSync(p, 'utf8').includes('crypto.randomUUID')) offenders.push(rel);
		}
	};
	walk(src);
	expect(offenders, 'use uuid() from $lib/uuid').toEqual([]);
});
