// The settings split (proposal 30 v2): the party settings are anyone's, the Server ones the host's, and a key holder's
// own login can unlock Server so being logged in is being the host. Frames at 390 and 320 go to the test's output.
import { test, expect } from '../../world/fixtures';
import { readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Locator, Page } from '@playwright/test';
const PASSWORD = 'moon river 77';

/** Both widths, with `at` scrolled into view in each (a resize moves it). */
async function frames(page: Page, name: string, shot: (file: string) => string, at: Locator): Promise<void> {
	for (const [width, height] of [
		[390, 844],
		[320, 568]
	] as const) {
		await page.setViewportSize({ width, height });
		await at.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		await page.waitForTimeout(500);
		await page.screenshot({ path: shot(`${name}-${width}.png`) });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}

// The party settings' page is Room settings since #2821 (C-02 to C-07 hold its rows); here their routes are driven.
test('a guest changes the party settings; the quality ceiling and Server stay the host’s', async ({ world }) => {
	const guest = await world.openPhone('Bo');
	// A Party setting: the guest's change holds.
	const put = (patch: object) => guest.request.put('/api/room/settings', { data: { patch } });
	expect((await put({ whoCanSkip: 'singer' })).ok()).toBe(true);
	const room = (await (await guest.request.get('/api/room/settings')).json()) as { data: { whoCanSkip: string } };
	expect(room.data.whoCanSkip).toBe('singer');
	// The quality ceiling is the model profile's (D-31), so its write is an admin route's 403 to a guest (D-46).
	expect((await guest.request.put('/api/admin/profile', { data: { maxQualityRank: 1 } })).status()).toBe(403);
	// Server itself is still the host's.
	expect((await guest.request.put('/api/admin/network', { data: { joinOrigin: 'http://x' } })).status()).toBe(403);
});

test('the key holder lets their login unlock Server; that phone is then the host without the key', async ({
	world,
	browser
}, info) => {
	test.setTimeout(240_000);
	const shot = (f: string) => info.outputPath(f);
	const worker = await startFakeWorker(world);
	try {
		await world.openTv();
		const owner = await world.openPhone('Dana');
		await readySong(world, owner, 'caroline');
		await owner.goto('/');
		await singOnce(owner, 'caroline');
		await owner.goto('/settings/you');
		await owner.getByRole('switch', { name: 'Keep on this phone' }).click();
		await owner.getByRole('button', { name: 'Log in on other phones' }).click();
		const sheet = owner.getByRole('dialog', { name: 'Log in on other phones' });
		await sheet.getByLabel('Password', { exact: true }).fill(PASSWORD);
		await sheet.getByRole('button', { name: 'Save' }).click();
		await expect(sheet).toHaveCount(0);

		// No key yet: no switch.
		await expect(owner.getByRole('switch', { name: 'Unlock Server with this login' })).toHaveCount(0);
		await world.becomeHost(owner);
		await owner.goto('/settings/you');
		const admin = owner.getByRole('switch', { name: 'Unlock Server with this login' });
		await expect(admin).toHaveAttribute('aria-checked', 'false');
		await admin.click();
		await expect(admin).toHaveAttribute('aria-checked', 'true');
		await frames(owner, 'you-admin-switch', shot, admin);

		// The same phone without the key's session: its device cookie alone unlocks Server.
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
		await ctx.addCookies((await owner.context().cookies()).filter((c) => c.name !== 'encore_admin'));
		const phone = await ctx.newPage();
		await phone.goto('/settings/server');
		await expect(phone.getByText('Only the host can change these')).toHaveCount(0);
		expect((await phone.request.put('/api/admin/profile', { data: { maxQualityRank: null } })).status()).toBe(200);
		await ctx.close();
	} finally {
		await worker.stop();
	}
});

// ENC-API-081 shim: the old pages keep working on the model profile (D-15, D-31) until the A-09 switch PR.
test('the old Server and Settings pages write the model profile, and the choice holds across a reload', async ({
	world
}) => {
	const host = await world.openPhone('Hana');
	await world.becomeHost(host);
	const profile = async () =>
		((await (await host.request.get('/api/settings')).json()) as { profile: { align: { asrModel: string } } }).profile;

	// A speech-to-text pick must be one a connected worker reported (D-15 B4).
	const worker = await startFakeWorker(world);
	try {
		await host.goto('/settings/server');
		await host.locator('#asr-model').selectOption('small');
		await expect.poll(async () => (await profile()).align.asrModel).toBe('small');
		await host.reload();
		await expect(host.locator('#asr-model')).toHaveValue('small');
	} finally {
		await worker.stop();
	}

	// The quality ceiling's old row went with the room scope's page (#2821); it is the admin's (A-09, D-31), and the
	// host's own profile write sets and clears it.
	const ceiling = (maxQualityRank: number | null) =>
		host.request.put('/api/admin/profile', { data: { maxQualityRank } });
	expect((await ceiling(1)).ok()).toBe(true);
	await expect
		.poll(async () => ((await profile()) as unknown as { maxQualityRank: number | null }).maxQualityRank)
		.toBe(1);
	expect((await ceiling(null)).ok()).toBe(true);
	await expect
		.poll(async () => ((await profile()) as unknown as { maxQualityRank: number | null }).maxQualityRank)
		.toBeNull();
});
