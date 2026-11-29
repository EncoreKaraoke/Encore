// THE TV'S IDLE SCREENS ON SPOTLIGHT (#1427, docs/design/redesign.md §1). Attract and the lobby are one centred
// column, each fact said once: attract leads with the QR, the lobby with what to do, then the songs up for grabs,
// then the way in (QR, address, code). The host's notice about an unroutable address is never on them. Each frame is
// written BEFORE its checks, so the same spec run on an older build still leaves its "before" frames.
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { GRABS, seedGrabs } from '../../world/grabs';
import type { Page, TestInfo } from '@playwright/test';

test.use({ coreEnv: { ENCORE_EPHEMERAL: '0' } });
test.setTimeout(180_000);

const SIZES = [
	[1920, 1080],
	[1280, 720]
] as const;

/** Shoot, then pin: a centred column whose parts run top to bottom in this order, nothing off screen, and each of
 *  `once` said exactly once on the whole TV. */
async function pin(tv: Page, testInfo: TestInfo, name: string, column: string[], once: string[]): Promise<void> {
	// Both sizes are shot and read first, so a failing check still leaves every frame.
	const reads = [];
	for (const [w, h] of SIZES) {
		await tv.setViewportSize({ width: w, height: h });
		await tv.waitForTimeout(700);
		const path = testInfo.outputPath(`${name}-${w}.png`);
		await tv.screenshot({ path, animations: 'disabled', caret: 'hide' });
		await testInfo.attach(`${name}-${w}.png`, { path, contentType: 'image/png' });
		const boxes = await tv.evaluate(
			(sels) =>
				sels.map((s) => {
					const r = document.querySelector(s)?.getBoundingClientRect();
					return r ? { s, top: r.top, bottom: r.bottom, mid: (r.left + r.right) / 2 } : { s, missing: true };
				}),
			column
		);
		reads.push({ w, h, boxes, text: await tv.locator(SEL.tvRoot).innerText() });
	}
	await tv.setViewportSize({ width: 1920, height: 1080 });

	for (const { w, h, boxes, text } of reads) {
		for (const b of boxes) expect(b, `${name} at ${w}: ${b.s} is not on the screen`).not.toHaveProperty('missing');
		const placed = boxes as { s: string; top: number; bottom: number; mid: number }[];
		for (const b of placed) {
			expect(Math.abs(b.mid - w / 2), `${name} at ${w}: ${b.s} is off the centre line`).toBeLessThanOrEqual(2);
			expect(b.top, `${name} at ${w}: ${b.s} runs off the top`).toBeGreaterThanOrEqual(0);
			expect(b.bottom, `${name} at ${w}: ${b.s} runs off the bottom`).toBeLessThanOrEqual(h);
		}
		for (let i = 1; i < placed.length; i++)
			expect(
				placed[i]!.top,
				`${name} at ${w}: ${placed[i]!.s} is not below ${placed[i - 1]!.s}`
			).toBeGreaterThanOrEqual(placed[i - 1]!.bottom - 1);
		for (const fact of once)
			expect(text.split(fact).length - 1, `${name} at ${w}: "${fact}" is said more than once`).toBe(1);
		expect(text, `${name} at ${w}: the host's notice is on the stage`).not.toContain("Phones can't open");
	}
}

const address = (world: World) => new URL(world.baseURL).host;

test('attract: the QR first, then the address and the code, then the phrase', async ({ world }, testInfo) => {
	const tv = await world.openTv();
	await expect(tv.locator(SEL.attract)).toBeVisible();
	await pin(
		tv,
		testInfo,
		'tv-attract',
		['.attract .hero', '.attract .join-text', '.attract .phrase-kick', '.attract .phrase-line'],
		[address(world), 'Room code', world.code, 'Karaoke']
	);
});

test('the lobby with nobody picking, on a box with nothing to offer', async ({ world }, testInfo) => {
	const tv = await world.openTv();
	await world.openPhone('Maya');
	await expect(tv.locator(SEL.lobby)).toBeVisible();
	// The row's height is held while the switch is on, even empty.
	await expect(tv.locator(GRABS)).toBeAttached();
	await expect(tv.locator(`${GRABS} .grab`)).toHaveCount(0);
	await expect(tv.locator('.lobby .sub')).toHaveCount(0);
	await pin(
		tv,
		testInfo,
		'tv-lobby-empty',
		['.lobby h1', GRABS, '.lobby .hero', '.lobby .url', '.lobby .code', '.lobby .strip'],
		['Pick a song on your phone', address(world), world.code, 'Maya']
	);
});

test('the lobby with Up for grabs, and with the switch off', async ({ world }, testInfo) => {
	await seedGrabs(world);
	const tv = await world.openTv();
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await expect(tv.locator(`${GRABS} .grab`)).toHaveCount(3, { timeout: 15_000 });
	await pin(
		tv,
		testInfo,
		'tv-lobby-up-for-grabs',
		['.lobby h1', GRABS, '.lobby .hero', '.lobby .url', '.lobby .code', '.lobby .strip'],
		['Pick a song on your phone', 'Up for grabs', 'Song 1', address(world), world.code]
	);

	expect((await host.request.put('/api/settings/room', { data: { upForGrabs: false } })).ok()).toBe(true);
	await expect(tv.locator(GRABS)).toHaveCount(0, { timeout: 10_000 });
	await pin(
		tv,
		testInfo,
		'tv-lobby-up-for-grabs-off',
		['.lobby h1', '.lobby .hero', '.lobby .url', '.lobby .code', '.lobby .strip'],
		['Pick a song on your phone', address(world), world.code]
	);
});

test('the lobby while a song is made: the wait once, and the songs gone with their height held', async ({
	world
}, testInfo) => {
	await seedGrabs(world);
	const worker = await startFakeWorker(world, { slowMs: 60_000 });
	try {
		await world.awaitDemoTrack('caroline');
		const tv = await world.openTv();
		const ana = await world.openPhone('Ana');
		await expect(tv.locator(`${GRABS} .grab`)).toHaveCount(3, { timeout: 15_000 });
		await openBrowseFromHome(ana);
		await ana.locator(SEL.search).fill('caroline');
		await ana
			.locator(SEL.songRow)
			.filter({ hasText: /caroline/i })
			.locator(SEL.singAction)
			.first()
			.click();
		await expect(tv.locator('.lobby .sub')).toHaveText('This takes a minute', { timeout: 15_000 });
		await expect(tv.locator(GRABS)).not.toHaveClass(/\bon\b/);
		await pin(
			tv,
			testInfo,
			'tv-lobby-making',
			['.lobby h1', '.lobby .sub', GRABS, '.lobby .hero', '.lobby .url', '.lobby .code', '.lobby .strip'],
			['Making karaoke', 'This takes a minute', address(world), world.code, 'Ana']
		);
	} finally {
		await worker.stop();
	}
});
