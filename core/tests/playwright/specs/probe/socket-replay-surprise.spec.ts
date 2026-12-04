// ENC-API-001 (D-01, #1463): a surprise queued and taken out before it played never reaches another viewer through
// replay. The ring keeps deltas unredacted, and redacting the old `add` against today's queue (where the turn is
// gone) would name the song, so a replay that crosses it is answered with a snapshot built from today's queue.
import { test, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCore, type Core } from '../../world/core';
import { HELLO } from '../../world/frames';
import { seedDemoLibrary } from '../../world/seed';
import { startFakeWorker, type FakeWorker } from '../../world/workers';

let core: Core;
let worker: FakeWorker;
let mediaDir: string;

test.beforeAll(async () => {
	mediaDir = mkdtempSync(join(tmpdir(), 'enc-media-'));
	seedDemoLibrary(mediaDir);
	core = await startCore({ mediaDir });
	worker = await startFakeWorker({ baseURL: core.baseURL, mediaDir, core });
});

test.afterAll(async () => {
	await worker?.stop();
	await core?.stop();
	rmSync(mediaDir, { recursive: true, force: true });
});

type Frame = { t: string; epoch?: string; rev?: number };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(cookie?: string): Promise<{ ws: WebSocket; raw: string[] }> {
	const url = `${core.baseURL.replace(/^http/, 'ws')}/ws?role=phone`;
	const ws = new WebSocket(url, cookie ? { headers: { cookie } } : {});
	const raw: string[] = [];
	ws.on('message', (m) => raw.push(String(m)));
	await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
	return { ws, raw };
}

async function join_(name: string): Promise<{ id: string; cookie: string }> {
	const r = await fetch(`${core.baseURL}/api/join`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ displayName: name, color: '#e5484d' })
	});
	const body = (await r.json()) as { singer: { id: string } };
	return { id: body.singer.id, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0]! };
}

async function readyLocal(q: string, cookie: string): Promise<string> {
	for (let i = 0; i < 120; i++) {
		const b = (await (await fetch(`${core.baseURL}/api/search?q=${q}`)).json()) as Record<
			string,
			{ id: string; source: string }[]
		>;
		const hit = [...(b.ready ?? []), ...(b.processing ?? []), ...(b.results ?? [])].find((m) => m.source === 'local');
		if (hit) {
			await fetch(`${core.baseURL}/api/process`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', cookie },
				body: JSON.stringify({ mediaId: hit.id })
			});
			return hit.id;
		}
		await sleep(250);
	}
	throw new Error(`no local track for ${q}`);
}

const command = (op: object, id: string) => JSON.stringify({ type: 'queue:command', command: { clientOpId: id, op } });

test('a surprise taken out before it played is not named by a replay from before it', async () => {
	const maya = await join_('Maya');
	const mayaWs = await open(maya.cookie);
	mayaWs.ws.send(HELLO);
	const media = [await readyLocal('caroline', maya.cookie), await readyLocal('prayer', maya.cookie)];
	for (let i = 0; i < 240; i++) {
		const lib = (await (await fetch(`${core.baseURL}/api/library`)).json()) as {
			library: { id: string; instrumentalRef?: string }[];
		};
		if (media.every((id) => lib.library.some((x) => x.id === id && x.instrumentalRef))) break;
		await sleep(250);
	}
	const [onStage, secret] = media as [string, string];
	const entry = (id: string, mediaId: string, surprise?: true) => ({
		op: 'add',
		entry: { id, singerId: maya.id, mediaId, addedAt: Date.now(), status: 'queued', ...(surprise && { surprise }) }
	});
	// One song on stage, so the surprise waits in the line, hidden.
	mayaWs.ws.send(command(entry('e-stage', onStage), 'op-stage'));
	await sleep(600);

	// A guest's phone, up to date before the surprise.
	const guest = await open();
	guest.ws.send(HELLO);
	await sleep(400);
	const before = JSON.parse(guest.raw.find((f) => JSON.parse(f).t === 'snapshot')!) as Frame;
	guest.ws.close();

	mayaWs.ws.send(command(entry('e-secret', secret, true), 'op-secret'));
	await sleep(400);
	mayaWs.ws.send(command({ op: 'remove', id: 'e-secret' }, 'op-gone'));
	await sleep(400);

	// The guest comes back naming the rev from before the surprise.
	const back = await open();
	back.ws.send(JSON.stringify({ t: 'hello', epoch: before.epoch, rev: before.rev }));
	await sleep(600);
	back.ws.close();
	expect(back.raw.map((f) => (JSON.parse(f) as Frame).t)).toEqual(['snapshot']);
	expect(back.raw.join('\n'), 'the removed surprise is named').not.toContain(secret);
	// Non-vacuous: the song really was in the queue as Maya's own phone saw it.
	expect(mayaWs.raw.join('\n')).toContain(secret);
	mayaWs.ws.close();
});
