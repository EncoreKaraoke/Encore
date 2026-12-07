// G-01, S-11: a served fixture room's join reads, for a phone not in yet.
import { afterAll, afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RequestEvent } from '@sveltejs/kit';
import type { ApiError, ApiOk } from '$lib/contract';
import type { JoinPreview } from '$lib/contract/join';
import { buildFixture } from '$lib/server/dev/fixtures';
import { answerJoin } from '$lib/server/dev/fixture-join';
import { handleFixture } from '$lib/server/dev/fixture-route';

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

test("G-01: the room's own code previews the room, without the phone joining (Sam), as the prototype's", async () => {
	const res = answerJoin(room(), 'GET', url('/api/join/pine42'));
	const p = ((await res!.json()) as ApiOk<JoinPreview>).data;
	expect(p).toMatchObject({ party: "Alex's living room", here: 7, now: { firstName: 'Theo' }, full: false, cap: 20 });
	expect(p.names).not.toContain('Sam');
	expect(p.taken[2]).toBeUndefined();
	// A join goes on to the real route; so does any other code.
	expect(answerJoin(room(), 'POST', url('/api/join'))).toBeNull();
	expect(answerJoin(room(), 'GET', url('/api/join/ABCD12'))).toBeNull();
});

function event(path: string, opts: { method?: string; body?: unknown; from?: string; host?: string } = {}) {
	const url = new URL(`http://${opts.host ?? '127.0.0.1:5173'}${path}`);
	const body = opts.body === undefined ? {} : { body: JSON.stringify(opts.body) };
	const request = new Request(url, { method: opts.method ?? 'GET', ...body });
	const cookies = { get: () => undefined, set: () => undefined };
	return { url, request, params: {}, getClientAddress: () => opts.from ?? '127.0.0.1', cookies, locals: {} };
}
const door = (e: ReturnType<typeof event>) => handleFixture(e as unknown as RequestEvent);

test('the door answers the join only for a fixture build on loopback: off, LAN and rebinding pass it on', async () => {
	process.env.ENCORE_FIXTURES = '1';
	expect((await door(event('/api/dev/fixture', { method: 'POST', body: { at: 'arrive' } })))?.status).toBe(200);
	expect((await door(event('/api/join/PINE42')))?.status).toBe(200);
	for (const from of ['192.168.1.20', '::ffff:10.0.0.5'])
		expect(await door(event('/api/join/PINE42', { from }))).toBeNull();
	expect(await door(event('/api/join/PINE42', { host: 'rebind.example:5173' }))).toBeNull();
	delete process.env.ENCORE_FIXTURES;
	expect(await door(event('/api/join/PINE42'))).toBeNull();
});

test('S-11: `join-full` says full and refuses the join with 409 room_full and the cap', async () => {
	const full = room(['join-full']);
	expect(((await answerJoin(full, 'GET', url('/api/join/PINE42'))!.json()) as ApiOk<JoinPreview>).data.full).toBe(true);
	const res = answerJoin(full, 'POST', url('/api/join'))!;
	expect(res.status).toBe(409);
	expect((await res.json()) as ApiError).toEqual({
		ok: false,
		code: 'room_full',
		retryable: true,
		detail: { cap: '20' }
	});
});

test("G-01: `join-ended` answers the room's preview with 410 room_ended, so the page shows Ended", async () => {
	const res = answerJoin(room(['join-ended']), 'GET', url('/api/join/PINE42'))!;
	expect(res.status).toBe(410);
	expect((await res.json()) as ApiError).toEqual({ ok: false, code: 'room_ended', retryable: false });
});
