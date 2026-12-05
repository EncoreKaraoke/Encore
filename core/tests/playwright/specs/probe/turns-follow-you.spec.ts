// A kept person who comes back on another phone while their night still holds turns gets the name and the turns,
// not "That name is taken" and a second self. Proposal 30 v2, PR 1. See docs/SERVER.md#kept-people.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { openQueue, queueReady, readySong, singOnce, transportTap } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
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
		await theo.goto('/settings/you');
		await theo.getByRole('switch', { name: 'Keep on this phone' }).click();
		await expect(theo.getByRole('switch', { name: 'Keep on this phone' })).toBeChecked();
		const device = (await theo.context().cookies()).find((c) => c.name === 'encore_device');
		expect(device).toBeTruthy();

		// Maya's song is next; Theo queues two behind it. Maya pauses once hers starts, so Theo's stay queued.
		const maya = await world.openPhone('Maya');
		await queueReady(maya, 'bohemian');
		await theo.goto('/');
		await queueReady(theo, 'believin');
		await queueReady(theo, 'prayer');
		await maya.goto('/');
		await expect(maya.locator(SEL.npStripTitle).first()).toContainText('bohemian', { timeout: 30_000 });
		await transportTap(maya, 'playPause');

		// Another phone, holding only Theo's device cookie: what a login on a new phone will give it.
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
		await ctx.addCookies([{ ...device!, sameSite: 'Lax' }]);
		const again = await ctx.newPage();
		// G-03 Welcome back at the QR's address (D-33).
		await again.goto(`/join/${encodeURIComponent(world.code)}`);
		await expect(again.getByRole('heading', { name: en.join.back.title('Theo') })).toBeVisible();
		await again.getByRole('button', { name: en.join.back.cta }).click();
		await again.locator(SEL.search).waitFor();
		const me = (await again.request.get('/api/me').then((r) => r.json())) as { singer: { displayName: string } };
		expect(me.singer.displayName).toBe('Theo');

		// His turns are this phone's now: the Queue says he's next.
		await openQueue(again);
		await expect(again.locator(SEL.queueMyCard)).toContainText('You’re next');
		await expect(again.locator(SEL.queueMyCard)).toContainText('believin');
		await again.screenshot({ path: testInfo.outputPath('turns-follow-you-390.png') });
		await again.setViewportSize({ width: 320, height: 568 });
		await again.screenshot({ path: testInfo.outputPath('turns-follow-you-320.png') });
		await ctx.close();
	} finally {
		await worker.stop();
	}
});
