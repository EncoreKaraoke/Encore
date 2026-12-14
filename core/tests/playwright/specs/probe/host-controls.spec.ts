// ENC-HOST-423 (C-23 Host controls; D-02, D-40): /room/host on a real build, previewed (DL-BLD-58), in a real room.
// Sam takes host over HTTP, then drives the page; Priya and Jo are the other phones.
// shortcut: no fixtures run in this build, so AT-02's quality matrix and AT-04's parity land with the fixture-backed
// screens, and the split view (AT-02's w1280 half) is #2133's; /room (C-01) isn't built, so AT-03's stop lands back
// on this page as Nobody is the host instead of on /room. AT-01 runs at 320 × t100.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const TOAST = '[data-sonner-toast][data-removed="false"]';
const LOCKS = ['Skip', 'Pause and restart', 'Key and guide', 'Editing the line', 'Turns, TV look and sound']
	.concat(['Night phases'])
	.concat(['Crates', 'Screens', 'Removing people', 'End the night'])
	.map((label) => new RegExp(`^${label}`));
const sw = (page: Page, name: string | RegExp) =>
	page.locator('[data-region="host-locks"]').getByRole('switch', { name });

async function hostAt(page: Page): Promise<void> {
	expect((await page.request.post('/api/room/host')).status()).toBe(200);
	await page.goto('/room/host');
	await expect(page.getByRole('heading', { level: 1, name: 'Host controls' })).toBeVisible();
	await expect(page.locator('[data-region="host-status"]')).toContainText("You're the host");
}

test.describe('previewed', () => {
	test('C-23-AT-01: the host at 320 sees the status plate and Hand over host without scrolling', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		// Someone to hand it to: alone, Hand over host is disabled (#5127).
		await world.openPhone('Priya');
		await sam.setViewportSize({ width: 320, height: 568 });
		await hostAt(sam);
		await expect(sam.locator('[data-region="host-status"]')).toBeInViewport();
		await expect(sam.getByRole('link', { name: /^Hand over host/ })).toBeInViewport();
		await expect(sam.locator('[data-region="host-status"]')).toContainText('Nothing locked');
	});

	test('C-23-AT-02 (wide half): at 1280 Host controls sits in the Room settings split view with its Host row current, and no Back', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 1280, height: 800 });
		await hostAt(sam);
		const areas = sam.locator('[data-screen="C-23"] [data-region="room-areas"]');
		await expect(areas).toBeVisible();
		// C-23 §3: the list's Host row is the page, with no HOST tag here (R5-59), and nothing else is.
		const hostRow = areas.locator('[data-region="areas-host"]').getByRole('link');
		await expect(hostRow).toHaveAttribute('aria-current', 'page');
		await expect(hostRow).toContainText('Host controls');
		await expect(hostRow.locator('.tag[data-variant="host"]')).toHaveCount(0);
		await expect(areas.locator('[aria-current="page"]')).toHaveCount(1);
		await expect(sam.locator('[data-region="room-head"]').getByRole('button', { name: 'Back' })).toBeHidden();
		await sam.setViewportSize({ width: 390, height: 844 });
		await expect(sam.locator('[data-screen="C-23"] [data-region="room-areas"]')).toBeHidden();
	});

	// AT-05 names Skip; with no song on stage here, the guest's side is proven on Turns, TV look and sound, the switch
	// with an HTTP write of its own (`PUT /api/room/settings`). Skip's lock on the drawer is H-05-AT-09's.
	test('C-23-AT-05: the host locks a control (Saved, announced); the guest is refused it; unlocking opens it', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		await hostAt(sam);
		const settings = sw(sam, LOCKS[4]!);
		await settings.click();
		await expect(settings).toHaveAttribute('aria-checked', 'true');
		await expect(sam.locator('[data-region="host-locks"]')).toContainText('Saved');
		await expect(sam.locator('[data-region="host-locks"] p[role="status"]')).toHaveText(
			'Locked Turns, TV look and sound'
		);
		await expect(sam.locator('[data-region="host-status"]')).toContainText('1 of 10 locked');
		const write = () => jo.request.put('/api/room/settings', { data: { patch: { lyricsRomanization: true } } });
		await expect.poll(async () => (await write()).status()).toBe(403);
		expect(((await (await write()).json()) as { code: string }).code).toBe('locked');
		await settings.click();
		await expect(settings).toHaveAttribute('aria-checked', 'false');
		await expect(sam.locator('[data-region="host-locks"] p[role="status"]')).toHaveText(
			'Unlocked Turns, TV look and sound'
		);
		await expect.poll(async () => (await write()).status()).toBe(200);
	});

	test('C-23-AT-06: Lock everything locks all 10 and disables them; off brings back the single locks; Undo flips it', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await hostAt(sam);
		await sw(sam, LOCKS[2]!).click();
		await expect(sw(sam, LOCKS[2]!)).toHaveAttribute('aria-checked', 'true');
		await sw(sam, /^Lock everything/).click();
		for (const name of LOCKS) {
			await expect(sw(sam, name)).toHaveAttribute('aria-checked', 'true');
			await expect(sw(sam, name)).toBeDisabled();
		}
		await expect(sam.locator('[data-region="host-locks"]')).not.toContainText('Locked by Lock everything');
		await expect(sam.locator(TOAST)).toContainText('Everything is locked');
		// Undo: back to the one lock.
		await sam.locator(TOAST).getByRole('button', { name: 'Undo' }).click();
		await expect(sw(sam, /^Lock everything/)).toHaveAttribute('aria-checked', 'false');
		await expect(sw(sam, LOCKS[2]!)).toHaveAttribute('aria-checked', 'true');
		await expect(sw(sam, LOCKS[0]!)).toHaveAttribute('aria-checked', 'false');
		// On, then off: the single lock is still there underneath.
		await sw(sam, /^Lock everything/).click();
		await expect(sw(sam, LOCKS[0]!)).toBeDisabled();
		await sw(sam, /^Lock everything/).click();
		await expect(sam.locator(TOAST)).toContainText('Lock everything is off');
		await expect(sw(sam, LOCKS[2]!)).toHaveAttribute('aria-checked', 'true');
		await expect(sw(sam, LOCKS[0]!)).toHaveAttribute('aria-checked', 'false');
		await expect(sw(sam, LOCKS[0]!)).toBeEnabled();
		// D-40 (#2676): Undo reads the single locks when it runs, so Skip turned on inside its window stays.
		await sw(sam, LOCKS[0]!).click();
		await expect(sw(sam, LOCKS[0]!)).toHaveAttribute('aria-checked', 'true');
		await sam
			.locator(TOAST)
			.filter({ hasText: 'Lock everything is off' })
			.getByRole('button', { name: 'Undo' })
			.click();
		await expect(sw(sam, /^Lock everything/)).toHaveAttribute('aria-checked', 'true');
		await sw(sam, /^Lock everything/).click();
		await expect(sw(sam, /^Lock everything/)).toHaveAttribute('aria-checked', 'false');
		await expect(sw(sam, LOCKS[0]!)).toHaveAttribute('aria-checked', 'true');
		await expect(sw(sam, LOCKS[2]!)).toHaveAttribute('aria-checked', 'true');
	});

	test('C-23-AT-07, AT-08, AT-03: hand over to Priya, the plate survives a reload, Back closes the sheet; she accepts', async ({
		world
	}) => {
		test.setTimeout(90_000);
		const priya = await world.openPhone('Priya');
		await priya.goto('/');
		const sam = await world.openPhone('Sam');
		await sam.goto('/');
		await hostAt(sam);
		// AT-03: the sheet is a shallow entry; Back closes it and stays on the page.
		await sam.getByRole('link', { name: /^Hand over host/ }).click();
		const sheet = sam.locator('[data-region="hand-over"]');
		await expect(sheet.getByRole('heading', { name: 'Hand over host' })).toBeFocused();
		await sam.goBack();
		await expect(sheet).toHaveCount(0);
		await expect(sam).toHaveURL(/\/room\/host$/);

		await sam.getByRole('link', { name: /^Hand over host/ }).click();
		await sheet.getByRole('button', { name: /Priya/ }).click();
		await expect(sheet).toHaveCount(0);
		await expect(sam.locator(TOAST)).toContainText('Invite sent to Priya');
		const pending = sam.locator('[data-region="host-pending"]');
		await expect(pending).toContainText('Waiting for Priya to accept.');
		// Disabled while it waits: the pending plate says why (R5-62), and the row is no longer a link.
		await expect(sam.locator('[data-region="host-actions"] [aria-describedby="host-pending"]')).toHaveCount(1);
		await expect(sam.getByRole('link', { name: /^Hand over host/ })).toHaveCount(0);
		// AT-08: a reload keeps it (the invite rides HostState on the host's sockets).
		await sam.reload();
		await expect(pending).toContainText('Waiting for Priya to accept.');

		const become = priya.getByRole('dialog', { name: 'Become the host?' });
		await expect(become).toBeVisible();
		await become.getByRole('button', { name: 'Accept' }).click();
		await expect(sam.locator(TOAST)).toContainText('Priya accepted and is the host now');
		await expect(sam.locator('[data-region="host-status"]')).toContainText('Priya is the host');
		await expect(sam.locator('[data-region="host-locks"]')).toHaveCount(0);
	});

	test('C-23-AT-07: cancelling the invite says so, and Priya’s sheet closes', async ({ world }) => {
		const priya = await world.openPhone('Priya');
		await priya.goto('/');
		const sam = await world.openPhone('Sam');
		await hostAt(sam);
		await sam.getByRole('link', { name: /^Hand over host/ }).click();
		await sam.locator('[data-region="hand-over"]').getByRole('button', { name: /Priya/ }).click();
		const become = priya.getByRole('dialog', { name: 'Become the host?' });
		await expect(become).toBeVisible();
		await sam.locator('[data-region="host-pending"]').getByRole('button', { name: 'Cancel' }).click();
		await expect(sam.locator(TOAST)).toContainText('Invite to Priya cancelled.');
		await expect(sam.locator('[data-region="host-pending"]')).toHaveCount(0);
		await expect(become).toHaveCount(0);
	});

	test('C-23 §7: Priya says no thanks; Ask someone else opens Hand over host again', async ({ world }) => {
		const priya = await world.openPhone('Priya');
		await priya.goto('/');
		const sam = await world.openPhone('Sam');
		await hostAt(sam);
		await sam.getByRole('link', { name: /^Hand over host/ }).click();
		await sam.locator('[data-region="hand-over"]').getByRole('button', { name: /Priya/ }).click();
		await priya.getByRole('dialog', { name: 'Become the host?' }).getByRole('button', { name: 'No thanks' }).click();
		const toast = sam.locator(TOAST);
		await expect(toast).toContainText('Priya said no thanks');
		await toast.getByRole('button', { name: 'Ask someone else' }).click();
		await expect(
			sam.locator('[data-region="hand-over"]').getByRole('heading', { name: 'Hand over host' })
		).toBeVisible();
	});

	test('C-23-AT-03: Stop being host asks first; yes lands on /room with Undo, and Back reads Nobody is the host', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/');
		await hostAt(sam);
		await sw(sam, LOCKS[0]!).click();
		await expect(sw(sam, LOCKS[0]!)).toHaveAttribute('aria-checked', 'true');
		await sam.getByRole('button', { name: /^Stop being host/ }).click();
		const confirm = sam.getByRole('alertdialog', { name: 'Stop being host?' });
		await confirm.getByRole('button', { name: 'Stop being host' }).click();
		await expect(sam).toHaveURL(/\/room$/);
		await expect(sam.locator(TOAST)).toContainText("You're not the host any more");
		// Host controls' entry was replaced: Back is the page before it, never Host controls as the host.
		await sam.goBack();
		await expect(sam).toHaveURL(/:\d+\/$/);
		await sam.goto('/room/host');
		await expect(sam.locator('[data-region="host-status"]')).toContainText('Nobody is the host');
		await expect(sam.getByRole('button', { name: 'Take host' })).toBeVisible();
	});

	test('D-40: Stop being host’s Undo makes Sam the host again with the same locks', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await hostAt(sam);
		await sw(sam, LOCKS[0]!).click();
		await expect(sw(sam, LOCKS[0]!)).toHaveAttribute('aria-checked', 'true');
		await sam.getByRole('button', { name: /^Stop being host/ }).click();
		await sam
			.getByRole('alertdialog', { name: 'Stop being host?' })
			.getByRole('button', { name: 'Stop being host' })
			.click();
		await expect(sam).toHaveURL(/\/room$/);
		await sam.locator(TOAST).getByRole('button', { name: 'Undo' }).click();
		await sam.goto('/room/host');
		await expect(sam.locator('[data-region="host-status"]')).toContainText("You're the host");
		await expect(sw(sam, LOCKS[0]!)).toHaveAttribute('aria-checked', 'true');
	});

	test('C-23 §5: another phone sees who the host is and Ask; Take host from Nobody opens C-22 and Not now closes it', async ({
		world
	}) => {
		const jo = await world.openPhone('Jo');
		await jo.goto('/room/host');
		await expect(jo.locator('[data-region="host-status"]')).toContainText('Nobody is the host');
		await jo.getByRole('button', { name: 'Take host' }).click();
		const take = jo.locator('[data-region="take-host"]');
		await expect(take.getByRole('heading', { name: 'Take host?' })).toBeVisible();
		await take.getByRole('button', { name: 'Not now' }).click();
		await expect(take).toHaveCount(0);
		await expect(jo).toHaveURL(/\/room\/host$/);

		const sam = await world.openPhone('Sam');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		await expect(jo.locator('[data-region="host-status"]')).toContainText('Sam is the host');
		await expect(jo.locator('[data-region="host-locks"]')).toHaveCount(0);
		await jo.getByRole('button', { name: 'Ask Sam' }).click();
		await expect(jo.locator(TOAST)).toContainText('Asked Sam.');
	});

	test('C-23-AT-09: Tab reaches each switch in order and Space toggles one', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await hostAt(sam);
		const seen: string[] = [];
		for (let i = 0; i < 40 && seen.length < 11; i++) {
			await sam.keyboard.press('Tab');
			const name = await sam.evaluate(() =>
				document.activeElement?.getAttribute('role') === 'switch'
					? document.getElementById(document.activeElement.getAttribute('aria-labelledby')!)!.textContent!.trim()
					: null
			);
			if (name && !seen.includes(name)) seen.push(name);
		}
		expect(seen).toEqual(['Lock everything', ...LOCKS.map((r) => r.source.slice(1))]);
		await sw(sam, LOCKS[0]!).focus();
		await sam.keyboard.press('Space');
		await expect(sw(sam, LOCKS[0]!)).toHaveAttribute('aria-checked', 'true');
	});

	test('C-23-AT-10: offline, every switch and row is disabled and says why', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await hostAt(sam);
		await sam.context().setOffline(true);
		await expect(sw(sam, LOCKS[0]!)).toBeDisabled({ timeout: 15_000 });
		for (const name of [/^Lock everything/, ...LOCKS]) await expect(sw(sam, name)).toBeDisabled();
		// Nothing here is queued, so the reason is the connection alone (#5127).
		await expect(sam.locator('[data-region="host-locks"]')).toContainText('Reconnecting…');
		await expect(sam.locator('[data-region="host-locks"]')).not.toContainText('Changes wait');
		await sam.context().setOffline(false);
		await expect(sw(sam, LOCKS[0]!)).toBeEnabled({ timeout: 20_000 });
	});

	test('C-23-AT-11: under reduced motion, opening Hand over host runs no animation over 1 ms', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Priya');
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await hostAt(sam);
		await sam.getByRole('link', { name: /^Hand over host/ }).click();
		const ms = await sam.evaluate(() =>
			document
				.getAnimations()
				.map((a) => a.effect?.getTiming())
				.filter((x) => x && x.iterations !== Infinity)
				.map((x) => Number(x!.duration) + Number(x!.delay ?? 0))
		);
		expect(ms.filter((m) => m > 1)).toEqual([]);
	});

	// The PR's frames: HOST_SHOTS=<dir> writes them; any other run skips this.
	test('frames: host, lock everything, pending, nobody, at 390 and 1280; and the GIF', async ({ world, browser }) => {
		const dir = process.env.HOST_SHOTS;
		test.skip(!dir, 'HOST_SHOTS not set');
		test.setTimeout(180_000);
		const priya = await world.openPhone('Priya');
		await priya.goto('/');
		const sam = await world.openPhone('Sam');
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await hostAt(sam);
		await sam.evaluate(() => document.fonts.ready);
		for (const [w, h] of [
			[390, 844],
			[1280, 800]
		] as const) {
			await sam.setViewportSize({ width: w, height: h });
			await sam.screenshot({ path: `${dir}/c23-host-${w}.png` });
		}
		await sam.setViewportSize({ width: 390, height: 844 });
		await sw(sam, LOCKS[0]!).click();
		await sw(sam, /^Lock everything/).click();
		await expect(sw(sam, LOCKS[1]!)).toBeDisabled();
		await sam.locator('[data-region="host-locks"]').scrollIntoViewIfNeeded();
		await sam.screenshot({ path: `${dir}/c23-lock-all-390.png` });
		await sam.evaluate(() => scrollTo(0, 0));
		await sam.getByRole('link', { name: /^Hand over host/ }).click();
		await expect(sam.locator('[data-region="hand-over"]')).toBeVisible();
		await sam.screenshot({ path: `${dir}/c23-hand-over-390.png` });
		await sam.locator('[data-region="hand-over"]').getByRole('button', { name: /Priya/ }).click();
		await expect(sam.locator('[data-region="host-pending"]')).toBeVisible();
		await sam.screenshot({ path: `${dir}/c23-pending-390.png` });
		const jo = await world.openPhone('Jo');
		await jo.setViewportSize({ width: 390, height: 844 });
		await jo.goto('/room/host');
		await expect(jo.locator('[data-region="host-status"]')).toContainText('Sam is the host');
		await jo.waitForTimeout(800);
		await jo.evaluate(() => document.fonts.ready);
		await jo.screenshot({ path: `${dir}/c23-other-390.png` });

		// The GIF: a fresh host locks Skip (Saving…, Saved), turns on Lock everything, and hands over to Priya.
		await sam.locator('[data-region="host-pending"]').getByRole('button', { name: 'Cancel' }).click();
		await expect(sam.locator('[data-region="host-pending"]')).toHaveCount(0);
		expect((await sam.request.delete('/api/room/host')).ok()).toBe(true);
		const ctx = await browser.newContext({
			baseURL: world.baseURL,
			viewport: { width: 390, height: 760 },
			recordVideo: { dir: `${dir}/video`, size: { width: 390, height: 760 } }
		});
		const rec = await ctx.newPage();
		await world.joinAs(rec, 'Rae');
		await hostAt(rec);
		await rec.evaluate(() => document.fonts.ready);
		await rec.waitForTimeout(800);
		await sw(rec, LOCKS[0]!).click();
		await expect(rec.locator('[data-region="host-locks"]')).toContainText('Saved');
		await rec.waitForTimeout(900);
		await sw(rec, /^Lock everything/).click();
		await expect(sw(rec, LOCKS[1]!)).toBeDisabled();
		await rec.waitForTimeout(1200);
		await rec.evaluate(() => scrollTo(0, 0));
		await rec.getByRole('link', { name: /^Hand over host/ }).click();
		await rec.waitForTimeout(900);
		await rec.locator('[data-region="hand-over"]').getByRole('button', { name: /Priya/ }).click();
		await expect(rec.locator('[data-region="host-pending"]')).toBeVisible();
		await rec.waitForTimeout(1500);
		await ctx.close();
	});
});
