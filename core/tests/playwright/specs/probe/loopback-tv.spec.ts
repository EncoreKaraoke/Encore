// #5273 ruling 2: a box whose only address is loopback has nothing a phone can open, so its TV draws no QR and no
// "go to" address; where the plate was it says it can't show a join code. The room code still shows.
import { test, expect } from '../../world/fixtures';
import { NO_LAN } from '../../world/core';
import { t } from '$lib/copy/en-tv';

test.use({ coreEnv: NO_LAN });

test('a TV on a loopback-only box shows no QR, says it can’t show a join code, and keeps the room code', async ({
	world
}) => {
	const tv = await world.openTv();
	const screen = tv.locator('[data-screen="T-01"]');
	await expect(screen.locator('[data-join="none"]')).toHaveText(t.tv.join.none);
	await expect(screen.locator('.plate')).toHaveCount(0);
	await expect(screen).not.toContainText('127.0.0.1');
	// Nothing to scan, so the hero doesn't ask for it.
	await expect(screen).not.toContainText(t.tv.t01.hero);
	await expect(screen).toContainText(t.tv.code(world.code));
});

test.describe('past the warm-up', () => {
	// The fixture door (D-32) puts the lobby past its warm-up, where the corner replaces the join card.
	test.use({ coreEnv: { ENCORE_FIXTURES: '1', ...NO_LAN } });
	test('with no QR, the corner is "Join" and the room code, once', async ({ world, browser }) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL });
		const tv = await ctx.newPage();
		await tv.goto('/tv?ui=next&at=jo&state=T-02');
		const corner = tv.locator('[data-screen="T-02"] [data-corner-qr]');
		await expect(corner.locator('[data-tv-code]')).toHaveCount(1);
		// The fixture room's code, spaced: "Join" and it, nothing else.
		await expect(corner).toHaveText(new RegExp(`^\\s*${t.tv.join.label}\\s*\\S+ \\S+\\s*$`));
		await expect(corner.locator('[data-join="none"], .plate')).toHaveCount(0);
		await ctx.close();
	});
});
