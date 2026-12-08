// ENC-YOU-129 (G-29 You; D-02, D-34, D-35; C-SET-01): You on a real build, previewed (DL-BLD-58).
// shortcut: no fixtures run in this build, so the `?at=` states are reached through the real APIs (take host, keep);
// AT-04's parity pairs run once G-29's switch PR serves /you unpreviewed; G-30 to G-37's own pages are their PRs'.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const h = en.you.home;
const YOU = '[data-screen="G-29"]';
const roomRow = (page: Page) => page.locator(`${YOU} [data-region="group-room"]`);
const about = (page: Page) => page.locator(`${YOU} [data-region="group-about"]`);
const leave = (page: Page) => page.locator(`${YOU} [data-region="group-leave"]`);

const shot = async (page: Page, name: string) => {
	const dir = process.env.YOU_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

test.describe('previewed', () => {
	test('G-29-AT-01, AT-10: at 320 and 130 % Room settings is in view; the chip names you, with no Host label', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto('/you');
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(page.locator(`${YOU} h1`)).toHaveText(h.title);
		await expect(page.locator(`${YOU} h1`)).toBeFocused();
		await expect(roomRow(page).getByText(h.roomSettings)).toBeInViewport();
		const chip = page.locator(`${YOU} [data-region="me"]`);
		await expect(chip).toContainText('Sam');
		await expect(chip).not.toContainText(en.singer.you);
		await expect(chip.getByText(en.singer.host, { exact: true })).toHaveCount(0);
		await shot(page, 'you-320-130');
		await page.evaluate(() => delete document.documentElement.dataset.text);
		for (const [width, height] of [
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await shot(page, `you-${width}x${height}`);
		}
	});

	test('G-29-AT-05: the Room settings line follows the host; Account says Tonight, then Kept, with a Log out row', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		await page.goto('/you');
		// R5-40: no host, no second line.
		await expect(roomRow(page).locator('small')).toHaveCount(0);
		await expect(about(page)).toContainText(h.accountTonight);
		await expect(leave(page).getByText(h.logout)).toHaveCount(0);
		await expect(leave(page).getByText(h.delhist)).toHaveCount(0);
		await shot(page, 'you-390-default');

		// You take host: the line says so, and the chip shows Host.
		expect((await page.request.post('/api/room/host', { data: {} })).ok()).toBe(true);
		await expect(roomRow(page)).toContainText(h.roomYouHost);
		await expect(page.locator(`${YOU} [data-region="me"]`)).toContainText(en.singer.host);

		// Someone else is host: their name, no " · 0 locked".
		const bo = await world.openPhone('Bo');
		expect((await page.request.delete('/api/room/host', { data: {} })).ok()).toBe(true);
		expect((await bo.request.post('/api/room/host', { data: {} })).ok()).toBe(true);
		await expect(roomRow(page)).toContainText(h.roomOtherHost('Bo', 0));
		await expect(roomRow(page)).not.toContainText('locked');

		// Kept on this phone: Account says Kept, Log out shows, and Delete history waits at 0 nights.
		expect((await page.request.post('/api/me/keep', { data: {} })).ok()).toBe(true);
		await page.reload();
		await expect(about(page)).toContainText(h.accountKept);
		await expect(leave(page).getByText(h.logout)).toBeVisible();
		const delhist = leave(page).locator('[data-row="delhist"]');
		await expect(delhist).toContainText(h.noHistory);
		await expect(delhist.getByRole('button')).toBeDisabled();
	});

	test('G-29-AT-06: Bigger text sets data-text 130 and says Saved; a reload keeps it', async ({ world }) => {
		const page = await world.openPhone('Cy');
		await page.goto('/you');
		const toggle = page.locator(YOU).getByRole('switch', { name: new RegExp(h.bigText) });
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await expect(page.locator('html')).toHaveAttribute('data-text', '130');
		await expect(page.locator(YOU).getByRole('status').filter({ hasText: en.state.saved })).toBeVisible();
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('data-text', '130');
		await expect(page.locator(YOU).getByRole('switch', { name: new RegExp(h.bigText) })).toHaveAttribute(
			'aria-checked',
			'true'
		);
	});

	test('G-29-AT-09: offline, Leave waits and says why; Bigger text still toggles', async ({ world }) => {
		const page = await world.openPhone('Di');
		await page.goto('/you');
		await expect(page.locator(YOU)).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		// Lean P3 (#3706): Leave dims and keeps its helper; a tap says why in a toast, and opens no confirm.
		const leaveRow = leave(page).locator('[data-row="leave"] button');
		await expect(leaveRow).toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });
		await expect(leave(page)).not.toContainText(en.state.conn.wait);
		// `force`: Playwright won't tap an aria-disabled control, which is the tap P3 answers.
		await leaveRow.click({ force: true });
		await expect(page.locator('[data-sonner-toaster]').getByText(en.state.conn.tapToast)).toBeVisible();
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		const toggle = page.locator(YOU).getByRole('switch', { name: new RegExp(h.bigText) });
		await toggle.click();
		await expect(page.locator('html')).toHaveAttribute('data-text', '130');
		await page.context().setOffline(false);
	});

	test('G-29-AT-03: Your playlists opens /playlists, and Back is You', async ({ world }) => {
		const page = await world.openPhone('Eve');
		await page.goto('/');
		await page.locator('[data-region="nowbar"]').getByRole('link', { name: en.nav.you, exact: true }).first().click();
		await expect(page.locator(YOU)).toBeVisible();
		await about(page)
			.getByRole('link', { name: new RegExp(h.playlists) })
			.click();
		await expect(page).toHaveURL(/\/playlists$/);
		await page.goBack();
		await expect(page.locator(YOU)).toBeVisible();
	});
});
