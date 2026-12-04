// ENC-API-001 (D-01, API-04) over a built core: a hello naming the current epoch and a rev within the ring gets only
// the deltas it missed, in order, and no snapshot; a hello naming another run's epoch gets a whole snapshot.
import { test, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCore, type Core } from '../../world/core';
import { HELLO } from '../../world/frames';

let core: Core;
let mediaDir: string;

test.beforeAll(async () => {
	mediaDir = mkdtempSync(join(tmpdir(), 'enc-media-'));
	core = await startCore({ mediaDir });
});

test.afterAll(async () => {
	await core?.stop();
	rmSync(mediaDir, { recursive: true, force: true });
});

type Frame = {
	t: string;
	epoch?: string;
	from?: number;
	rev?: number;
	d?: { type: string; person?: { singerId: string; here: boolean } }[];
	legacy?: { type: string; online?: string[] }[];
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(cookie?: string): Promise<{ ws: WebSocket; frames: Frame[] }> {
	const ws = new WebSocket(
		`${core.baseURL.replace(/^http/, 'ws')}/ws?role=phone`,
		cookie ? { headers: { cookie } } : {}
	);
	const frames: Frame[] = [];
	ws.on('message', (m) => frames.push(JSON.parse(String(m))));
	await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
	return { ws, frames };
}

async function hello(frame: object): Promise<Frame[]> {
	const s = await open();
	s.ws.send(JSON.stringify(frame));
	await sleep(400);
	s.ws.close();
	return s.frames;
}

test('a reconnect at the current epoch gets only the missed deltas; another epoch gets a snapshot', async () => {
	const first = (await hello(JSON.parse(HELLO))).find((f) => f.t === 'snapshot');
	expect(first?.epoch).toBeTruthy();
	const { epoch, rev } = first as { epoch: string; rev: number };

	// While that client is away, Ana joins and her phone connects: the roster moves, which is a delta.
	const r = await fetch(`${core.baseURL}/api/join`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ displayName: 'Ana', color: '#e5484d' })
	});
	const ana = ((await r.json()) as { singer: { id: string } }).singer.id;
	const phone = await open((r.headers.get('set-cookie') ?? '').split(';')[0]);
	phone.ws.send(HELLO);
	await sleep(400);

	const back = await hello({ t: 'hello', epoch, rev });
	expect(
		back.filter((f) => f.t === 'snapshot'),
		'a snapshot for a client the ring can catch up'
	).toEqual([]);
	const deltas = back.filter((f) => f.t === 'delta');
	expect(deltas.length).toBeGreaterThan(0);
	expect(deltas.map((f) => f.from)).toEqual(deltas.map((_, i) => rev + 1 + i));
	expect(deltas.every((f) => f.epoch === epoch && f.from === f.rev)).toBe(true);
	// The roster change as a D-01 delta, and as today's event riding along for the old stores (DL-BLD-38).
	const joined = deltas.flatMap((f) => f.d ?? []).filter((e) => e.type === 'person.upsert');
	expect(joined.at(-1)?.person).toMatchObject({ singerId: ana, here: true });
	const presence = deltas.flatMap((f) => f.legacy ?? []).filter((e) => e.type === 'singer:presence');
	expect(presence.at(-1)?.online).toContain(ana);
	// The replay ends with this socket's own `me`.
	expect(deltas.at(-1)!.d!.at(-1)?.type).toBe('me.patch');

	// Up to date: nothing. Another run's epoch: one whole snapshot.
	const now = deltas.at(-1)!.rev!;
	expect(await hello({ t: 'hello', epoch, rev: now })).toEqual([]);
	expect((await hello({ t: 'hello', epoch: 'a-previous-run', rev: now })).map((f) => f.t)).toEqual(['snapshot']);
	phone.ws.close();
});
