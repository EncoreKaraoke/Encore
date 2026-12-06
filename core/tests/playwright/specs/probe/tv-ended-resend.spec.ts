// #2154 (the TV switch): a song's `ended` is said once, by the TV's element. When the TV's socket is down at that
// moment, the new TV says it again on the next open, so the room moves on instead of waiting on a song that is over.
import type { WebSocketRoute } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { serverPlayback } from './audio-probe-support';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';

test("the TV's socket down as the song ends: the ended goes on the next open and the room moves on", async ({
	browser,
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 8 });
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	await ctx.addCookies([world.tvCookie]);
	await ctx.addInitScript(soundOn);
	try {
		const theo = await world.openPhone('Theo');
		const tv = await ctx.newPage();
		// The TV's socket goes through the test, which can cut it and hold the redial off.
		let down = false;
		const live: { page: WebSocketRoute; server: WebSocketRoute }[] = [];
		await tv.routeWebSocket(/\/ws\?/, (page) => {
			if (down) return void page.close();
			live.push({ page, server: page.connectToServer() });
		});
		let position = 0;
		const ends: string[] = [];
		tv.on('websocket', (ws) =>
			ws.on('framesent', (f) => {
				if (typeof f.payload !== 'string' || !f.payload.includes('"tv:telemetry"')) return;
				const e = JSON.parse(f.payload) as { status?: string; positionSec?: number };
				if (typeof e.positionSec === 'number') position = e.positionSec;
				if (e.status === 'ended') ends.push(f.payload);
			})
		);
		await tv.goto('/tv?ui=next');
		await readySong(world, theo, 'caroline');
		await queueReady(theo, 'caroline');
		await expect(tv.locator(STAGE)).toBeVisible({ timeout: 60_000 });
		const entry = (await serverPlayback(world.baseURL)).state.currentEntryId;
		expect(entry, 'a song is on').not.toBeNull();

		// Near the end, cut the socket and keep it down past the song's end.
		await expect.poll(() => position, { timeout: 30_000 }).toBeGreaterThan(5);
		down = true;
		for (const c of live.splice(0)) {
			await c.server.close();
			await c.page.close();
		}
		await tv.waitForTimeout(5_000);
		expect((await serverPlayback(world.baseURL)).state.currentEntryId, 'core still waits on the song').toBe(entry);

		down = false;
		await expect
			.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId, {
				timeout: 30_000,
				message: 'the room moved on from the song once the TV was back'
			})
			.not.toBe(entry);
		console.log(`ended frames sent: ${ends.length}`);
	} finally {
		await ctx.close();
		await worker.stop();
	}
});
