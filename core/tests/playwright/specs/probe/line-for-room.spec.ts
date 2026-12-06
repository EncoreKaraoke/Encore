// "Everyone sings" (D-12 `forRoom`) on the Line: your own row's ⋯ makes your song the room's, the row shows the People
// icon on everyone's phone, and "Just me" takes it back. Someone else's row never offers it.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openLine, queueReady, readySong } from '../../world/actors';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const row = (page: Page, song: RegExp) => page.locator('[data-view="everyone"] li').filter({ hasText: song });
const more = (page: Page, song: RegExp) => row(page, song).getByRole('button', { name: /^More for / });

test('your own row`s ⋯ makes your song everyone`s, tagged on every phone, and Just me takes it back', async ({
	world
}, testInfo) => {
	test.setTimeout(4 * 60_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const ana = await world.openPhone('Ana');
		const theo = await world.openPhone('Theo');
		for (const q of ['caroline', 'believin']) await readySong(world, ana, q);
		// Theo's first, so Ana's is waiting whether or not his starts (the op is for a waiting turn only).
		await queueReady(theo, 'believin');
		await queueReady(ana, 'caroline');
		for (const p of [ana, theo]) await openLine(p);
		const caroline = /Caroline/i;

		await more(ana, caroline).click();
		const item = ana.getByRole('menuitem', { name: 'Everyone sings' });
		await expect(item).toBeVisible();
		await ana.screenshot({ path: testInfo.outputPath('for-room-menu.png') });
		await item.click();
		for (const p of [ana, theo])
			await expect(row(p, caroline).getByRole('img', { name: 'Everyone sings' })).toBeVisible();
		await ana.screenshot({ path: testInfo.outputPath('for-room-ana.png') });
		await theo.screenshot({ path: testInfo.outputPath('for-room-theo.png') });

		// Theo's ⋯ on Ana's row has no Everyone item: only its singer may say so.
		const theoMore = more(theo, caroline);
		if (await theoMore.count()) {
			await theoMore.click();
			await expect(theo.getByRole('menuitem', { name: /Everyone sings|Just me/ })).toHaveCount(0);
			await theo.keyboard.press('Escape');
		}

		await more(ana, caroline).click();
		await ana.getByRole('menuitem', { name: 'Just me' }).click();
		for (const p of [ana, theo]) await expect(row(p, caroline).locator('[data-for-room]')).toHaveCount(0);
	} finally {
		await worker.stop().catch(() => {});
	}
});
