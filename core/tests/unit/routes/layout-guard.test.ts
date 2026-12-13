// CLN-001, AR-31: both phone layouts run the route guard on every load, so a page asked for before joining goes to
// Join, carrying where it was going. Through the real loads, on an app over a temp DATA_DIR.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-layout-guard-'));
process.env.DATA_DIR = dataDir;
(await import('../server/own-app')).ownApp();
const { getApp } = await import('$lib/server/app');
const { load: clientLoad } = await import('$routes/(client)/+layout.server');
const { load: momentLoad } = await import('$routes/(moment)/+layout.server');
const { routeEvent } = await import('../server/http/route-event');
getApp();
afterAll(() => {
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

/** A guest with no session cookie asking for `path`; the redirect the load throws or what it returned, and the
 *  headers it set. */
function visit(load: (e: never) => unknown, path: string) {
	const url = new URL(path, 'http://127.0.0.1');
	const headers: Record<string, string> = {};
	const setHeaders = (h: Record<string, string>) => Object.assign(headers, h);
	try {
		const event = routeEvent({ url, cookies: { get: () => undefined }, setHeaders });
		return { returned: load(event as never), headers };
	} catch (thrown) {
		return { thrown: thrown as { status?: number; location?: string }, headers };
	}
}

test('a guest who has not joined is sent to Join from a phone page, keeping where they were going', () => {
	expect(visit(clientLoad as never, '/line').thrown).toMatchObject({ status: 303, location: '/join?next=%2Fline' });
});

test('a guest who has not joined is sent to Join from a full-screen moment too', () => {
	expect(visit(momentLoad as never, '/turn').thrown).toMatchObject({ status: 303 });
	expect(visit(momentLoad as never, '/turn').thrown?.location).toStartWith('/join');
});

test("a moment's page is never cached, so Back onto it asks the guard again (QA-11)", () => {
	expect(visit(momentLoad as never, '/join').headers).toEqual({ 'cache-control': 'private, no-store' });
});
