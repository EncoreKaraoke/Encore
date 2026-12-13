// #4893 (00-shell §1, §7): the admin layout's load carries the AdminSnapshot seed on a signed-in page load, and none
// signed out or on a client navigation, on the real app over a temp data folder.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const saved = { data: process.env.DATA_DIR, media: process.env.MEDIA_DIR };
const root = mkdtempSync(join(tmpdir(), 'enc-4893-seed-'));
process.env.DATA_DIR = join(root, 'data');
process.env.MEDIA_DIR = join(root, 'media');

const { getApp } = await import('$lib/server/app');
const { ADMIN_COOKIE } = await import('$lib/server/host-key');
const { load } = await import('$routes/admin/+layout.server');
const { routeEvent } = await import('../../server/http/route-event');
const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';

// The app is a process-wide singleton: build this file's own over the temp folder and put the earlier one back after.
const g = globalThis as Record<PropertyKey, unknown>;
const before = g[APP_KEY];
delete g[APP_KEY];
const app = getApp();

afterAll(() => {
	if (before === undefined) delete g[APP_KEY];
	else g[APP_KEY] = before;
	for (const [key, value] of [
		['DATA_DIR', saved.data],
		['MEDIA_DIR', saved.media]
	] as const)
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	rmSync(root, { recursive: true, force: true });
});

function event(path: string, token: string | undefined, isDataRequest = false) {
	const url = new URL(path, ORIGIN);
	const values: Record<string, string> = token ? { [ADMIN_COOKIE]: token } : {};
	const cookie = token ? `${ADMIN_COOKIE}=${token}` : '';
	return routeEvent({
		url,
		isDataRequest,
		cookies: { get: (n: string) => values[n] },
		request: new Request(url, { headers: cookie ? { cookie } : {} })
	}) as never;
}
type Data = { admin: { signedIn: boolean; seed: { workers: unknown[]; session: unknown } | null } };
const run = async (e: never) => (await load(e)) as unknown as Data;

test("#4893, #4992: signed in, a page load and a client navigation (sign-in's) carry the snapshot", async () => {
	const token = app.hostKey.open(app.now());
	const page = await run(event('/admin', token));
	expect(page.admin.signedIn).toBe(true);
	expect(page.admin.seed).not.toBeNull();
	expect(page.admin.seed!.workers).toEqual([]);
	expect(page.admin.seed!.session).toMatchObject({ via: 'key' });
	expect((await run(event('/admin', token, true))).admin.seed).not.toBeNull();
});

test('#4893: signed out, a door carries no seed', async () => {
	expect(await run(event('/admin/sign-in', undefined))).toEqual({ admin: { signedIn: false, seed: null } });
});
