// Phone screens that said something untrue or ran off the screen (#4598, #4599, #4600): the join page at 360 with text
// at 130 %, a Search card for a song that failed to make, and Room settings' TV check with no TV. (#4597's "On the TV
// now" is gone, #5195.)
import type { Page } from '@playwright/test';
import { en } from '$lib/copy/en';
import { enSongTags } from '$lib/copy/en-song-tags';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const bigText = () => {
	const d = JSON.parse(localStorage.getItem('enc-device') ?? '{}') as Record<string, unknown>;
	localStorage.setItem('enc-device', JSON.stringify({ ...d, v: 1, textSize: 130 }));
};
const overflow = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth);

test('#4598: at 360 with text at 130 %, a 16-character name stays inside the join page', async ({ world, browser }) => {
	const context = await browser.newContext({ viewport: { width: 360, height: 800 }, baseURL: world.baseURL });
	try {
		const page = await context.newPage();
		await page.addInitScript(bigText);
		await page.goto(`/join/${encodeURIComponent(world.code)}`);
		await expect(page.locator('html')).toHaveAttribute('data-text', '130');
		const field = page.getByLabel(en.join.name.label);
		await field.fill('Bartholomew-Anne');
		const form = page.locator('[data-region="join-form"]');
		await expect(form.locator('.preview')).toContainText('Bartholomew-Anne');
		expect(await overflow(page), 'the page scrolls sideways').toBe(0);
		const right = async (sel: string) => (await form.locator(sel).first().boundingBox())!;
		for (const sel of ['input', '.preview']) {
			const box = await right(sel);
			expect(box.x + box.width, `${sel}'s right edge`).toBeLessThanOrEqual(360);
		}
	} finally {
		await context.close();
	}
});

test("#4599: a Search card for a song that fails to make stops saying it's getting ready, without a reload", async ({
	world
}) => {
	test.setTimeout(120_000);
	await startFakeWorker(world, { fail: 'stems' });
	const phone = await world.openPhone('Kai');
	await phone.goto('/search?q=bohemian');
	const card = phone.locator(`[data-region="search-results"] ${SEL.songCard}`, { hasText: /bohemian/i }).first();
	await card.locator('> button[data-kind]').first().click();
	// The make fails within seconds; the card follows the song's live state, as the Now bar does.
	await expect(card).toContainText(enSongTags.cant, { timeout: 60_000 });
	// #5160: no clock tag, with a make time or without one.
	await expect(card).not.toContainText(/\d+ min|To make/);
});

test('#4600: with no TV, the TV check reads Not ready beside the subject, never "The TV is connected"', async ({
	world
}) => {
	const phone = await world.openPhone('Sam');
	await phone.goto('/room');
	const row = phone.locator('[data-check="tv"]');
	await expect(row).toContainText(en.room.check.pill.notReady);
	await expect(row.locator('.name')).toHaveText(en.room.check.tv.name);
	await expect(row).not.toContainText('connected');
});
