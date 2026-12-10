// #5204, #5205: a phone on a slow socket (each frame held 400 ms, in order, as on a bad link) that drops. An op whose
// ack is lost with the socket is no "Couldn't save"; a phone away while its own song comes and goes is caught up in
// one step on return: no singing screen or after-song for a turn already over, and "Connected again" only once the
// screen shows the room as it is.
import type { BrowserContext, Page, WebSocketRoute } from '@playwright/test';
import { expect, test } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { serverRoom } from '../../world/frames';

const SECS = 30;
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** This context's sockets through a proxy that holds each frame `lagMs`, and a drop that refuses redials until lifted. */
async function slowSocket(ctx: BrowserContext, lagMs = 400) {
	let down = false;
	const live = new Set<WebSocketRoute>();
	await ctx.routeWebSocket(/\/ws/, (ws) => {
		if (down) return void ws.close({ code: 4000, reason: 'network down' });
		live.add(ws);
		const server = ws.connectToServer();
		// In order, the latency overlapping, as on a real link.
		const lane = () => {
			let due = 0;
			return (fn: () => void) => {
				due = Math.max(due, Date.now() + lagMs);
				setTimeout(fn, due - Date.now());
			};
		};
		const up = lane();
		const downLane = lane();
		ws.onMessage((m) => up(() => live.has(ws) && server.send(m)));
		server.onMessage((m) => downLane(() => live.has(ws) && ws.send(m)));
		ws.onClose((code, reason) => (live.delete(ws), server.close({ code, reason })));
		server.onClose((code, reason) => (live.delete(ws), ws.close({ code, reason })));
	});
	return {
		drop() {
			down = true;
			for (const ws of [...live]) {
				live.delete(ws);
				void ws.close({ code: 4000, reason: 'network down' });
			}
		},
		lift: () => void (down = false)
	};
}

/** Queues `query` and waits for core to have it: a page left before its slow Add went would lose it. */
async function queued(baseURL: string, phone: Page, query: string, name: string): Promise<void> {
	await queueReady(phone, query);
	const has = async () => {
		const r = await serverRoom(baseURL);
		const id = r.people.find((p) => p.name === name)?.singerId;
		return r.now?.singer.singerId === id || r.turns.some((t) => t.singer.singerId === id);
	};
	await expect.poll(has, { timeout: 15_000 }).toBe(true);
}

/** What the phone shows: its toasts, S-01's banner, the Now bar, and /turn's screen. */
const look = (page: Page) =>
	page.evaluate(() => {
		const txt = (s: string) => [...document.querySelectorAll<HTMLElement>(s)].map((e) => e.innerText.trim()).join(' ');
		return {
			toasts: txt('[data-region="toast-shown"]'),
			banner: txt('[data-region="conn"], [data-region="conn-banner"]'),
			nowbar: txt('[data-region="nowbar"]'),
			turnScreen: document.querySelector('[data-turn-screen]')?.getAttribute('data-turn-screen') ?? null
		};
	});

test("#5204: an op whose ack is lost in a drop goes again on the next socket, with no Couldn't save", async ({
	world
}) => {
	test.setTimeout(180_000);
	await startFakeWorker(world, { seconds: SECS });
	await world.openTv();
	const sam = await world.openPhone('Sam');
	const kai = await world.openPhone('Kai');
	const alex = await world.openPhone('Alex');
	await readySong(world, sam, 'dont-stop');
	await readySong(world, kai, 'caroline');
	await readySong(world, alex, 'bohemian');
	const net = await slowSocket(kai.context());
	await kai.goto('/');
	await queued(world.baseURL, sam, 'dont-stop', 'Sam');
	await queued(world.baseURL, kai, 'caroline', 'Kai');
	await queued(world.baseURL, alex, 'bohemian', 'Alex');
	await kai.goto('/turn');
	await expect(kai.getByRole('button', { name: /Wait a turn/ }).first()).toBeVisible({ timeout: 15_000 });
	// The op lands at 400 ms; its ack is due back at 800. The drop at 600 loses it.
	await kai
		.getByRole('button', { name: /Wait a turn/ })
		.first()
		.click();
	await sleep(600);
	net.drop();
	await sleep(3_000);
	net.lift();
	const seen: string[] = [];
	await expect
		.poll(async () => (seen.push((await look(kai)).toasts), seen.at(-1)), { timeout: 20_000, intervals: [250] })
		.toMatch(/Moved back one turn/);
	expect(seen.join(' | ')).not.toMatch(/Couldn.t save/);
	// Applied once: Kai after Alex, not moved twice. Sam's song may be over by now, so the stage counts too.
	const r = await serverRoom(world.baseURL);
	const ids = [r.now?.singer.singerId, ...r.turns.map((t) => t.singer.singerId)];
	const names = ids.map((id) => r.people.find((p) => p.singerId === id)?.name).filter((n) => n && n !== 'Sam');
	expect(names).toEqual(['Alex', 'Kai']);
});

test('#5205: a phone away while its own song comes and goes comes back to the room as it is, in one step', async ({
	world
}) => {
	test.setTimeout(240_000);
	await startFakeWorker(world, { seconds: SECS });
	await world.openTv();
	const sam = await world.openPhone('Sam');
	const jo = await world.openPhone('Jo');
	await readySong(world, sam, 'dont-stop');
	await readySong(world, jo, 'caroline');
	const net = await slowSocket(jo.context());
	const refused: string[] = [];
	jo.on('response', (r) => r.status() >= 400 && refused.push(`${r.status()} ${new URL(r.url()).pathname}`));
	await jo.goto('/');
	await queued(world.baseURL, sam, 'dont-stop', 'Sam');
	await queued(world.baseURL, jo, 'caroline', 'Jo');
	await jo.goto('/turn');
	await expect.poll(async () => (await serverRoom(world.baseURL)).now?.state, { timeout: 30_000 }).toBe('playing');
	// Jo's phone is gone (a dead spot, a sleep) while Sam's song ends and Jo's own is sung and over.
	net.drop();
	const joId = (await serverRoom(world.baseURL)).people.find((p) => p.name === 'Jo')!.singerId;
	await expect
		.poll(
			async () => {
				const r = await serverRoom(world.baseURL);
				return r.now?.singer.singerId !== joId && !r.turns.some((t) => t.singer.singerId === joId);
			},
			{ timeout: 120_000, intervals: [1_000] }
		)
		.toBe(true);
	net.lift();
	const trace: Awaited<ReturnType<typeof look>>[] = [];
	await expect
		.poll(async () => (trace.push(await look(jo)), trace.at(-1)!.banner), { timeout: 20_000, intervals: [200] })
		.toMatch(/Connected again/);
	for (let i = 0; i < 10; i++) {
		await sleep(200);
		trace.push(await look(jo));
	}
	// Never the turn already over: neither its singing screen nor its after-song.
	expect(trace.map((l) => l.turnScreen)).not.toContainEqual(expect.stringMatching(/^(singing|after)$/));
	// "Connected again" with the room as it is: not Sam's song, which ended while away, still on the Now bar.
	expect(trace.find((l) => /Connected again/.test(l.banner))!.nowbar).not.toMatch(/dont-stop/);
	expect(refused.filter((r) => r.includes('/lyrics'))).toEqual([]);
});
