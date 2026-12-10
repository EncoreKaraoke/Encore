// ENC-API-001 (D-01, API-04) over a built core: a hello naming the current epoch and a rev within the ring gets only
// the deltas it missed, in order, and no snapshot; a hello naming another run's epoch gets a whole snapshot.
import { test, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCore, type Core } from '../../world/core';
import { HELLO } from '../../world/frames';
import { joinOverHttp } from '../../world/join';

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
	const anaJoin = await joinOverHttp(core.baseURL, 'Ana');
	const ana = anaJoin.id;
	const phone = await open(anaJoin.cookie);
	phone.ws.send(HELLO);
	await sleep(400);

	const back = await hello({ t: 'hello', epoch, rev });
	expect(
		back.filter((f) => f.t === 'snapshot'),
		'a snapshot for a client the ring can catch up'
	).toEqual([]);
	// The missed revs come in one frame (#5205).
	const deltas = back.filter((f) => f.t === 'delta');
	expect(deltas).toHaveLength(1);
	expect(deltas[0]).toMatchObject({ epoch, from: rev + 1 });
	expect(deltas[0]!.rev).toBeGreaterThanOrEqual(rev + 1);
	// The roster change as a D-01 delta, and nothing else riding along (the old stores' `legacy` went with #2177).
	const joined = deltas.flatMap((f) => f.d ?? []).filter((e) => e.type === 'person.upsert');
	expect(joined.at(-1)?.person).toMatchObject({ singerId: ana, here: true });
	expect(deltas.filter((f) => 'legacy' in f)).toEqual([]);
	// The replay ends with this socket's own `me`.
	expect(deltas.at(-1)!.d!.at(-1)?.type).toBe('me.patch');

	// Up to date: an empty delta at its rev. Another run's epoch: one whole snapshot.
	const now = deltas.at(-1)!.rev!;
	expect(await hello({ t: 'hello', epoch, rev: now })).toEqual([{ t: 'delta', epoch, from: now, rev: now, d: [] }]);
	expect((await hello({ t: 'hello', epoch: 'a-previous-run', rev: now })).map((f) => f.t)).toEqual(['snapshot']);
	phone.ws.close();
});
