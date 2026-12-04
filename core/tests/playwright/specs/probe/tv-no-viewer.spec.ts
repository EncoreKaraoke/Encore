// #2320 (ENC-API-060 follow-up): a TV socket has no viewer. A /tv opened in a browser that also joined as a guest
// holds that guest's session cookie, but its snapshot, deltas and old-UI events are the room's, so the guest's own
// queued surprise never reaches the TV.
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(role: 'phone' | 'tv', cookie?: string): Promise<{ ws: WebSocket; raw: string[] }> {
	const url = `${core.baseURL.replace(/^http/, 'ws')}/ws?role=${role}`;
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

test('a TV socket holding a guest cookie never receives that guest’s unredacted surprise', async () => {
	const maya = await join_('Maya');
	const phone = await open('phone', maya.cookie);
	phone.ws.send(HELLO);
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
	// One song on stage, so the surprise waits in the line, hidden from everyone but Maya.
	phone.ws.send(command(entry('e-stage', onStage), 'op-stage'));
	await sleep(600);
	phone.ws.close();
	await sleep(300);

	// The same browser opens /tv: its socket carries Maya's cookie.
	const tv = await open('tv', maya.cookie);
	tv.ws.send(HELLO);
	await sleep(600);
	// Maya adds the surprise from a second phone; the TV hears it only as deltas and old-UI events.
	const phone2 = await open('phone', maya.cookie);
	phone2.ws.send(HELLO);
	await sleep(300);
	phone2.ws.send(command(entry('e-secret', secret, true), 'op-secret'));
	await sleep(800);
	phone2.ws.close();
	await sleep(400);
	tv.ws.close();

	const frames = tv.raw.map((f) => JSON.parse(f) as { t?: string });
	expect(
		frames.some((f) => f.t === 'delta'),
		'the TV heard the add'
	).toBe(true);
	expect(tv.raw.join('\n'), 'the TV is told the surprise').not.toContain(secret);
	// Non-vacuous: Maya's own phone saw the song in the line.
	expect(phone2.raw.join('\n')).toContain(secret);
});
