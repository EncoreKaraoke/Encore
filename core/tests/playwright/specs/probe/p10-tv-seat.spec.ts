// P10, the seat half. A /ws?role=tv socket with no cookie must not be told the current entry id, nor forge
// that song's `ended` (the singer would lose their turn) or a `positionSec: 180` (every fresh phone would be handed it). With
// the real TV holding the room's seat, neither a cookieless "TV" nor a second screen with a cookie moves the room.
// A live core plus the fake stems worker, because a turn only exists once a song is ready to sing.
import { test, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adminGet, startCore, type Core } from '../../world/core';
import { HELLO, isSeat, RoomFold, snapshotIn, tvScreenIn } from '../../world/frames';
import type { RoomSnapshot, TvScreenState } from '$lib/contract';
import { seedDemoLibrary } from '../../world/seed';
import { joinOverHttp } from '../../world/join';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { TV_SEAT_SLOW_BOOT_MS } from '../../../../src/lib/server/rooms/tv-seat';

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

/** `room`: the room as this socket was told it. `seat()`: whether it was last told it is the seat, as the new TV reads
 *  it (its screen's `copy`). */
type Sock = { ws: WebSocket; room: RoomFold; seat: () => boolean | undefined };

/** Collects a TV socket's screen as it is told it. */
function watchScreen(ws: WebSocket): () => boolean | undefined {
	const told: TvScreenState[] = [];
	ws.on('message', (m) => {
		const s = tvScreenIn(String(m));
		if (s) told.push(s);
	});
	return () => (told.length ? isSeat(told.at(-1)) : undefined);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What GET /tv hands a new screen: its `encore_tv` cookie, as the name=value pair a browser sends back. */
async function loadTv(): Promise<{ cookie: string; setCookie: string }> {
	const r = await fetch(`${core.baseURL}/tv`);
	const setCookie = r.headers.getSetCookie().find((c) => c.startsWith('encore_tv=')) ?? '';
	return { cookie: setCookie.split(';')[0]!, setCookie };
}

async function open(qs: string, cookie?: string, c: Core = core): Promise<Sock> {
	const url = `${c.baseURL.replace(/^http/, 'ws')}/ws?${qs}`;
	// `ws`, not the global WebSocket, which ignores a headers option (see world/presence.ts).
	const ws = new WebSocket(url, cookie ? { headers: { cookie } } : {});
	const room = new RoomFold();
	ws.on('message', (m) => room.push(m));
	const seat = watchScreen(ws);
	await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
	ws.send(HELLO);
	await sleep(300);
	return { ws, room, seat };
}

const join_ = (name: string) => joinOverHttp(core.baseURL, name);

async function readyLocal(q: string, cookie: string, c: Core = core): Promise<string> {
	for (let i = 0; i < 120; i++) {
		const b = (await (await adminGet(c.baseURL, `/api/search?q=${q}`)).json()) as Record<
			string,
			{ id: string; source: string }[]
		>;
		const hit = [...(b.ready ?? []), ...(b.processing ?? []), ...(b.results ?? [])].find((m) => m.source === 'local');
		if (hit) {
			await fetch(`${c.baseURL}/api/process`, {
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

const lastNow = (room: RoomFold) => room.now?.turnId;

async function playhead(): Promise<number | undefined> {
	const s = await open('role=phone');
	s.ws.close();
	return s.room.now?.positionSec;
}

test('with the real TV holding the seat, no other /tv can end the song or move the playhead', async () => {
	test.setTimeout(90_000);
	const real = await loadTv();
	// The cookie is a screen's identity: page script cannot read it, it rides same-site requests only, and it is
	// a fresh random value per screen.
	expect(real.setCookie).toMatch(/; HttpOnly/i);
	expect(real.setCookie).toMatch(/; SameSite=Lax/i);
	expect(real.setCookie).toMatch(/; Path=\//i);
	expect(real.cookie).toMatch(/^encore_tv=[A-Za-z0-9_-]{32}$/);
	const second = await loadTv();
	expect(second.cookie).not.toBe(real.cookie);

	const tv = await open('role=tv', real.cookie);
	expect(tv.seat()).toBe(true);

	const maya = await join_('Maya');
	const theo = await join_('Theo');
	const mayaWs = await open('role=phone', maya.cookie);
	const theoWs = await open('role=phone', theo.cookie);
	const media = [await readyLocal('caroline', maya.cookie), await readyLocal('prayer', maya.cookie)];
	for (let i = 0; i < 240; i++) {
		const lib = (await (await fetch(`${core.baseURL}/api/library`)).json()) as {
			library: { id: string; instrumentalRef?: string }[];
		};
		if (media.every((id) => lib.library.some((x) => x.id === id && x.instrumentalRef))) break;
		await sleep(250);
	}
	// A `line.add` is the sending socket's own singer's turn.
	const add = (from: Sock, songId: string, turnId: string) =>
		from.ws.send(JSON.stringify({ t: 'cmd', opId: `op-${turnId}`, op: { op: 'line.add', turnId, songId } }));
	add(mayaWs, media[0]!, 'e-maya');
	await sleep(400);
	add(theoWs, media[1]!, 'e-theo');
	for (let i = 0; i < 60 && lastNow(mayaWs.room) !== 'e-maya'; i++) await sleep(250);
	expect(lastNow(mayaWs.room)).toBe('e-maya');

	// The p10 spy (no cookie) and a second screen that loaded /tv (a cookie of its own) both forge the TV's frames.
	const spy = await open('role=tv');
	const copy = await open('role=tv', second.cookie);
	expect(spy.seat()).toBe(false);
	expect(copy.seat()).toBe(false);
	for (const s of [spy, copy]) {
		s.ws.send(JSON.stringify({ type: 'tv:telemetry', status: 'ended', positionSec: 1, entryId: 'e-maya' }));
		s.ws.send(JSON.stringify({ type: 'tv:telemetry', status: 'playing', positionSec: 180, entryId: 'e-maya' }));
	}
	await sleep(500);
	expect(lastNow(mayaWs.room)).toBe('e-maya');
	expect(await playhead()).not.toBe(180);

	// Non-vacuous: the real TV's `ended` does end Maya's song.
	tv.ws.send(JSON.stringify({ type: 'tv:telemetry', status: 'ended', positionSec: 1, entryId: 'e-maya' }));
	for (let i = 0; i < 20 && lastNow(mayaWs.room) !== 'e-theo'; i++) await sleep(100);
	expect(lastNow(mayaWs.room)).toBe('e-theo');
	for (const s of [tv, mayaWs, theoWs, spy, copy]) s.ws.close();
});

test('the real TV gets its seat back with zero steps: on a reload, and after its cookie is cleared', async () => {
	test.setTimeout(120_000);
	const mineOf = (s: Sock) => s.seat();
	const real = await loadTv();
	const tv = await open('role=tv', real.cookie);
	// Setup, not the subject: this file shares one core, so an earlier test's TV may still be inside its grace.
	tv.ws.send(JSON.stringify({ type: 'tv:claim' }));
	await sleep(300);
	const laptop = await open('role=tv', (await loadTv()).cookie);
	expect(mineOf(tv)).toBe(true);

	// Reload: the same cookie, so the same screen.
	tv.ws.close();
	const reloaded = await open('role=tv', real.cookie);
	expect(mineOf(reloaded)).toBe(true);

	// Cookie cleared: GET /tv mints a new one, so the TV comes back as a copy, and is the newest screen when the
	// holder's wait runs out: 60 s here, since the old cookie connected just now. The older laptop tab stays a copy.
	reloaded.ws.close();
	const fresh = await open('role=tv', (await loadTv()).cookie);
	expect(mineOf(fresh)).toBe(false);
	await sleep(TV_SEAT_SLOW_BOOT_MS + 1_000);
	expect(mineOf(fresh)).toBe(true);
	expect(mineOf(laptop)).toBe(false);
	for (const s of [fresh, laptop]) s.ws.close();
});

test('the real TV gets its seat back with zero steps after a core restart, even when a copy reconnects first', async () => {
	test.setTimeout(120_000);
	const dataDir = mkdtempSync(join(tmpdir(), 'enc-data-'));
	// A file-backed DB, the shipped default: the seat holder is kept in `rooms.tv_seat`.
	const env = { ENCORE_EPHEMERAL: '0' };
	const urlOf = (c: Core) => `${c.baseURL.replace(/^http/, 'ws')}/ws?role=tv`;
	const seatOf = async (c: Core, cookie: string) => {
		const ws = new WebSocket(urlOf(c), { headers: { cookie } });
		// The seat answer on connect: the snapshot's screen, as the new TV reads it.
		const mine = await new Promise<boolean>((res, rej) => {
			ws.on('message', (m) => {
				const s = tvScreenIn(String(m));
				if (s) res(isSeat(s));
			});
			ws.once('open', () => ws.send(HELLO));
			ws.once('error', rej);
		});
		return { ws, mine };
	};
	try {
		const first = await startCore({ mediaDir, dataDir, env });
		const cookieOf = async (c: Core) =>
			(await fetch(`${c.baseURL}/tv`)).headers
				.getSetCookie()
				.find((x) => x.startsWith('encore_tv='))!
				.split(';')[0]!;
		const real = await cookieOf(first);
		const laptop = await cookieOf(first);
		const a = await seatOf(first, real);
		const b = await seatOf(first, laptop);
		expect([a.mine, b.mine]).toEqual([true, false]);
		await first.stop();

		const second = await startCore({ mediaDir, dataDir, env });
		try {
			const copyBack = await seatOf(second, laptop);
			expect(copyBack.mine).toBe(false);
			const tvBack = await seatOf(second, real);
			expect(tvBack.mine).toBe(true);
			for (const s of [copyBack, tvBack]) s.ws.close();
		} finally {
			await second.stop();
		}
	} finally {
		rmSync(dataDir, { recursive: true, force: true });
	}
});

/** A `role=tv` socket on `c` with this cookie, and its latest seat answer. */
async function tvOn(c: Core, cookie: string) {
	const ws = new WebSocket(`${c.baseURL.replace(/^http/, 'ws')}/ws?role=tv`, { headers: { cookie } });
	const mine = watchScreen(ws);
	await new Promise((res, rej) => (ws.once('open', res), ws.once('error', rej)));
	ws.send(HELLO);
	await sleep(300);
	return { ws, mine };
}
const cookieOf = (c: string) => `encore_tv=${c.repeat(32)}`;

// After a restart with a saved seat, a copy connects and NOTHING ELSE happens. Only the 60 s
// sweep that connect booked can promote it. The fake-clock unit test pins the same booking; this is the live proof.
test('restart, the saved TV never returns, one copy connects: the copy is promoted after 60 s', async () => {
	test.setTimeout(150_000);
	const dataDir = mkdtempSync(join(tmpdir(), 'enc-data-'));
	const env = { ENCORE_EPHEMERAL: '0' };
	try {
		const first = await startCore({ mediaDir, dataDir, env });
		const tv = await tvOn(first, cookieOf('T'));
		expect(tv.mine()).toBe(true);
		tv.ws.close();
		await first.stop();
		const second = await startCore({ mediaDir, dataDir, env });
		try {
			const copy = await tvOn(second, cookieOf('L'));
			expect(copy.mine()).toBe(false);
			await sleep(45_000);
			expect(copy.mine(), 'the slow-boot window still holds').toBe(false);
			// Polled, not read once at 62 s: on a loaded host the core's event loop can run a couple of seconds late,
			// and the claim is "promoted once the window ends", which the 45 s check above already bounds from below.
			await expect.poll(() => copy.mine(), { timeout: 30_000 }).toBe(true);
			copy.ws.close();
		} finally {
			await second.stop();
		}
	} finally {
		rmSync(dataDir, { recursive: true, force: true });
	}
});

// The TV is switched off while a laptop /tv stays open, and nothing else connects: only the sweep the CLOSE booked can
// promote the copy. The TV closes 61 s after it took the seat, past the slow-boot window, so only the 15 s grace is
// left, and the sweeps the copy's connect booked (15 s and 60 s after it) have already run.
test('the TV goes away with a copy open and no other connect: the copy is promoted and honoured', async () => {
	test.setTimeout(150_000);
	const own = await startCore({ mediaDir });
	const maker = await startFakeWorker({ baseURL: own.baseURL, mediaDir, core: own });
	try {
		const tv = await tvOn(own, cookieOf('P'));
		const t0 = Date.now();
		const copy = await tvOn(own, cookieOf('Q'));
		expect([tv.mine(), copy.mine()]).toEqual([true, false]);
		// A song on stage, so the room has a playhead (`now`) for the copy's telemetry to move.
		const maya = await joinOverHttp(own.baseURL, 'Maya');
		const mayaWs = await open('role=phone', maya.cookie, own);
		const mediaId = await readyLocal('caroline', maya.cookie, own);
		for (let i = 0; i < 240; i++) {
			const lib = (await (await fetch(`${own.baseURL}/api/library`)).json()) as {
				library: { id: string; instrumentalRef?: string }[];
			};
			if (lib.library.some((x) => x.id === mediaId && x.instrumentalRef)) break;
			await sleep(250);
		}
		mayaWs.ws.send(
			JSON.stringify({ t: 'cmd', opId: 'op-e-p', op: { op: 'line.add', turnId: 'e-p', songId: mediaId } })
		);
		for (let i = 0; i < 60 && lastNow(mayaWs.room) !== 'e-p'; i++) await sleep(250);
		expect(lastNow(mayaWs.room), 'the song never reached the stage').toBe('e-p');
		// Paused for the wait: these TVs never report, so a playing 8 s song would end on the room's own clock
		// (#4597) long before the copy's report below, and there would be no `now` for it to move.
		mayaWs.ws.send(JSON.stringify({ t: 'cmd', opId: 'op-e-p-pause', op: { op: 'play.pause' } }));
		await sleep(500);
		mayaWs.ws.close();
		await sleep(Math.max(0, 61_000 - (Date.now() - t0)));
		tv.ws.close();
		await sleep(16_000);
		expect(copy.mine()).toBe(true);
		copy.ws.send(JSON.stringify({ type: 'tv:telemetry', status: 'playing', positionSec: 33, entryId: 'e-p' }));
		await sleep(300);
		const phone = new WebSocket(`${own.baseURL.replace(/^http/, 'ws')}/ws?role=phone`);
		const now = await new Promise<RoomSnapshot['now']>((res) => {
			phone.on('message', (m) => {
				const s = snapshotIn(m);
				if (s) res(s.now);
			});
			phone.once('open', () => phone.send(HELLO));
		});
		expect(now?.positionSec).toBe(33);
		for (const s of [copy.ws, phone]) s.close();
	} finally {
		await maker.stop();
		await own.stop();
	}
});
