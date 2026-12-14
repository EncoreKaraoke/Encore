// Saved accounts on real phones (proposal 30 v2, PR 3): a kept guest with a username and password logs in on a second
// phone as themselves (G-04), and that phone forgets them (G-31). A wrong password reads one sentence. Frames at 390
// and 320.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { stageClear } from './audio-probe-support';
import type { Page } from '@playwright/test';
import { en } from '$lib/copy/en';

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
		// Kept, with a login, as G-31 and G-32 set them (their own probes drive those screens; ENC-YOU-090).
		expect((await theo.request.post('/api/me/keep')).ok()).toBe(true);
		const made = await theo.request.put('/api/me/password', { data: { username: 'theo', password: PASSWORD } });
		expect(made.ok()).toBe(true);

		// His song has played (a playing turn holds its name), so another phone can come in as him.
		await stageClear(world.baseURL);

		// Another phone: G-04's Log in at the QR's own address (D-33; ENC-JOIN-090). A wrong password first.
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
		const other = await ctx.newPage();
		await other.goto(`/join/${encodeURIComponent(world.code)}/login`);
		const l = en.join.login;
		const login = other.getByRole('dialog', { name: l.title });
		await login.getByLabel(en.playlist.name.label).fill('theo');
		await login.getByLabel(l.password, { exact: true }).fill('not it');
		await login.getByRole('button', { name: l.cta }).click();
		await expect(login.getByRole('alert')).toContainText(en.errors.bad_login);
		await frames(other, 'login-wrong', shot);
		await login.getByLabel(l.password, { exact: true }).fill(PASSWORD);
		await frames(other, 'login-sheet', shot);
		await login.getByRole('button', { name: l.cta }).click();
		// The log in joins as Theo and goes home, to Discover.
		await other.locator(SEL.discover).waitFor({ timeout: 15_000 });
		const me = (await other.request.get('/api/me').then((r) => r.json())) as { singer: { displayName: string } };
		expect(me.singer.displayName).toBe('Theo');

		// Log out, then Leave, on G-29 You (G-37's confirms): this phone forgets Theo and goes; the next scan is a
		// plain join.
		await other.goto('/you');
		const row = (exit: string) =>
			other.locator(`[data-screen="G-29"] [data-region="group-leave"] [data-row="${exit}"] button`);
		const confirm = other.locator('[data-region="confirm"]');
		await expect(row('logout')).toBeEnabled({ timeout: 15_000 });
		await row('logout').click();
		await frames(other, 'logout-confirm', shot);
		await confirm.getByRole('button', { name: en.confirm.logout.yes }).click();
		await expect(row('logout')).toHaveCount(0);
		await row('leave').click();
		await confirm.getByRole('button', { name: en.confirm.leave.yes }).click();
		await other.waitForURL((u) => u.pathname === '/join');
		await other.goto(`/join/${encodeURIComponent(world.code)}`);
		await expect(other.locator(SEL.nameInput)).toBeVisible();
		await expect(other.getByText(en.join.back.title('Theo'))).toHaveCount(0);
		expect((await ctx.cookies()).some((c) => c.name === 'encore_device')).toBe(false);
		await ctx.close();
	} finally {
		await worker.stop();
	}
});
