// LESS TEXT ON SETTINGS › READY AND › SERVER (#1468, #1650): Ready all green (a box with plenty of room and a worker
// that names no device) and Ready with advice behind badges; Server with a slow splitter and reader, the guest-jobs
// (i) open and an upgrade that changes nothing. 390x844 and 320x568, each at 100% and 200% text.
// `SHOT_OUT=<dir>` writes the frames there; it runs on main too, for the before frames.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import type { Page, TestInfo } from '@playwright/test';
import type { ReadyRow } from '$lib/ready';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SIZES = [
	{ width: 390, height: 844, big: false },
	{ width: 390, height: 844, big: true },
	{ width: 320, height: 568, big: false },
	{ width: 320, height: 568, big: true }
];

const r = (id: ReadyRow['id'], label: string, state: ReadyRow['state'], status: string, more: Partial<ReadyRow> = {}) =>
	({ id, label, state, status, ...more }) as ReadyRow;
/** What main's ready.ts says for each state, and what this branch says: the page only draws the rows it is sent. */
const GREEN = {
	before: [
		r('tv', 'TV', 'green', 'Living room TV is on and holding the room'),
		r('sound', 'TV sound', 'green', 'The TV can play sound'),
		r('maker', 'Karaoke maker', 'green', 'Ready · unknown · about 3 min a song'),
		r('youtube', 'YouTube', 'green', 'Downloads work'),
		r('lyrics', 'Lyrics', 'green', 'Lyrics lookups work'),
		r('room', 'Room for songs', 'green', 'Room for about 180714 more songs')
	],
	after: [
		r('tv', 'TV', 'green', 'Living room TV'),
		r('sound', 'TV sound', 'green', 'Plays'),
		r('maker', 'Karaoke maker', 'green', 'Ready · ~3 min a song'),
		r('youtube', 'YouTube', 'green', 'Works'),
		r('lyrics', 'Lyrics', 'green', 'Works'),
		r('room', 'Room for songs', 'green', '1,000+ songs')
	]
};
const HEARD = "Songs will use heard words, which are less accurate and slower. Check this box's internet.";
const ADVICE = (after: boolean) => [
	r('tv', 'TV', 'green', after ? 'Living room TV' : 'Living room TV is on and holding the room'),
	r('sound', 'TV sound', 'green', after ? 'Plays' : 'The TV can play sound'),
	r('maker', 'Karaoke maker', 'amber', after ? 'Ready · cpu · ~9 min a song' : 'Ready · cpu · about 9 min a song', {
		fix: 'Songs take a while: pick early.',
		...(after ? { badge: 'Slow' } : {})
	}),
	r('youtube', 'YouTube', 'green', after ? 'Works' : 'Downloads work'),
	r('lyrics', 'Lyrics', 'red', "Can't reach the lyrics service", {
		fix: HEARD,
		detail: 'lrcmux: DNS; lrclib: DNS',
		...(after ? { badge: 'Heard words' } : {})
	}),
	r('room', 'Room for songs', 'green', after ? '~140 songs' : 'Room for about 140 more songs')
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

test('Settings › Ready and › Server with less text', async ({ world }, testInfo) => {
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
	await host.route('**/api/host/ready/recheck', (rt) => rt.fulfill({ json: { asked: true } }));

	for (const vp of SIZES) {
		const tag = `${vp.width}${vp.big ? '-200' : ''}`;
		await host.setViewportSize({ width: vp.width, height: vp.height });
		const scale = async () => {
			if (vp.big) await host.evaluate(() => document.documentElement.style.setProperty('font-size', '32px'));
		};

		for (const [name, rows] of [
			['ready-green', after ? GREEN.after : GREEN.before],
			['ready-advice', ADVICE(after)]
		] as const) {
			await host.unroute('**/api/host/ready');
			await host.route('**/api/host/ready', (rt) => rt.fulfill({ json: { rows } }));
			await host.goto('/settings/ready');
			// States only the mock produces (this world has no TV, so the server's own TV row is red): the shot
			// waits for the mocked rows, not the server-rendered ones.
			await expect(host.locator('[data-row="tv"]')).toHaveAttribute('data-state', 'green', { timeout: 10_000 });
			await expect(host.locator('[data-row="maker"]')).toHaveAttribute('data-state', rows[2]!.state);
			await expect(host.locator('[data-row="room"]')).toContainText(rows[5]!.status);
			await scale();
			const advice = host.locator('[data-row="lyrics"] .advice summary');
			if (name === 'ready-advice' && (await advice.count())) {
				await shot(host, testInfo, `ready-advice-closed-${tag}`);
				await advice.click();
			}
			await shot(host, testInfo, `${name}-${tag}`);
		}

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
