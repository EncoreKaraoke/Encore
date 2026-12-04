// LESS TEXT ON SETTINGS › SERVER (#1468, #1650): Server with a slow splitter and reader, the guest-jobs (i) open and an
// upgrade that changes nothing. 390x844 and 320x568, each at 100% and 200% text. Its Ready half went with
// /api/host/ready (D-13, ENC-API-050): H-04's switch PR shoots the new checklist.
// `SHOT_OUT=<dir>` writes the frames there; it runs on main too, for the before frames.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import type { Page, TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SIZES = [
	{ width: 390, height: 844, big: false },
	{ width: 390, height: 844, big: true },
	{ width: 320, height: 568, big: false },
	{ width: 320, height: 568, big: true }
];

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	const out = process.env.SHOT_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	await page.evaluate(() => document.fonts.ready.then(() => true));
	await page.waitForTimeout(300);
	const path = join(out, `${name}.png`);
	await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
	await testInfo.attach(`${name}.png`, { path, contentType: 'image/png' });
	expect
		.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scroll`)
		.toBe(true);
}

test('Settings › Server with less text', async ({ world }, testInfo) => {
	test.setTimeout(300_000);
	const after = !process.env.BEFORE;
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	// A stems pick must be one a connected worker reported (D-15), so one that runs roformer is online for the save.
	const worker = await startFakeWorker(world, { capabilities: ['fetch:ytdlp', 'stems', 'stems:roformer', 'align'] });
	const put = await host.request.put('/api/admin/profile', {
		data: {
			stems: {
				engine: 'roformer',
				model: 'bs-roformer-1297',
				autoUpgrade: true,
				upgradeEngine: 'demucs',
				upgradeModel: 'htdemucs'
			},
			align: { asrModel: 'medium' }
		}
	});
	expect(put.ok()).toBe(true);
	await worker.stop();

	for (const vp of SIZES) {
		const tag = `${vp.width}${vp.big ? '-200' : ''}`;
		await host.setViewportSize({ width: vp.width, height: vp.height });
		const scale = async () => {
			if (vp.big) await host.evaluate(() => document.documentElement.style.setProperty('font-size', '32px'));
		};

		await host.goto('/settings/server');
		await expect(host.locator('#engine')).toBeVisible();
		await scale();
		const tip = host.locator('#karaoke .info-tip summary');
		if (await tip.count()) await tip.click();
		await shot(host, testInfo, `server-${tag}`);
		await host.locator('#lyrics-engine').evaluate((el) => el.scrollIntoView({ block: 'start' }));
		await shot(host, testInfo, `server-lyrics-${tag}`);
		await host.getByRole('button', { name: /^Advanced/ }).click();
		await expect(host.locator('#enqueue-upgrade')).toBeVisible();
		const noEffect = host.locator('#reprocessing').getByText(/^No effect$|^Not better than/);
		await expect(noEffect).toBeVisible();
		if (after) await expect(noEffect).toHaveAccessibleName(/^No effect: /);
		// The badge clear of the dock: the section's end at the viewport's middle.
		await noEffect.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		await shot(host, testInfo, `server-advanced-${tag}`);
	}
});
