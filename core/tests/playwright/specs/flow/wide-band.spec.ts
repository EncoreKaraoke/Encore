// ENC-NGW-003 on an ENCORE_FIXTURES=1 build: the band at rest and Now grown in place over the centre column.
// `theo&host=none`: Theo's Mr Brightside on stage, Sam 3rd in the line, no host, so Key and Guide are the room's.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';

const BAND = '[data-band="rest"]';
const NOWV = '[data-region="now-in-place"]';
const PANE = '[data-region="line-pane"]';
const song = (page: Page) => page.getByRole('button', { name: 'Mr Brightside. Open Now' });
const top = (page: Page, sel: string) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().top);

async function open(page: Page, w: number, h: number) {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: w, height: h });
	await page.goto('/?at=theo&host=none');
	await expect(page.locator(BAND)).toBeVisible({ timeout: 15_000 });
}

test('AT-W-08: the band shows the live song and your status with Pause · Key · Guide · Clap', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 1180, 820);
	const band = page.locator(BAND);
	await expect(song(page)).toContainText("You're 3rd");
	await expect(band.getByRole('button', { name: 'Pause' })).toBeVisible();
	await expect(band.getByText('Key', { exact: true })).toBeVisible();
	await expect(band.getByRole('radio', { name: 'Low' })).toBeVisible();
	await expect(band.locator('[data-rx="clap"]')).toBeVisible();
	// One row from 64em: the song and the controls share a line.
	const songTop = await top(page, `${BAND} .bsong`);
	expect(Math.abs(songTop - (await top(page, `${BAND} .bctl`)))).toBeLessThan(16);

	// Under 64em: two rows, Guide as one pill that opens Now.
	await page.setViewportSize({ width: 820, height: 1180 });
	await expect(band.getByRole('radio', { name: 'Low' })).toHaveCount(0);
	await expect(band.getByRole('button', { name: 'Guide: Low. Change' })).toHaveText('Guide · Low');
	expect(await top(page, `${BAND} .bctl`)).toBeGreaterThan((await top(page, `${BAND} .bsong`)) + 30);
	await band.getByRole('button', { name: 'Guide: Low. Change' }).click();
	await expect(page.locator(NOWV)).toBeVisible();
});

test('AT-W-09: the song or ⌃ grows Now in place; the Line stays and the route stays', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 1180, 820);
	const pane = await page.locator(PANE).boundingBox();
	await song(page).click();
	const nowv = page.locator(NOWV);
	await expect(nowv).toBeVisible();
	await expect(nowv.getByRole('heading', { name: 'Mr Brightside' })).toBeVisible();
	await expect(nowv.getByRole('radio', { name: 'Low' })).toBeVisible();
	// r6 spot-now: your status under the byline, then Report a problem.
	await expect(nowv.locator('[data-now-status]')).toHaveText("You're 3rd · in 2 songs");
	await expect(nowv.getByRole('button', { name: 'Report a problem' })).toBeVisible();
	await expect(page.locator(BAND)).toBeHidden();
	expect(new URL(page.url()).pathname).toBe('/');
	const after = await page.locator(PANE).boundingBox();
	expect(after?.x).toBe(pane?.x);
	expect(after?.y).toBe(pane?.y);
	// Back shrinks it to the band; ⌃ grows it again.
	await page.goBack();
	await expect(nowv).toHaveCount(0);
	await page.locator(BAND).getByRole('button', { name: 'Now', exact: true }).click();
	await expect(nowv).toBeVisible();
	expect(new URL(page.url()).pathname).toBe('/');
});

// The fixture's song on stage carries the prototype's range, G#3–C5 (ENC-NGW-012).
test('AT-W-33: from 73.75em the band shows Range with its mini bar and opens Now; under it, no Range', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, 1180, 820);
	const range = page.locator(BAND).getByRole('button', { name: 'Range G#3 to C5. Open Now' });
	await expect(range).toBeVisible();
	await expect(range).toHaveText('G#3–C5');
	await expect(range.locator('.mbar i')).toBeVisible();
	await range.click();
	await expect(page.locator(NOWV)).toBeVisible();
	await page.goBack();
	await expect(page.locator(BAND)).toBeVisible();
	await page.setViewportSize({ width: 1179, height: 820 });
	await expect(range).toBeHidden();
	await page.setViewportSize({ width: 820, height: 1180 });
	await expect(page.locator('[data-band-range]')).toHaveCount(0);
});

// Committed baselines, checked against r6 `spot-rest`, `spot-now` and `spot-now-restart` in the PR that changes them.
// The progress lines and the time left move with the song, so they are masked.
test('the band (one row at 1180, two at 820) and Now in place match their baselines', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 1180, 820);
	const band = page.locator(BAND);
	const shot = { animations: 'disabled' as const, mask: [page.locator(`${BAND} .bprog`)] };
	await expect(band).toHaveScreenshot('band-1180x820.png', shot);
	await page.setViewportSize({ width: 820, height: 1180 });
	await expect(band.getByRole('button', { name: 'Guide: Low. Change' })).toBeVisible();
	await expect(band).toHaveScreenshot('band-820x1180.png', shot);

	await page.setViewportSize({ width: 1180, height: 820 });
	await song(page).click();
	const nowv = page.locator(NOWV);
	await expect(nowv.getByRole('button', { name: 'Close' })).toBeFocused();
	const moving = { animations: 'disabled' as const, mask: [nowv.locator('.prog'), nowv.locator('.time')] };
	await expect(page).toHaveScreenshot('now-in-place-1180x820.png', moving);
	await nowv.getByRole('button', { name: 'Restart' }).click();
	await expect(nowv.getByRole('group', { name: 'Restart' })).toBeVisible();
	await expect(page).toHaveScreenshot('now-in-place-restart-1180x820.png', moving);
});

test('AT-W-10: Escape closes Now with focus back on the band; Restart asks under the transport', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await open(page, 1180, 820);
	await song(page).click();
	const nowv = page.locator(NOWV);
	await expect(nowv.getByRole('button', { name: 'Close' })).toBeFocused();
	// Tab stays inside while it is open.
	for (let i = 0; i < 20; i++) await page.keyboard.press('Tab');
	expect(await page.evaluate(() => !!document.activeElement?.closest('[data-region="now-in-place"]'))).toBe(true);

	await nowv.getByRole('button', { name: 'Restart' }).click();
	const ask = nowv.getByRole('group', { name: 'Restart' });
	await expect(ask).toContainText('Start Mr Brightside again from the top?');
	expect(await top(page, `${NOWV} .ask`)).toBeGreaterThan(await top(page, `${NOWV} .pbb >> nth=0`));
	await ask.getByRole('button', { name: 'Cancel' }).click();
	await expect(ask).toHaveCount(0);

	await page.keyboard.press('Escape');
	await expect(nowv).toHaveCount(0);
	await expect(song(page)).toBeFocused();
});

test('#6040: a cold /now on the canvas is Now in place over Discover, no side panel; closing it is home', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto('/now?at=theo&host=none');
	const nowv = page.locator(NOWV);
	await expect(nowv.getByRole('heading', { name: 'Mr Brightside' })).toBeVisible({ timeout: 15_000 });
	await expect(nowv.locator('[data-now-status]')).toHaveText("You're 3rd · in 2 songs");
	await expect(page.locator('[data-region="side-panel"]')).toBeHidden();
	await nowv.getByRole('button', { name: 'Close' }).click();
	await expect(nowv).toHaveCount(0);
	await expect(page).toHaveURL(/\/$/);
	await expect(page.locator(BAND)).toBeVisible();
});
