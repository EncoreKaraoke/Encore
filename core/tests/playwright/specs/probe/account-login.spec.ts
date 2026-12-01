// Saved accounts on real phones (proposal 30 v2, PR 3): a kept guest adds a username and password, logs in on a
// second phone as themselves, and logs that phone out. A wrong password reads one sentence. Frames at 390 and 320.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';

const PASSWORD = 'moon river 77';

async function frames(page: Page, name: string, shot: (file: string) => string): Promise<void> {
	// Let the sheet or dialog finish rising, so the frame is the settled screen.
	await page.waitForTimeout(500);
	await page.screenshot({ path: shot(`${name}-390.png`) });
	await page.setViewportSize({ width: 320, height: 568 });
	await page.screenshot({ path: shot(`${name}-320.png`) });
	await page.setViewportSize({ width: 390, height: 844 });
}

test('Theo adds a login, logs in on another phone, and logs that phone out', async ({ world, browser }, info) => {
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
		await theo.getByRole('button', { name: 'Keep me', exact: true }).click();
		await expect(theo.getByRole('heading', { name: 'Theo is kept on this phone' })).toBeVisible();

		// Keep this account: the sheet suggests the name, and Save turns the button into the username.
		await theo.getByRole('button', { name: 'Log in on other phones' }).click();
		const sheet = theo.getByRole('dialog', { name: 'Log in on other phones' });
		await expect(sheet.getByLabel('Username')).toHaveValue('theo');
		await sheet.getByLabel('Password', { exact: true }).fill(PASSWORD);
		await frames(theo, 'keep-sheet', shot);
		await sheet.getByRole('button', { name: 'Save' }).click();
		await expect(theo.getByRole('button', { name: 'theo · Change password' })).toBeVisible();
		await expect(sheet).toHaveCount(0);

		// His song has played (a playing turn holds its name), so another phone can come in as him.
		await expect(theo.locator(SEL.npStripTitle)).toHaveCount(0, { timeout: 30_000 });

		// Another phone: the code, then Log in. A wrong password first.
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
		const other = await ctx.newPage();
		await other.goto(`/?room=${encodeURIComponent(world.code)}`);
		await other.getByRole('button', { name: 'Log in' }).click();
		const login = other.getByRole('dialog', { name: 'Log in' });
		await login.getByLabel('Username').fill('theo');
		await login.getByLabel('Password', { exact: true }).fill('not it');
		await login.getByRole('button', { name: 'Log in' }).click();
		await expect(login.getByRole('alert')).toHaveText('Wrong username or password.');
		// From the third wrong try in a row, the sheet says a lock is coming (the server can't say which it is).
		for (let i = 0; i < 2; i++) {
			await login.getByLabel('Password', { exact: true }).fill(`not it ${i}`);
			await login.getByRole('button', { name: 'Log in' }).click();
			await expect(login.getByRole('button', { name: 'Log in' })).toBeEnabled();
		}
		await expect(login.getByRole('alert')).toHaveText(
			'Wrong username or password. Five wrong tries lock this login for a minute.'
		);
		await frames(other, 'login-wrong', shot);
		await login.getByLabel('Password', { exact: true }).fill(PASSWORD);
		await frames(other, 'login-sheet', shot);
		await login.getByRole('button', { name: 'Log in' }).click();
		await other.locator(SEL.search).waitFor();
		const me = (await other.request.get('/api/me').then((r) => r.json())) as { singer: { displayName: string } };
		expect(me.singer.displayName).toBe('Theo');

		// Log out: this phone forgets Theo and leaves; the next scan is a plain join, not Welcome back.
		await other.goto('/settings/you');
		await expect(other.getByRole('button', { name: 'theo · Change password' })).toBeVisible();
		await other.getByRole('button', { name: 'Log out' }).click();
		await expect(other.locator('[role="alertdialog"]')).toContainText('This phone forgets Theo');
		await frames(other, 'logout-confirm', shot);
		await other.getByRole('button', { name: 'Log out' }).last().click();
		await other.waitForURL((u) => u.pathname === '/');
		await other.goto(`/?room=${encodeURIComponent(world.code)}`);
		await expect(other.locator(SEL.nameInput)).toBeVisible();
		await expect(other.getByText('Welcome back')).toHaveCount(0);
		expect((await ctx.cookies()).some((c) => c.name === 'encore_device')).toBe(false);
		await ctx.close();
	} finally {
		await worker.stop();
	}
});
