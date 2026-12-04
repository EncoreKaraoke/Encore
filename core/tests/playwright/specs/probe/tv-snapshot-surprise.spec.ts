// ENC-API-060 (03 D-21, #1463): a /tv opened in a browser that also joined as a guest is the room's screen, not that
// guest's phone, so its TvSnapshot never names the guest's own queued surprise.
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

type Frame = { t: string; room?: Record<string, unknown> };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(role: string, cookie?: string): Promise<{ ws: WebSocket; frames: Frame[] }> {
	const url = `${core.baseURL.replace(/^http/, 'ws')}/ws?role=${role}`;
	const ws = new WebSocket(url, cookie ? { headers: { cookie } } : {});
	const frames: Frame[] = [];
	ws.on('message', (m) => frames.push(JSON.parse(String(m))));
	await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
	return { ws, frames };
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
const snapshotOf = (frames: Frame[]) => frames.find((f) => f.t === 'snapshot');

test("a TV holding a guest's cookie shows that guest's surprise as the stub, not the song", async () => {
	const maya = await join_('Maya');
	const phone = await open('phone', maya.cookie);
	phone.ws.send(HELLO);
	const media = [await readyLocal('caroline', maya.cookie), await readyLocal('prayer', maya.cookie)];
	await expect
		.poll(
			async () => {
				const lib = (await (await fetch(`${core.baseURL}/api/library`)).json()) as {
					library: { id: string; instrumentalRef?: string }[];
				};
				return media.every((id) => lib.library.some((x) => x.id === id && x.instrumentalRef));
			},
			{ timeout: 60_000 }
		)
		.toBe(true);
	const [onStage, secret] = media as [string, string];
	const entry = (id: string, mediaId: string, surprise?: true) => ({
		op: 'add',
		entry: { id, singerId: maya.id, mediaId, addedAt: Date.now(), status: 'queued', ...(surprise && { surprise }) }
	});
	phone.ws.send(command(entry('e-stage', onStage), 'op-stage'));
	phone.ws.send(command(entry('e-secret', secret, true), 'op-secret'));
	await sleep(600);

	// The same browser opens /tv: the socket carries Maya's session cookie.
	const tv = await open('tv', maya.cookie);
	tv.ws.send(HELLO);
	await expect.poll(() => !!snapshotOf(tv.frames), { timeout: 5_000 }).toBe(true);
	tv.ws.close();
	const room = JSON.stringify(snapshotOf(tv.frames)!.room);
	expect(room, "the TV's snapshot names Maya's surprise").not.toContain(secret);
	// The surprise's turn is on the TV, as its stub.
	expect(room).toContain('e-secret');

	// Non-vacuous: Maya's own phone sees the real song.
	phone.ws.send(HELLO);
	await expect.poll(() => JSON.stringify(phone.frames).includes(secret), { timeout: 5_000 }).toBe(true);
	phone.ws.close();
});
