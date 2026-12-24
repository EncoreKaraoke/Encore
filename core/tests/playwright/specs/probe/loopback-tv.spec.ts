// #5273 ruling 2 and TVS-52 (DL-BLD-170, #5420): a box whose only address is loopback has nothing a phone can open, so
// its TV draws no QR and no "go to" address. The plate keeps its box with the loading icon alone, no word; the room
// code still shows, once.
import { test, expect } from '../../world/fixtures';
import { NO_LAN } from '../../world/core';
import { t } from '$lib/copy/en-tv';

test.use({ coreEnv: NO_LAN });

test('a TV on a loopback-only box keeps the plate with the loading icon alone, and the room code', async ({
	world
}) => {
	const tv = await world.openTv();
	const screen = tv.locator('[data-screen="T-01"]');
	const plate = screen.locator('.plate');
	await expect(plate.locator('[data-join="none"]')).toHaveCount(1);
	await expect(plate).toHaveText('');
	await expect(plate.locator('svg.qr')).toHaveCount(0);
	await expect(screen).not.toContainText('127.0.0.1');
	// Nothing to scan, so the hero doesn't ask for it.
	await expect(screen).not.toContainText(t.tv.t01.hero);
	await expect(screen).toContainText(t.tv.code(world.code));
});

test.describe('past the warm-up', () => {
	// The fixture door (D-32) puts the room between songs: Between's QR box and the header's anchor (#6052).
	test.use({ coreEnv: { ENCORE_FIXTURES: '1', ...NO_LAN } });
	test("with no QR, Between's QR box keeps its plate (the loading icon) and the header the room code, once", async ({
		world,
		browser
	}) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL });
		const tv = await ctx.newPage();
		await tv.goto('/tv?ui=next&at=jo&state=T-02');
		const screen = tv.locator('[data-screen="T-02"]');
		await expect(screen.locator('[data-tv-code]')).toHaveCount(1);
		await expect(screen.locator('[data-tv-header] [data-tv-code]')).toHaveCount(1);
		await expect(screen.locator('[data-box="vis"] .plate [data-join="none"]')).toHaveCount(1);
		await ctx.close();
	});
});
