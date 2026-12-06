// A-21 About this box: the env-only settings as read, and never a secret's value.
import { afterEach, expect, test } from 'bun:test';
import { aboutOf } from '$lib/server/admin/about';

const KEYS = [
	'HOST',
	'PORT',
	'ENCORE_PUBLIC_ORIGIN',
	'ENCORE_MEDIA_MAX_GB',
	'ENCORE_ADMIN_TOKEN',
	'ENCORE_WORKER_TOKEN'
] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
afterEach(() => {
	for (const k of KEYS) {
		if (saved[k] === undefined) delete process.env[k];
		else process.env[k] = saved[k];
	}
});

test("server.ts's defaults when unset; no join address", () => {
	for (const k of KEYS) delete process.env[k];
	const a = aboutOf('0.1.0', false);
	expect(a.listens).toBe('0.0.0.0:3000');
	expect(a.join).toBeNull();
	expect(a.keyFixed).toBe(false);
	expect(a.capGb).toBeNull();
});

test('reads HOST, PORT, ENCORE_PUBLIC_ORIGIN and the cap; a fixed key is only "fixed", never its value', () => {
	process.env.HOST = '127.0.0.1';
	process.env.PORT = '8080';
	process.env.ENCORE_PUBLIC_ORIGIN = 'https://karaoke.example';
	process.env.ENCORE_MEDIA_MAX_GB = '150';
	process.env.ENCORE_ADMIN_TOKEN = 'admin-secret-1234';
	process.env.ENCORE_WORKER_TOKEN = 'worker-secret-5678';
	const a = aboutOf('0.1.0', true);
	expect(a).toMatchObject({ listens: '127.0.0.1:8080', join: 'https://karaoke.example', keyFixed: true, capGb: 150 });
	const all = JSON.stringify(a);
	expect(all).not.toContain('admin-secret');
	expect(all).not.toContain('worker-secret');
});
