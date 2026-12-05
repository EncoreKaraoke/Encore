// A-07's masked worker token: only its last 4 characters ever leave core (the admin snapshot's `box.workerTokenTail`).
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workerTokenTail } from '$lib/server/jobs/worker-token';

const TOKEN = 'abcdefghijklmnopqrstuvwxyz0123456789XYZW';
let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'enc-token-tail-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('a set ENCORE_WORKER_TOKEN gives its last 4 characters, and never the token', () => {
	const tail = workerTokenTail({ ENCORE_WORKER_TOKEN: `  ${TOKEN}  `, ENCORE_WORKER_TOKEN_FILE: join(dir, 'none') });
	expect(tail).toBe('XYZW');
	expect(tail).not.toContain(TOKEN.slice(0, 8));
});

test("with no env token it reads core's file the gate reads, and makes none", () => {
	const file = join(dir, 'worker-token');
	expect(workerTokenTail({ ENCORE_WORKER_TOKEN_FILE: file })).toBeNull();
	expect(existsSync(file)).toBe(false);
	writeFileSync(file, `${TOKEN}\n`);
	expect(workerTokenTail({ ENCORE_WORKER_TOKEN_FILE: file })).toBe('XYZW');
});

test('a token too short for the gate has no tail to show', () => {
	expect(
		workerTokenTail({ ENCORE_WORKER_TOKEN: 'short-token', ENCORE_WORKER_TOKEN_FILE: join(dir, 'none') })
	).toBeNull();
});
