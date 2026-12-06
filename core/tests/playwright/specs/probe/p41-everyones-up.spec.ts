// "Everyone's up" (proposal 41, PR 2), on the new TV (#2154's switch). Theo makes his waiting song everyone's; Maya's
// song ends. T-03 reads "Now singing", "Everyone's up!", the song, and the people here in place of the Then row, and
// moves nothing. `P41_OUT=<dir>` writes the frame at 1920 and 1280.
//
// Dropped with the old TV: "from Theo" under the card (T-03's room turn names no owner), the room's gold on every
// lyric row, the one "Everyone" cue over the first line and the active word in Theo's colour (T-04 has no room look:
// a room turn's lines wipe in the same accent as any solo line, as #2154's chorus port found), and the second TV
// context at 1280 (one TV, resized for the still).
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { HELLO, legacyEvents } from '../../world/frames';
import { queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand } from './audio-probe-support';
import type { QueueEntry } from '$lib/contract';

/** The server's queue, from a probe socket's hello (as everyones-up-row.spec.ts reads it). */
async function serverQueue(baseURL: string): Promise<QueueEntry[]> {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=probe`);
		const timer = setTimeout(() => reject(new Error('no queue:sync within 5 s')), 5_000);
		ws.onopen = () => ws.send(HELLO);
		ws.onmessage = (ev: MessageEvent) => {
			for (const e of legacyEvents(ev.data) as { type: string; entries?: QueueEntry[] }[]) {
				if (e.type !== 'queue:sync') continue;
				clearTimeout(timer);
				ws.close();
				resolve(e.entries ?? []);
				return;
			}
		};
		ws.onerror = () => reject(new Error(`websocket error against ${baseURL}`));
	});
}

/** `turn.for-room` on, on a new socket from this page, so it carries the singer's own session cookie. */
async function markForRoom(page: Page, id: string): Promise<void> {
	await page.evaluate(
		([hello, id]) =>
			new Promise<void>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
				ws.onopen = () => ws.send(hello);
				ws.onmessage = () => {
					ws.onmessage = null;
					const op = { op: 'turn.for-room', id, on: true };
					ws.send(JSON.stringify({ type: 'queue:command', command: { clientOpId: crypto.randomUUID(), op } }));
					setTimeout(() => (ws.close(), resolve()), 500);
				};
				ws.onerror = () => reject(new Error('for-room socket failed'));
			}),
		[HELLO, id] as const
	);
}

const OUT = process.env.P41_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

const SECS = 60;
test.use({
	coreEnv: { ENCORE_PREVIEW_UI: '1' },
	demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }]
});

const T03 = 'main[data-ui="enc-tv"][data-screen="T-03"]';

/** Layout shifts inside T-03's card, from now on. Not the card as a whole: the skip's "Maya skipped the song" band
 *  can land after T-03 is up, and the scene then starts below it at once, by design (T-06 §3). */
async function watchShifts(tv: Page): Promise<void> {
	await tv.evaluate(() => {
		const w = window as unknown as { cls: number; shifts: string[] };
		w.cls = 0;
		w.shifts = [];
		new PerformanceObserver((l) => {
			for (const e of l.getEntries() as unknown as {
				value: number;
				sources: { node?: Node; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[];
			}[]) {
				const ours = e.sources.filter((s) => (s.node as Element)?.parentElement?.closest?.('.intro'));
				if (!ours.length) continue;
				w.cls += e.value;
				const r = (x: DOMRectReadOnly) => `${x.x},${x.y} ${x.width}x${x.height}`;
				w.shifts.push(
					`${e.value.toFixed(4)} ${ours.map((s) => `${(s.node as Element).className} ${r(s.previousRect)} -> ${r(s.currentRect)}`).join(' ')}`
				);
			}
		}).observe({ type: 'layout-shift' });
	});
}

test('T-03 says Everyone’s up! with the song and the people here, and moves nothing', async ({ world }) => {
	test.setTimeout(4 * 60_000);
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const tv = await world.openTv();
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		await world.becomeHost(maya);
		await readySong(world, maya, 'caroline');
		await readySong(world, theo, 'believin');
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		// Theo marks it the room's, as the old Queue tab's Everyone chip did (the line has no control for it).
		const song = await world.awaitDemoTrack('believin');
		const theos = (await serverQueue(world.baseURL)).find((e) => e.status === 'queued' && e.mediaId === song.id)!;
		expect(theos, 'Theo has no waiting turn').toBeTruthy();
		await markForRoom(theo, theos.id);
		await expect
			.poll(async () => (await serverQueue(world.baseURL)).find((e) => e.id === theos.id)?.forRoom ?? false)
			.toBe(true);
		await expect(tv.locator('main[data-ui="enc-tv"][data-screen="T-04"]')).toBeVisible({ timeout: 30_000 });
		await watchShifts(tv);

		// Maya's song ends: Theo's turn comes up as the room's.
		await sendPlayerCommand(maya, { cmd: 'skip' });
		const card = tv.locator(T03);
		await expect(card).toBeVisible({ timeout: 20_000 });
		await expect(card.locator('.intro')).toHaveAttribute('data-kind', 'room');
		await expect(card.locator('.kicker')).toHaveText('Now singing');
		await expect(card.locator('.sign')).toHaveText("Everyone's up!");
		await expect(card.locator('.song')).toContainText(/believin/i);
		// The people here in place of the Then row: Maya and Theo.
		await expect(card.locator('[data-region="room-chips"] [data-room-chip]')).toHaveCount(2);
		await expect(card.locator('[data-region="then"]')).toHaveCount(0);
		await card.evaluate((el) => Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)));
		// The card moves nothing (read before the still's resize, which is the page's, not the card's).
		expect(
			await tv.evaluate(() => (window as unknown as { cls: number }).cls),
			`T-03 moved: ${await tv.evaluate(() => (window as unknown as { shifts: string[] }).shifts.join(' | '))}`
		).toBe(0);
		if (OUT) {
			await tv.screenshot({ path: `${OUT}/tv-1920-card.png` });
			await tv.setViewportSize({ width: 1280, height: 720 });
			await tv.waitForTimeout(200);
			await tv.screenshot({ path: `${OUT}/tv-1280-card.png` });
			await tv.setViewportSize({ width: 1920, height: 1080 });
		}
		// Then the song itself, on stage.
		await expect(tv.locator('main[data-ui="enc-tv"][data-screen="T-04"]')).toBeVisible({ timeout: 30_000 });
	} finally {
		await worker.stop();
	}
});
