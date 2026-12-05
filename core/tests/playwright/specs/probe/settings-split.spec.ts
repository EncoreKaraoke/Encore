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

test('a guest changes the party settings; the quality ceiling and Server stay the host’s', async ({ world }, info) => {
	const shot = (f: string) => info.outputPath(f);
	const guest = await world.openPhone('Bo');
	await guest.goto('/settings');
	// A Party setting: the guest's change holds across a reload.
	const loud = guest.getByRole('switch', { name: 'Match song loudness' });
	const was = (await loud.getAttribute('aria-checked')) === 'true';
	await loud.click();
	await expect(loud).toHaveAttribute('aria-checked', String(!was));
	await guest.reload();
	await expect(guest.getByRole('switch', { name: 'Match song loudness' })).toHaveAttribute(
		'aria-checked',
		String(!was)
	);
	// The one Server control here is locked, in the page and on the server.
	const quality = guest.getByLabel(/Quality/);
	await expect(quality).toBeDisabled();
	// The quality ceiling is the model profile's (D-31), so its write is an admin route's 403 to a guest (D-46).
	const put = await guest.request.put('/api/admin/profile', { data: { maxQualityRank: 1 } });
	expect(put.status()).toBe(403);
	await frames(guest, 'party-guest-quality', shot, quality);
	// The Server door wears the lock, and Server itself is still the host's.
	await frames(guest, 'party-guest-doors', shot, guest.locator('a.door', { hasText: 'This machine' }));
	expect((await guest.request.put('/api/admin/network', { data: { joinOrigin: 'http://x' } })).status()).toBe(403);
});

test('the key holder lets their login unlock Server; a phone logged in as them is then the host without the key', async ({
	world,
	browser
}) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world);
	try {
		await world.openTv();
		const owner = await world.openPhone('Dana');
		await readySong(world, owner, 'caroline');
		await owner.goto('/');
		await singOnce(owner, 'caroline');
		// Kept, with a login, as G-31 and G-32 set them (ENC-YOU-090 deleted the old You page).
		expect((await owner.request.post('/api/me/keep')).ok()).toBe(true);
		const made = await owner.request.put('/api/me/password', { data: { username: 'dana', password: PASSWORD } });
		expect(made.ok()).toBe(true);

		// No key yet: the flag is refused.
		expect((await owner.request.get('/api/admin/accounts')).status()).toBe(403);
		// With the key, Admin → Accounts' flag (D-46; A-17 draws it, #2096) is set on the key holder's own account.
		await world.becomeHost(owner);
		const rows = (await (await owner.request.get('/api/admin/accounts')).json()) as {
			data: { items: { personId: string; name: string }[] };
		};
		const dana = rows.data.items.find((r) => r.name === 'Dana')!;
		const on = await owner.request.put(`/api/admin/accounts/${dana.personId}/admin`, { data: { on: true } });
		expect(on.ok()).toBe(true);

		// Another phone logs in as Dana, with no key: the login alone unlocks Server.
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
		const phone = await ctx.newPage();
		const login = await phone.request.post('/api/account/login', { data: { username: 'dana', password: PASSWORD } });
		expect(login.ok()).toBe(true);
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

	await host.goto('/settings');
	const ceiling = host.locator('#quality-ceiling');
	const rank = await ceiling.locator('option').nth(1).getAttribute('value');
	await ceiling.selectOption(rank!);
	await expect
		.poll(async () => ((await profile()) as unknown as { maxQualityRank: number | null }).maxQualityRank)
		.toBe(Number(rank));
	await host.reload();
	await expect(host.locator('#quality-ceiling')).toHaveValue(rank!);
	await ceiling.selectOption('');
	await expect
		.poll(async () => ((await profile()) as unknown as { maxQualityRank: number | null }).maxQualityRank)
		.toBeNull();
});
