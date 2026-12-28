// ENC-NGW-002 on an ENCORE_FIXTURES=1 build: the canvas's shared pieces (wide.md §2): a confirm asked in place
// (AT-W-05; on Account since ENC-NGSET-011), the toast slot above the band (AT-W-06) and the connection line on the band's top edge (AT-W-07).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';
import { deviceWords } from '$lib/components/enc/device-words';

const BAND = '[data-region="nowbar"]';
const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

async function open(page: Page, path = '/', w = 1180, h = 820) {
	await page.setViewportSize({ width: w, height: h });
	await page.goto(`${path}?at=arrive&state=joined`);
	await expect(page.locator('[data-region="top-band"]')).toBeVisible({ timeout: 15_000 });
}

test('AT-W-05: a confirm asks in its row, Cancel and yes share one top and height, focus on Cancel; Cancel puts it back', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	// ENC-NGSET-011: You's exits left for Profile and Account; Account's Sign out other phones (a login's) is a
	// destructive row's pair.
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto('/you/account?at=theo&state=login');
	// Account on Profile's right side (ENC-NGSET-015); hydrated once Profile's heading has focus.
	await expect(page.locator('[data-screen="G-31"]')).toBeVisible({ timeout: 15_000 });
	await expect(page.getByRole('heading', { level: 1, name: en.nav.profile })).toBeFocused({ timeout: 15_000 });
	// The row, not the pair's yes.
	const row = page.locator('button.setr', { hasText: deviceWords(en.you.account.signOut) });
	await row.click();
	const pair = page.locator('[data-region="confirm-pair"]');
	await expect(pair).toContainText(deviceWords(en.you.account.signOutConfirm.title));
	// In place: no sheet, and the row has given way to the ask.
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await expect(row).toHaveCount(0);
	const cancel = pair.locator('[data-cancel]');
	const yes = pair.locator('[data-confirm]');
	await expect(cancel).toBeFocused();
	const [c, y] = [(await cancel.boundingBox())!, (await yes.boundingBox())!];
	expect(Math.abs(c.y - y.y)).toBeLessThan(0.5);
	expect(Math.abs(c.height - y.height)).toBeLessThan(0.5);
	await cancel.click();
	await expect(pair).toHaveCount(0);
	await expect(row).toBeFocused();
	// Escape cancels too.
	await row.click();
	await page.keyboard.press('Escape');
	await expect(pair).toHaveCount(0);
	await expect(row).toBeFocused();
});

test('AT-W-05: one ask at a time; a second row’s ask puts the first row back', async ({ world }) => {
	const page = await world.openPhone('Sam');
	// Theo's world with a login (kept), so Account shows Log out and Delete your history (ENC-NGSET-011).
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto('/you/account?at=theo&state=login');
	await expect(page.getByRole('heading', { level: 1, name: en.nav.profile })).toBeFocused({ timeout: 15_000 });
	const logout = page.locator('button[data-confirm-row]', { hasText: deviceWords(en.you.home.logout) });
	const delhist = page.locator('button[data-confirm-row]', { hasText: en.you.home.delhist });
	const ask = page.locator('[data-confirm-row="open"]');
	await logout.click();
	await expect(ask).toContainText(deviceWords(en.confirm.logout.title));
	await delhist.click();
	await expect(ask).toHaveCount(1);
	await expect(ask).toContainText(en.confirm.delhist.title);
	await expect(logout).toBeVisible();
	await expect(ask.getByRole('button', { name: en.state.cancel })).toBeFocused();
});

test('AT-W-06: a toast shows in one slot just above the band at the centre’s left edge, at most 24rem wide', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page);
	await page.locator('[data-region="discover"] [data-song-id] > button[data-kind="add"]').first().click();
	const shown = toast(page).locator('[data-region="toast"]');
	await expect(shown).toBeVisible({ timeout: 10_000 });
	const band = await box(page, BAND);
	const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
	// Once the slide-in settles.
	const bottom = async () => {
		const b = (await shown.boundingBox())!;
		return b.y + b.height;
	};
	await expect.poll(bottom).toBeLessThanOrEqual(band.y);
	const t = (await shown.boundingBox())!;
	expect(t.x).toBeCloseTo(rem, 0);
	expect(t.width).toBeLessThanOrEqual(24 * rem + 0.5);
	expect(band.y - (t.y + t.height)).toBeLessThan(rem);
});

test('AT-W-07: offline, "Reconnecting…" rides the band’s top edge, no phone plate; it clears on reconnect', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page);
	await page.waitForLoadState('networkidle');
	await page.context().setOffline(true);
	const line = page.locator('[data-region="conn-line"]');
	await expect(line).toHaveText(en.state.conn.chip, { timeout: 10_000 });
	const [l, band] = [(await line.boundingBox())!, await box(page, BAND)];
	// It covers the band's hairline, so allow that 1px.
	expect(Math.abs(l.y + l.height - band.y)).toBeLessThanOrEqual(1.5);
	expect(l.width).toBeCloseTo(band.width, 0);
	await expect(page.locator('[data-region="conn-banner"]:visible')).toHaveCount(0);
	// The words are read once, from the shell's status line.
	await expect(page.locator('[data-region="conn-status"]')).toHaveText(en.state.conn.chip);
	await page.context().setOffline(false);
	await expect(line).toHaveCount(0, { timeout: 15_000 });
});

test('ENC-NGW-002: under 37.5em the phone keeps its confirm sheet and its connection plate', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 390, height: 844 });
	// Account's Sign out other phones (a login's), a destructive row's confirm (ENC-NGSET-011 moved You's exits).
	await page.goto('/you/account?at=theo&state=login');
	await page.locator('button.setr', { hasText: en.you.account.signOut }).click();
	await expect(page.getByRole('alertdialog')).toContainText(en.you.account.signOutConfirm.title);
	await expect(page.locator('[data-region="confirm-pair"]')).toHaveCount(0);
});

// The PR's frames: WIDE_SHARED_SHOTS=<dir> writes them at wide.md's two shot sizes; any other run skips this.
test('frames: confirm in place, toast and reconnecting at 1180 × 820 and 820 × 1180', async ({ world }) => {
	const dir = process.env.WIDE_SHARED_SHOTS;
	test.skip(!dir, 'WIDE_SHARED_SHOTS not set');
	const page = await world.openPhone('Sam');
	for (const [w, h] of [
		[1180, 820],
		[820, 1180]
	] as const) {
		await page.setViewportSize({ width: w, height: h });
		await page.goto('/you/account?at=theo&state=login');
		await page.locator('button.setr', { hasText: deviceWords(en.you.account.signOut) }).click();
		await expect(page.locator('[data-region="confirm-pair"]')).toBeVisible();
		await page.screenshot({ path: `${dir}/confirm-${w}.png`, animations: 'disabled' });
		await open(page, '/', w, h);
		await page.locator('[data-region="discover"] [data-song-id] > button[data-kind="add"]').first().click();
		await expect(toast(page).locator('[data-region="toast"]')).toBeVisible({ timeout: 10_000 });
		await page.screenshot({ path: `${dir}/toast-${w}.png`, animations: 'disabled' });
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-line"]')).toBeVisible({ timeout: 10_000 });
		await page.screenshot({ path: `${dir}/offline-${w}.png`, animations: 'disabled' });
		await page.context().setOffline(false);
		await expect(page.locator('[data-region="conn-line"]')).toHaveCount(0, { timeout: 15_000 });
	}
});
