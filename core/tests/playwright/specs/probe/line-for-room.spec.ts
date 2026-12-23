// "Everyone sings" (D-12 `forRoom`) on the Line: your own row's ⋯ makes your song the room's, the row shows the People
// icon on everyone's phone, and "Just me" takes it back. Someone else's row never offers it. On stage the tag stays,
// on the Now bar and the song card (#2982).
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openLine, queueReady, readySong } from '../../world/actors';
import type { Page } from '@playwright/test';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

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

// #2982: the tag goes on stage with the song. The TV says "Everyone's up" (p41-everyones-up.spec.ts); the phones keep
// the row's People icon after the title, on the Now bar and the drawer's song card, and in their names.
test('a room song on stage keeps its People tag on the Now bar and the song card (#2982)', async ({
	world
}, testInfo) => {
	test.setTimeout(4 * 60_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const ana = await world.openPhone('Ana');
		const theo = await world.openPhone('Theo');
		for (const q of ['caroline', 'believin']) await readySong(world, ana, q);
		await world.openTv();
		await queueReady(theo, 'believin');
		await queueReady(ana, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).toBeTruthy();
		await openLine(ana);
		const caroline = /Caroline/i;
		await more(ana, caroline).click();
		await ana.getByRole('menuitem', { name: 'Everyone sings' }).click();
		await expect(row(ana, caroline).locator('[data-for-room]')).toHaveCount(1);

		// Maya watches from Discover (the singers are on their own /turn). Theo's song on stage carries no tag.
		const maya = await world.openPhone('Maya');
		const bar = maya.locator('[data-region="nowbar"]');
		await expect(bar).toContainText(/believin/i, { timeout: 15_000 });
		await expect(bar.locator('[data-for-room]')).toHaveCount(0);

		// Skip to Ana's: Maya's bar and card tag it, and say so in their names.
		await sendPlayerCommand(maya, { cmd: 'skip' });
		await expect(bar).toContainText(/caroline/i, { timeout: 15_000 });
		await expect(bar.locator('[data-for-room]')).toHaveCount(1);
		await expect(bar.getByRole('button', { name: /Caroline \(Everyone sings\)/i })).toHaveCount(1);
		await maya.screenshot({ path: testInfo.outputPath('room-song-bar.png') });
		await maya.goto('/now');
		const card = maya.locator('[data-now-card]');
		await expect(card).toContainText(/caroline/i, { timeout: 15_000 });
		// The title: the drawer card's h3, or Now's h2 on a phone (ENC-NGNOW-001).
		await expect(card.locator(':is(h2, h3)').getByRole('img', { name: 'Everyone sings' })).toBeVisible();
		await maya.screenshot({ path: testInfo.outputPath('room-song-card.png') });
	} finally {
		await worker.stop().catch(() => {});
	}
});
