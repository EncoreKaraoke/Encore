// The host's reset code on real phones (proposal 30 v2, PR 5): Theo saves a login and forgets the password; the
// host reads out a one-time code from /host; a new phone uses it to set a new password and joins as Theo. The code
// works once. Frames at 390 and 320.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';
import { en } from '$lib/copy/en';

async function frames(page: Page, name: string, shot: (file: string) => string): Promise<void> {
	// Let the sheet or dialog finish rising, so the frame is the settled screen.
	await page.waitForTimeout(500);
	await page.screenshot({ path: shot(`${name}-390.png`) });
	await page.setViewportSize({ width: 320, height: 568 });
	await page.screenshot({ path: shot(`${name}-320.png`) });
	await page.setViewportSize({ width: 390, height: 844 });
}

test('the host gives Theo a reset code, and a new phone uses it once', async ({ world, browser }, info) => {
	test.setTimeout(240_000);
	const shot = (f: string) => info.outputPath(f);
	const worker = await startFakeWorker(world);
	try {
		await world.openTv();
		const theo = await world.openPhone('Theo');
		await readySong(world, theo, 'caroline');
		await theo.goto('/');
		await singOnce(theo, 'caroline');
		await theo.goto('/settings/you');
		await theo.getByRole('switch', { name: 'Keep on this phone' }).click();
		await theo.getByRole('button', { name: 'Log in on other phones' }).click();
		const save = theo.getByRole('dialog', { name: 'Log in on other phones' });
		await save.getByLabel('Password', { exact: true }).fill('moon river 77');
		await save.getByRole('button', { name: 'Save' }).click();
		await expect(theo.getByRole('button', { name: 'theo · Change password' })).toBeVisible();
		await expect(theo.locator(SEL.npStripTitle)).toHaveCount(0, { timeout: 30_000 });

		// The host makes a code on /admin's Accounts.
		const host = await world.openPhone('Maya');
		await world.becomeHost(host);
		await host.goto('/admin');
		await expect(host.getByRole('button', { name: "Reset Theo's phones" })).toBeVisible();
		await frames(host, 'admin-accounts', shot);
		await host.getByRole('button', { name: "Reset Theo's password" }).click();
		const dialog = host.locator('[role="alertdialog"]');
		await expect(dialog).toContainText("Theo's reset code");
		const code = ((await dialog.locator('.code').textContent()) ?? '').trim();
		expect(code).toMatch(/^[A-Z2-9]{8}$/);
		await frames(host, 'reset-code', shot);
		await dialog.getByRole('button', { name: 'Done' }).click();

		// A new phone: G-04's Log in, then Use a reset code: the code (typed in lower case) and a new password. A wrong
		// code first, then the real one, which keeps the phone for Theo and joins as him.
		const l = en.join.login;
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
		const other = await ctx.newPage();
		await other.goto(`/join/${encodeURIComponent(world.code)}/login`);
		const sheet = other.getByRole('dialog', { name: l.title });
		await sheet.getByRole('button', { name: l.reset }).click();
		const reset = other.getByRole('dialog', { name: l.reset });
		await reset.getByLabel(l.name).fill('theo');
		await reset.getByLabel(l.code).fill('WRONG234');
		await reset.getByLabel(l.newPassword).fill('new song 2026');
		await reset.getByRole('button', { name: l.resetCta }).click();
		await expect(reset.getByRole('alert')).toContainText(l.wrongCode);
		await reset.getByLabel(l.code).fill(code.toLowerCase());
		await frames(other, 'reset-sheet', shot);
		await reset.getByRole('button', { name: l.resetCta }).click();
		// Home, to Discover.
		await other.locator(SEL.discover).waitFor({ timeout: 15_000 });
		const me = (await other.request.get('/api/me').then((r) => r.json())) as { singer: { displayName: string } };
		expect(me.singer.displayName).toBe('Theo');

		// The code is spent, and Theo's old phone is signed out.
		const again = await other.request.post('/api/account/reset', {
			data: { username: 'theo', code, password: 'another one 99' }
		});
		expect(again.status()).toBe(401);
		const preview = await theo.request.get(`/api/join/${world.code}`).then((r) => r.json());
		expect(preview.data.you).toBeUndefined();
		await ctx.close();
	} finally {
		await worker.stop();
	}
});
