// S-02 Error page, the parts that run without a browser: `handleError`'s one log line and what the page is told
// (S-02-AT-11), and the fixture door's `?state=error`, which makes the page's `load` fail (01 §7.1).
import { afterAll, afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RequestEvent } from '@sveltejs/kit';
import { reportError } from '$lib/error-report';
import { handleFixture } from '$lib/server/dev/fixture-route';
import { failOnFixtureFault } from '$lib/server/fixture-fault';

test('S-02-AT-11: one log line under a request id; the page is told the id and nothing of the failure', () => {
	const lines: string[] = [];
	const error = new TypeError('cannot read x of undefined');
	error.stack = 'TypeError: cannot read x of undefined\n    at load (/srv/encore/src/routes/+page.ts:12:3)';
	const told = reportError(
		error,
		{ route: '/(client)/you', status: 500 },
		(l) => lines.push(l),
		() => 'req-1'
	);
	expect(told).toEqual({ message: 'internal', requestId: 'req-1' });
	expect(lines).toEqual(['error requestId=req-1 route=/(client)/you status=500 TypeError: cannot read x of undefined']);
	expect(lines[0]).not.toContain('/srv/encore');
	expect(JSON.stringify(told)).not.toMatch(/TypeError|undefined|\.ts/);
});

test('a thrown non-Error is logged on one line too', () => {
	const lines: string[] = [];
	reportError(
		'line one\nline two',
		{ route: '/', status: 500 },
		(l) => lines.push(l),
		() => 'req-2'
	);
	expect(lines).toEqual(['error requestId=req-2 route=/ status=500 line one']);
});

// The door reads DATA_DIR through getApp(), so a temp one, never the checkout's ./data.
const dataDirBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-s02-'));
process.env.DATA_DIR = dataDir;
(await import('../server/own-app')).ownApp();
const fixturesBefore = process.env.ENCORE_FIXTURES;
afterEach(() => {
	if (fixturesBefore === undefined) delete process.env.ENCORE_FIXTURES;
	else process.env.ENCORE_FIXTURES = fixturesBefore;
});
afterAll(() => {
	if (dataDirBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = dataDirBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

function page(path: string) {
	const url = new URL(`http://127.0.0.1:5173${path}`);
	const locals = {};
	const event = {
		url,
		request: new Request(url),
		getClientAddress: () => '127.0.0.1',
		locals
	} as unknown as RequestEvent;
	return { event, locals };
}
const fails = (locals: object) => {
	try {
		failOnFixtureFault(locals);
		return null;
	} catch (e) {
		return (e as { status?: number }).status ?? 'threw';
	}
};

test('?state=error, with or without ?at=, makes the page load fail with a 500; other states do not', async () => {
	process.env.ENCORE_FIXTURES = '1';
	for (const path of ['/?at=theo&state=error', '/join/PINE42?state=error']) {
		const { event, locals } = page(path);
		expect(await handleFixture(event)).toBeNull();
		expect(fails(locals), path).toBe(500);
	}
	const { event, locals } = page('/?at=theo&state=paused');
	expect(await handleFixture(event)).toBeNull();
	expect(fails(locals)).toBeNull();
});

test('without the fixture door on, ?state=error fails nothing', async () => {
	delete process.env.ENCORE_FIXTURES;
	const { event, locals } = page('/?at=theo&state=error');
	expect(await handleFixture(event)).toBeNull();
	expect(fails(locals)).toBeNull();
});
