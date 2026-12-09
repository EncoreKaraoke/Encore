// ENC-TVX-002 (03 D-48, TV-66): a screen's `tv:extra-off` on the real TV and room channels, over a loopback Bun
// server. The frame is guarded; a good one marks the extra auto-off for that screen and its map loses it at once; a
// repeat, or a second screen, adds no second row; a reconnect keeps it off and a reload (`fresh=1`) tries it again.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { ClientEvent } from '$lib/contract';
import type { TvSnapshot } from '$lib/contract/state';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-tvx2-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel, extraOffReport } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { createPhoneChannel } = await import('$lib/server/ws/phone');
const { tvExtrasOf } = await import('$lib/server/tv-extras');

type Frame = { t?: string; d?: { type: string; [k: string]: unknown }[]; room?: unknown } & Record<string, unknown>;
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

const app = getApp();
let server: Server<SocketData>;

function serve() {
	const tv = createTvChannel(app, { shutOutAfterMs: 50 });
	const room = createRoomChannel(app, tv);
	const phones = createPhoneChannel(app, room);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const url = new URL(req.url);
			const data: SocketData = {
				role: 'tv',
				roomId: app.activeRoomId,
				tvId: url.searchParams.get('tv') ?? undefined,
				joinOrigin: url.origin,
				fresh: url.searchParams.get('fresh') === '1'
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				if (tv.refuseAtOpen(ws)) return;
				room.join(ws);
				tv.open(ws);
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				tv.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				if (!tv.message(ws, decoded as ClientEvent, deps)) phones.message(ws, decoded as ClientEvent, deps);
			},
			close(ws: Ws) {
				tv.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(s);
	return s;
}

async function connect(tvId: string, fresh = false): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?role=tv&tv=${tvId}${fresh ? '&fresh=1' : ''}`);
	const client: Client = { ws, frames: [] };
	ws.onmessage = (m) => client.frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`screen ${tvId} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => client.frames.some((f) => f.t === 'snapshot'));
	return client;
}

async function until(ok: () => boolean, ms = 3_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error('timed out');
		await Bun.sleep(10);
	}
}

const deltas = (c: Client) => c.frames.filter((f) => f.t === 'delta').flatMap((f) => f.d ?? []);
const extrasOf = (c: Client) => (c.frames.findLast((f) => f.t === 'snapshot')!.room as TvSnapshot).extras;
const off = { type: 'tv:extra-off', key: 'beat-visualizer', reason: 'long-frames', medianFps: 58.2, longFrames: 1 };
const close = async (c: Client) => {
	c.ws.close();
	await Bun.sleep(100);
};

beforeAll(() => {
	server = serve();
	tvExtrasOf(app).set('beat-visualizer', true);
});
afterAll(async () => {
	await server.stop(true);
	rmSync(dataDir, { recursive: true, force: true });
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
});

test('the guard: a listed key, one of the two reasons, finite numbers', () => {
	expect(extraOffReport(off)).toEqual({
		key: 'beat-visualizer',
		reason: 'long-frames',
		medianFps: 58.2,
		longFrames: 1
	});
	for (const bad of [
		{ ...off, key: 'sparkles' },
		// Reserved and unlisted (D-48): never offered, so never reported.
		{ ...off, key: 'music-video-bg' },
		{ ...off, reason: 'slow' },
		{ ...off, medianFps: Number.NaN },
		{ ...off, longFrames: '1' },
		{ type: 'tv:extra-off' }
	])
		expect(extraOffReport(bad)).toBeNull();
});

test("the numbers are clamped to what they can be, so the admin's row never shows a client's absurd value", () => {
	const nums = (medianFps: number, longFrames: number) => {
		const r = extraOffReport({ ...off, medianFps, longFrames })!;
		return [r.medianFps, r.longFrames];
	};
	expect(nums(1e9, 1e9)).toEqual([240, 200]);
	expect(nums(-5, -3)).toEqual([0, 0]);
	expect(nums(54.987, 2.6)).toEqual([55, 3]);
});

test('a good report turns the extra off for that screen at once; a bad one is refused; a repeat adds nothing', async () => {
	const a = await connect('tvx2a', true);
	expect(extrasOf(a)['beat-visualizer']).toBe(true);
	a.ws.send(JSON.stringify({ ...off, reason: 'slow' }));
	await until(() => a.frames.some((f) => f.t === 'reject'));
	expect(a.frames.find((f) => f.t === 'reject')).toMatchObject({ code: 'bad_request' });

	a.ws.send(JSON.stringify(off));
	await until(() => deltas(a).some((d) => d.type === 'tv.extras'));
	expect(deltas(a).find((d) => d.type === 'tv.extras')).toMatchObject({ extras: { 'beat-visualizer': false } });
	const states = () => tvExtrasOf(app).state();
	const state = () => states().find((s) => s.key === 'beat-visualizer')!;
	expect(state()).toMatchObject({
		enabled: true,
		status: 'auto-off',
		autoOff: { screenId: 'tvx2a', reason: 'long-frames' }
	});
	const rev = tvExtrasOf(app).rev;
	a.ws.send(JSON.stringify(off));
	await Bun.sleep(150);
	expect(tvExtrasOf(app).rev).toBe(rev);

	// A second screen giving up on the same extra is off too, but the one Needs-you row still names the first.
	const b = await connect('tvx2b', true);
	b.ws.send(JSON.stringify(off));
	await until(() => deltas(b).some((d) => d.type === 'tv.extras'));
	expect(state().autoOff?.screenId).toBe('tvx2a');
	expect(states().filter((s) => s.status === 'auto-off')).toHaveLength(1);
	await close(a);
	await close(b);
});

test('a reconnect keeps the auto-off; a reload (fresh=1) with the admin switch on brings the extra back', async () => {
	const again = await connect('tvx2a');
	expect(extrasOf(again)['beat-visualizer']).toBe(false);
	await close(again);
	const reloaded = await connect('tvx2a', true);
	expect(extrasOf(reloaded)['beat-visualizer']).toBe(true);
	await close(reloaded);
});
