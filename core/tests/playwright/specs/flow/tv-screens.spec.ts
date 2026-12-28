// #4469 (05 §4.6), part 2: the TV screens a copy and a dropped TV show, on a real room. The host's open screen row (C-08)
// sets a copy to Up next (T-13), then Lyrics (T-14), then forgets it, and the copy shows it was shut out (T-15)
// until the host lets it back in. A TV whose network drops shows it can't reach the box (T-16), and leaves it when
// the network is back. The TV screens carry `data-screen`, so they need no stand-in in world/flow-room.ts.
import type { Browser, Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { openScreenRow, screenRows, showsPicker } from '../../world/screens';
import { soundOn } from '../../world/tv-room';
import { en } from '$lib/copy/en';

const k = en.room.screen;
const ks = en.room.screens;

/** A screen on the room's /tv page, online, with sound already allowed so T-07 never stands in for it. */
async function openScreen(browser: Browser, world: World, seat = false): Promise<Page> {
	const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
	if (seat) await ctx.addCookies([world.tvCookie]);
	const page = await ctx.newPage();
	await page.addInitScript(soundOn);
	await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	await expect(page.locator('main.scene')).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	return page;
}

test('A copy set to Up next, then Words only, then removed and let back in (T-13, T-14, T-15)', async ({
	world,
	browser
}) => {
	test.setTimeout(120_000);
	await openScreen(browser, world, true);
	const copy = await openScreen(browser, world);
	const host = await world.openPhone('Alex');
	await world.becomeHost(host);
	await expect.poll(async () => (await screenRows(host)).length).toBe(2);
	const row = (await screenRows(host)).find((r) => !r.isTv)!;

	const open = await openScreenRow(host, row.name);
	await showsPicker(open).filter({ hasText: k.board }).click();
	await expectScreen(copy, 'T-13');
	await showsPicker(open).getByText(k.words, { exact: true }).click();
	await expectScreen(copy, 'T-14');

	// The copy is told once the forget's Undo window and its grace have passed (about 12 s, ws/tv.ts).
	await open.getByRole('button', { name: k.forget }).click();
	await open.getByRole('button', { name: k.forgetAct, exact: true }).click();
	await expect(copy.locator('main.scene[data-screen="T-15"]')).toBeVisible({ timeout: 20_000 });
	await expectScreen(copy, 'T-15');
	await host.goto('/room/screens');
	await host.getByRole('button', { name: ks.letBack }).first().click();
	await expect(copy.locator('main.scene')).not.toHaveAttribute('data-screen', 'T-15', { timeout: 10_000 });
});

test("The TV's network drops: it can't reach the box (T-16), and is back once the network is", async ({
	world,
	browser
}) => {
	const tv = await openScreen(browser, world, true);
	await tv.context().setOffline(true);
	// T-16 waits 3 s offline (OFFLINE_SCREEN_MS), after the socket notices it is gone.
	await expect(tv.locator('main.scene[data-screen="T-16"]')).toBeVisible({ timeout: 30_000 });
	await expectScreen(tv, 'T-16');
	await tv.context().setOffline(false);
	await expect(tv.locator('main.scene')).toHaveAttribute('data-connection', 'online', { timeout: 30_000 });
	await expect(tv.locator('main.scene')).not.toHaveAttribute('data-screen', 'T-16');
});
