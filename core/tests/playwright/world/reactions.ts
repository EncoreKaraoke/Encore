// A ROOM WITH CHEERS: a paused song on a TV and fans whose cheer rows are live, in ONE place, so the reaction
// probe (specs/probe/reactions-lane.spec.ts) and the `tv-reaction-lane` motion row (specs/shot/motion.spec.ts)
// stage the same room and burst the same way.
import { expect, type Page } from '@playwright/test';
import { SEL } from './selectors';
import { startFakeWorker } from './workers';
import { TEST_HOST_KEY } from './core';
import { queueReady, transportTap } from './actors';
import type { World } from './fixtures';
import type { Cheers, Delta } from '$lib/contract/state';

/** Taps each phone fires in a burst: more than the lane's newest 8, all taken, as cheers are unlimited (NEW-08). */
export const TAPS_PER_PHONE = 9;

async function processSong(world: World, page: Page, query: string): Promise<void> {
	const track = await world.awaitDemoTrack(query);
	const res = await page.request.post('/api/process', { data: { mediaId: track.id } });
	if (!res.ok()) throw new Error(`/api/process refused "${query}": ${res.status()} ${await res.text()}`);
	await expect
		.poll(
			async () => {
				const body = (await page.request.get(`/api/search?q=${query}`).then((r) => r.json())) as {
					ready: { id: string; instrumentalRef?: string | null; lyricsRef?: string | null }[];
				};
				return body.ready.some((r) => r.id === track.id && !!r.instrumentalRef && !!r.lyricsRef);
			},
			{ timeout: 60_000, message: `"${track.title}" never reached ready with lyrics` }
		)
		.toBe(true);
}

async function queue(page: Page, query: string): Promise<void> {
	await queueReady(page, query);
}

/** D-06's `react` cmd on a NEW socket from this page, so it carries the page's own session cookie, for the turn the
 *  socket's snapshot names on stage (none: nothing is sent). Resolves once the server answered it. An `emoji` cheer
 *  (#5933) carries its `emoji`. */
export async function rawReact(page: Page, kind = 'clap', emoji?: string): Promise<void> {
	await page.evaluate(
		({ kind, emoji }) =>
			new Promise<void>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
				const done = () => (ws.close(), resolve());
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onmessage = (m) => {
					const f = JSON.parse(String(m.data));
					if (f.t === 'snapshot') {
						const turnId = f.room?.now?.turnId;
						if (!turnId) return done();
						const op = { op: 'react', turnId, kind, ...(emoji && { emoji }) };
						ws.send(JSON.stringify({ t: 'cmd', opId: crypto.randomUUID(), op }));
					}
					if (f.t === 'ack' || f.t === 'reject') done();
				};
				ws.onerror = () => reject(new Error('raw socket failed'));
			}),
		{ kind, emoji }
	);
}

/** Every reaction burst the TV is told, as it reads them to fly its lane: the `recent` of its snapshot's `cheers` and
 *  of each `cheers` delta, once each, from the next socket it opens. A frame holds only the newest RECENT_MAX, so a
 *  burst bigger than that inside one coalesced frame is told, and counted, in part. */
function recordCheers(page: Page): Set<string> {
	const told = new Set<string>();
	const add = (c: Cheers | undefined) => {
		for (const b of c?.recent ?? []) told.add(`${b.by.singerId}|${b.kind}|${b.at}`);
	};
	page.on('websocket', (ws) =>
		ws.on('framereceived', ({ payload }) => {
			if (typeof payload !== 'string') return;
			const f = JSON.parse(payload);
			if (f.t === 'snapshot') add(f.room?.cheers);
			// The TV's channel: its `cheers` name who (#4308).
			if (f.t === 'delta') for (const d of f.d as Delta[]) if (d.type === 'cheers') add(d as Cheers);
		})
	);
	return told;
}

/** A room setting, written as the host: the page's context is unlocked first. */
export async function putRoom(page: Page, body: Record<string, unknown>): Promise<void> {
	const host = await page.request.post('/api/admin/session', { data: { key: TEST_HOST_KEY } });
	if (!host.ok()) throw new Error(`POST /api/admin/session -> ${host.status()}`);
	const res = await page.request.put('/api/room/settings', { data: { patch: body } });
	if (!res.ok()) throw new Error(`PUT /api/room/settings ${JSON.stringify(body)} -> ${res.status()}`);
}

/** The new TV (#2154): its root once it is up, and T-04's lyric rows, cheer lane and the chip in flight up it
 *  (stage/CheerLayer.svelte). */
export const TV_UP = 'main.scene';
export const TV_ROW = `${TV_UP} .lyrics p.ly`;
export const CHEER_LANE = `${TV_UP} .lane`;
export const CHEER_CHIP = `${CHEER_LANE} .chip.flight`;

/**
 * A song on stage with another queued behind it (so Up next shows), PAUSED so it holds still, on the new TV. Every
 * phone and the TV are reloaded after their recorders attach, so each socket the test relies on is a recorded one.
 */
export async function stage(world: World, fanCount: number) {
	const worker = await startFakeWorker(world);
	const star = await world.openPhone('Star');
	// Five different colours (G-01's slots), so the TV tells the fans apart.
	const stops = [10, 1, 3, 5, 7];
	const fans: Page[] = [];
	for (let i = 0; i < fanCount; i++)
		fans.push(await world.openPhone(`Fan ${i + 1}`, { stop: stops[i % stops.length] }));
	await processSong(world, star, 'caroline');
	await processSong(world, fans[0], 'believin');
	await queue(star, 'caroline');
	await queue(fans[0], 'believin');

	const tv = await world.openTv();
	await tv.locator(TV_UP).waitFor({ state: 'attached' });
	// One real tap authorises playback, as a room does. docs/E2E.md#gestures
	await tv.mouse.click(960, 540);
	await expect(tv.locator(TV_ROW).first()).toBeAttached({ timeout: 25_000 });
	await transportTap(fans[0], 'playPause');

	const told = recordCheers(tv);
	// The star is on `/turn` while singing; the fans on Discover, whose drawer card holds the cheer buttons (G-27).
	await star.reload();
	await star.locator('[data-region="turn"]').first().waitFor({ state: 'attached' });
	for (const p of fans) {
		await p.goto('/');
		await p.locator(SEL.discover).first().waitFor({ state: 'attached' });
	}
	await tv.reload();
	await tv.locator(TV_UP).waitFor({ state: 'attached' });
	await expect(tv.locator(TV_ROW).first()).toBeAttached({ timeout: 25_000 });
	await tv.mouse.move(1, 1);
	return { worker, star, fans, tv, told };
}

/** Every phone at once, every kind in turn, in one synchronous loop each: a tap per Playwright round trip would
 *  spread the burst across the server's per-second ticks. Sent as D-06's `react` cmd on a socket of each phone's own,
 *  past the drawer card's own 5-in-3 s rest (G-27, `cheer.spec.ts`), so what is measured is the server and the TV's
 *  lane. Resolves once the server has answered every tap, with how many it took
 *  (acked) across all phones. */
export async function burst(fans: Page[]): Promise<number> {
	const taken = await Promise.all(
		fans.map((fan) =>
			fan.evaluate(
				(n) =>
					new Promise<number>((resolve, reject) => {
						// D-06's first four kinds (`REACTIONS` in contract/ops.ts).
						const kinds = ['clap', 'love', 'fire', 'star'];
						const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
						let answered = 0;
						let acked = 0;
						ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
						ws.onmessage = (m) => {
							const f = JSON.parse(String(m.data));
							if (f.t === 'snapshot') {
								const turnId = f.room?.now?.turnId;
								if (!turnId) return (ws.close(), resolve(0));
								for (let i = 0; i < n; i++)
									ws.send(
										JSON.stringify({
											t: 'cmd',
											opId: crypto.randomUUID(),
											op: { op: 'react', turnId, kind: kinds[i % 4] }
										})
									);
							}
							if (f.t === 'ack') acked++;
							if ((f.t === 'ack' || f.t === 'reject') && ++answered === n) {
								ws.close();
								resolve(acked);
							}
						};
						ws.onerror = () => reject(new Error('burst socket failed'));
					}),
				TAPS_PER_PHONE
			)
		)
	);
	return taken.reduce((a, b) => a + b, 0);
}
