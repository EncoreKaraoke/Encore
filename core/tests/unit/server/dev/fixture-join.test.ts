// G-01, S-11: a served fixture room's join reads, for a phone not in yet.
import { afterAll, afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RequestEvent } from '@sveltejs/kit';
import type { ApiError } from '$lib/contract';
import type { JoinPreview } from '$lib/contract/join';
import { buildFixture } from '$lib/server/dev/fixtures';
import { answerJoin, fixtureJoinRead } from '$lib/server/dev/fixture-join';
import { fixtureRead, handleFixture } from '$lib/server/dev/fixture-route';
import type { Read, ReadEvent } from '$lib/server/reads/result';
import { routeEvent } from '../http/route-event';

const dataDirBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-join-'));
process.env.DATA_DIR = dataDir;
const env = process.env.ENCORE_FIXTURES;
afterEach(() => {
	if (env === undefined) delete process.env.ENCORE_FIXTURES;
	else process.env.ENCORE_FIXTURES = env;
});
afterAll(() => {
	if (dataDirBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = dataDirBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

const NOW = Date.parse('2026-12-05T22:00:00Z');
const room = (states: ('join-full' | 'join-ended')[] = []) =>
	buildFixture({ at: 'arrive', states, overrides: {} }, NOW);
const url = (path: string) => new URL(`http://127.0.0.1${path}`);
const data = (r: Read<JoinPreview> | null) => (r?.ok ? r.data : null);

test("G-01: the room's own code previews the room, without the phone joining (Sam), as the prototype's", () => {
	const p = data(fixtureJoinRead(room(), 'pine42'))!;
	expect(p).toMatchObject({ party: "Alex's living room", here: 7, now: { firstName: 'Theo' }, full: false, cap: 20 });
	expect(p.names).not.toContain('Sam');
	expect(p.taken[2]).toBeUndefined();
	// A join goes on to the real route; so does any other code.
	expect(answerJoin(room(), 'POST', url('/api/join'))).toBeNull();
	expect(fixtureJoinRead(room(), 'ABCD12')).toBeNull();
});

function event(path: string, opts: { method?: string; body?: unknown; from?: string; host?: string } = {}) {
	const url = new URL(`http://${opts.host ?? '127.0.0.1:5173'}${path}`);
	const body = opts.body === undefined ? {} : { body: JSON.stringify(opts.body) };
	const request = new Request(url, { method: opts.method ?? 'GET', ...body });
	const cookies = { get: () => undefined, set: () => undefined };
	return { url, request, params: {}, getClientAddress: () => opts.from ?? '127.0.0.1', cookies, locals: {} };
}
const door = (e: ReturnType<typeof event>) => handleFixture(routeEvent(e) as unknown as RequestEvent);
const preview = (e: ReturnType<typeof event>) =>
	fixtureRead(routeEvent(e) as unknown as ReadEvent, { kind: 'join', code: 'PINE42' });

test('the preview is read from the fixture only for a fixture build on loopback: off, LAN and rebinding pass it on', async () => {
	process.env.ENCORE_FIXTURES = '1';
	expect((await door(event('/api/dev/fixture', { method: 'POST', body: { at: 'arrive' } })))?.status).toBe(200);
	expect(preview(event('/api/join/PINE42'))?.ok).toBe(true);
	for (const from of ['192.168.1.20', '::ffff:10.0.0.5'])
		expect(preview(event('/api/join/PINE42', { from }))).toBeNull();
	expect(preview(event('/api/join/PINE42', { host: 'rebind.example:5173' }))).toBeNull();
	delete process.env.ENCORE_FIXTURES;
	expect(preview(event('/api/join/PINE42'))).toBeNull();
});

test('S-11: `join-full` says full and refuses the join with 409 room_full and the cap', async () => {
	const full = room(['join-full']);
	expect(data(fixtureJoinRead(full, 'PINE42'))!.full).toBe(true);
	const res = answerJoin(full, 'POST', url('/api/join'))!;
	expect(res.status).toBe(409);
	expect((await res.json()) as ApiError).toEqual({
		ok: false,
		code: 'room_full',
		retryable: true,
		detail: { cap: '20' }
	});
});

test("G-01: `join-ended` answers the room's preview with 410 room_ended, so the page shows Ended", () => {
	expect(fixtureJoinRead(room(['join-ended']), 'PINE42')).toEqual({ ok: false, status: 410, code: 'room_ended' });
});
