// A kept person who comes back on another phone while their night still holds turns gets the name and the turns,
// not "That name is taken" and a second self. Proposal 30 v2, PR 1. See docs/SERVER.md#kept-people.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { openLine, queueReady, readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { sendPlayerCommand, serverPlayback, stageClear } from './audio-probe-support';
import { en } from '$lib/copy/en';

test('Theo returns on another phone and his two queued songs come with him', async ({ world, browser }, testInfo) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world);
	try {
		await world.openTv();
		const theo = await world.openPhone('Theo');
		for (const q of ['caroline', 'believin', 'bohemian', 'prayer']) await readySong(world, theo, q);
		await theo.goto('/');
		await singOnce(theo, 'caroline');
		// Kept on this phone, as G-31's Keep sets it (ENC-YOU-090 deleted the old You page).
		expect((await theo.request.post('/api/me/keep')).ok()).toBe(true);
		const device = (await theo.context().cookies()).find((c) => c.name === 'encore_device');
		expect(device).toBeTruthy();
		// His first song over, so the next one on stage is Maya's.
		await stageClear(world.baseURL);

		// Maya's song is next; Theo queues two behind it. Maya pauses once hers starts, so Theo's stay queued.
		const maya = await world.openPhone('Maya');
		await queueReady(maya, 'bohemian');
		await theo.goto('/');
		await queueReady(theo, 'believin');
		await queueReady(theo, 'prayer');
		// Her song on stage, read from the server (her phone may be on `/turn`), then paused over the socket.
		await expect
			.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying, { timeout: 30_000 })
			.toBe(true);
		await sendPlayerCommand(maya, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);

		// Another phone, holding only Theo's device cookie: what a login on a new phone will give it.
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
		await ctx.addCookies([{ ...device!, sameSite: 'Lax' }]);
		const again = await ctx.newPage();
		// G-03 Welcome back at the QR's address (D-33).
		await again.goto(`/join/${encodeURIComponent(world.code)}`);
		await expect(again.getByRole('heading', { name: en.join.back.title('Theo') })).toBeVisible();
		await again.getByRole('button', { name: en.join.back.cta }).click();
		await again.locator(SEL.discover).waitFor({ state: 'attached' });
		const me = (await again.request.get('/api/me').then((r) => r.json())) as { singer: { displayName: string } };
		expect(me.singer.displayName).toBe('Theo');

		// His turns are this phone's now: The line (G-20, Now's on a phone, ENC-NGBE-090) draws both as his own rows,
		// believin next. Mine, because Everyone lists only round-placed turns (G-20 §4) and prayer is his next round's.
		await openLine(again);
		const line = again.locator('[data-region="line"]');
		await expect(line.locator('[data-line-row].mine', { hasText: 'believin' })).toHaveCount(1);
		await line.getByRole('button', { name: en.line.mineN(2) }).click();
		// Mine's rows drop the `.mine` tint (every row there is his), so read the view itself.
		const mine = line.locator('[data-view="mine"] [data-line-row]');
		await expect(mine).toHaveCount(2);
		await expect(mine.first()).toContainText('believin');
		await expect(mine.nth(1)).toContainText('prayer');
		await again.screenshot({ path: testInfo.outputPath('turns-follow-you-390.png') });
		await again.setViewportSize({ width: 320, height: 568 });
		await again.screenshot({ path: testInfo.outputPath('turns-follow-you-320.png') });
		await ctx.close();
	} finally {
		await worker.stop();
	}
});
