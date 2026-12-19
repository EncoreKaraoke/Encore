// #2320 (ENC-API-060 follow-up): a TV socket has no viewer. A /tv opened in a browser that also joined as a guest
// holds that guest's session cookie, but its snapshot, deltas and old-UI events are the room's, so the guest's own
// queued surprise never reaches the TV.
import { test, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adminGet, startCore, type Core } from '../../world/core';
import { HELLO } from '../../world/frames';
import { seedDemoLibrary } from '../../world/seed';
import { joinOverHttp } from '../../world/join';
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

const join_ = (name: string) => joinOverHttp(core.baseURL, name);

async function readyLocal(q: string, cookie: string): Promise<string> {
	for (let i = 0; i < 120; i++) {
		const b = (await (await adminGet(core.baseURL, `/api/search?q=${q}`)).json()) as Record<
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

const command = (op: object, id: string) => JSON.stringify({ t: 'cmd', opId: id, op });

test('a TV socket holding a guest cookie never receives that guest’s unredacted surprise', async () => {
	const maya = await join_('Maya');
	const phone = await open('phone', maya.cookie);
	phone.ws.send(HELLO);
	const media = [
		await readyLocal('caroline', maya.cookie),
		await readyLocal('prayer', maya.cookie),
		await readyLocal('bohemian', maya.cookie)
	];
	for (let i = 0; i < 240; i++) {
		const lib = (await (await fetch(`${core.baseURL}/api/library`)).json()) as {
			library: { id: string; instrumentalRef?: string }[];
		};
		if (media.every((id) => lib.library.some((x) => x.id === id && x.instrumentalRef))) break;
		await sleep(250);
	}
	const [onStage, secret, shown] = media as [string, string, string];
	// A `line.add` is the socket's own singer's turn, and carries no surprise: `turn.surprise` hides it after, so the
	// surprise is added and hidden before the TV is open (its add names the song to everyone in the room).
	const entry = (turnId: string, songId: string) => ({ op: 'line.add', turnId, songId });
	// One song on stage, so the surprise waits in the line, hidden from everyone but Maya, ahead of her public turn.
	phone.ws.send(command(entry('e-stage', onStage), 'op-stage'));
	phone.ws.send(command(entry('e-secret', secret), 'op-secret'));
	phone.ws.send(command({ op: 'turn.surprise', turnId: 'e-secret', on: true }, 'op-hide'));
	phone.ws.send(command(entry('e-public', shown), 'op-public'));
	await sleep(600);
	phone.ws.close();
	await sleep(300);

	// The same browser opens /tv: its socket carries Maya's cookie.
	const tv = await open('tv', maya.cookie);
	tv.ws.send(HELLO);
	await sleep(600);
	// Maya moves the surprise behind her public turn from a second phone; the TV hears it only as deltas. Her waiting
	// turns are all of the line's but the one on stage, if any.
	const phone2 = await open('phone', maya.cookie);
	phone2.ws.send(HELLO);
	await sleep(300);
	const snapshot = phone2.raw.map((f) => JSON.parse(f)).find((f) => f.t === 'snapshot') as {
		room: { turns: { id: string }[]; now: { turnId: string } | null };
	};
	const waiting = snapshot.room.turns.map((t) => t.id).filter((id) => id !== snapshot.room.now?.turnId);
	expect(waiting.indexOf('e-secret')).toBeLessThan(waiting.indexOf('e-public'));
	const seenBefore = tv.raw.length;
	const behind = waiting.indexOf('e-public');
	phone2.ws.send(command({ op: 'line.move-mine', turnId: 'e-secret', toMineIndex: behind }, 'op-move'));
	await sleep(800);
	expect(phone2.raw.some((f) => f.includes('"ack"') && f.includes('op-move'))).toBe(true);
	phone2.ws.close();
	await sleep(400);
	tv.ws.close();

	// The TV lists the surprise as a stub; moved behind her public turn it is a later round with no place (the TV sends
	// every round, #5675), so the move reaches the TV as the public turn stepping up to first, the stub after it.
	type TvLine = { type: string; line?: { turns: { id: string; place: number | null }[] } };
	const moved = tv.raw
		.slice(seenBefore)
		.map((f) => JSON.parse(f) as { t?: string; d?: TvLine[] })
		.filter((f) => f.t === 'delta')
		.flatMap((f) => f.d ?? [])
		.filter((x) => x.type === 'tv.line');
	expect(moved.at(-1)?.line?.turns, 'the TV heard the move').toEqual([
		expect.objectContaining({ id: 'e-public', place: 1 }),
		expect.objectContaining({ id: 'e-secret', place: null, songId: 'surprise:e-secret' })
	]);
	expect(tv.raw.join('\n'), 'the TV is told the surprise').not.toContain(secret);
	// Nor its words: the song's title and artist, as Maya's library names them, never reach the TV either.
	const lib = (await (await fetch(`${core.baseURL}/api/library`, { headers: { cookie: maya.cookie } })).json()) as {
		library: { id: string; title: string; artist?: string }[];
	};
	const song = lib.library.find((x) => x.id === secret)!;
	for (const words of [song.title, song.artist].filter((w): w is string => !!w))
		expect(tv.raw.join('\n'), `the TV is told the surprise's "${words}"`).not.toContain(words);
	// Non-vacuous: Maya's own phone saw the song and its title in the line.
	expect(phone2.raw.join('\n')).toContain(secret);
	expect(phone2.raw.join('\n')).toContain(song.title);
});
