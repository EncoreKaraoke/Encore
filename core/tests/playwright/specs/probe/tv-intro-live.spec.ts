// D-37 in a real room (#3157): the singer's phone and the new TV say in their hellos that they show Start and the
// intro, so the song waits in it: the TV shows T-03 "Now singing" and the phone its You're up banner, whose tap opens Now's Start now, until it plays it (T-04).
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { NOW_SINGING, NOW_TURN, openNowFromBanner, queueReady, readySong, startFromNow } from '../../world/actors';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';

const TV = 'main.scene';

test("a live room's song waits in its intro on T-03 until the singer's phone taps Start", async ({
	browser,
	world
}) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	try {
		const theo = await world.openPhone('Theo');
		// "Tap only": no count on the phone, so the intro holds until Start (or the server's 30 s fallback).
		const res = await theo.request.put('/api/room/settings', { data: { patch: { autoStartSec: 0 } } });
		expect(res.status()).toBe(200);
		await ctx.addInitScript(soundOn);
		const tv = await ctx.newPage();
		await tv.goto('/tv?ui=next');
		await readySong(world, theo, 'caroline');
		await queueReady(theo, 'caroline');
		await expect(tv.locator(`${TV}[data-screen="T-03"]`)).toBeVisible({ timeout: 60_000 });
		// `turn.you-up` shows the You're up banner (#5900); its tap opens Now on the turn, where Start now is (#5906).
		await openNowFromBanner(theo, { timeout: 15_000 });
		const up = theo.locator(`${NOW_TURN} [data-now-turn="up"]`);
		await expect(up).toBeVisible({ timeout: 15_000 });
		await expect(tv.locator(`${TV}[data-screen="T-03"]`)).toBeVisible();
		await startFromNow(theo);
		await expect(tv.locator(`${TV}[data-screen="T-04"]`)).toBeVisible({ timeout: 15_000 });
		await expect(theo.locator(NOW_SINGING)).toBeVisible();
	} finally {
		await ctx.close();
		await worker.stop();
	}
});
