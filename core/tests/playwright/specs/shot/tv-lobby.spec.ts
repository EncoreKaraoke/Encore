// THE TV'S IDLE SCREENS (#1427), on the new TV: T-01 attract, T-02 the lobby, and T-05 while a song is made. Each
// fact said once, top to bottom in order, and the host's notice about an unroutable address never on them. Each frame
// is written BEFORE its checks, so a failing run still leaves its frames.
// Dropped from the old TV's version: the single centred column. T-01 puts the QR beside its copy and T-02 is two
// columns, so the order is checked within a column; probe/tv-lobby-fits holds how T-02 fits. The making wait is T-05
// on the new TV, not a line in the lobby, so that test now reads T-05.
import { test, expect, type World } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { SEL } from '../../world/selectors';
import { seedGrabs } from '../../world/grabs';
import { t } from '$lib/copy/en-tv';
import type { Page, TestInfo } from '@playwright/test';

test.use({ coreEnv: { ENCORE_EPHEMERAL: '0', ENCORE_PREVIEW_UI: '1' } });
test.setTimeout(180_000);

const SIZES = [
	[1920, 1080],
	[1280, 720]
] as const;

const ROOT = '[data-ui="enc-tv"]';

/** Shoot, then pin: `column`'s parts run top to bottom in this order with nothing off screen, and each of `once` is
 *  said exactly once on the whole TV. */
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
					return r ? { s, top: r.top, bottom: r.bottom } : { s, missing: true };
				}),
			column
		);
		reads.push({ w, h, boxes, text: await tv.locator(ROOT).innerText() });
	}
	await tv.setViewportSize({ width: 1920, height: 1080 });

	for (const { w, h, boxes, text } of reads) {
		for (const b of boxes) expect(b, `${name} at ${w}: ${b.s} is not on the screen`).not.toHaveProperty('missing');
		const placed = boxes as { s: string; top: number; bottom: number }[];
		for (const b of placed) {
			expect(b.top, `${name} at ${w}: ${b.s} runs off the top`).toBeGreaterThanOrEqual(0);
			expect(b.bottom, `${name} at ${w}: ${b.s} runs off the bottom`).toBeLessThanOrEqual(h);
		}
		for (let i = 1; i < placed.length; i++)
			expect(
				placed[i]!.top,
				`${name} at ${w}: ${placed[i]!.s} is not below ${placed[i - 1]!.s}`
			).toBeGreaterThanOrEqual(placed[i - 1]!.bottom - 1);
		for (const fact of once)
			expect(
				text.split(fact).length - 1,
				`${name} at ${w}: "${fact}" is said ${text.split(fact).length - 1} times`
			).toBe(1);
		expect(text, `${name} at ${w}: the host's notice is on the stage`).not.toContain("Phones can't open");
	}
}

const address = (world: World) => new URL(world.baseURL).host;

/** Warm-up for the whole test: on auto, the phase clock's 10 s tick moves the room to the wall clock's phase, which
 *  between 22:00 and 06:00 is peak or late, and T-02 then looks different by the hour of the run. */
async function holdWarmup(phone: Page): Promise<void> {
	const res = await phone.request.put('/api/room/phase', { data: { mode: 'manual' } });
	expect(res.ok(), `PUT /api/room/phase manual: ${res.status()} ${await res.text()}`).toBe(true);
}

async function onScreen(tv: Page, screen: string): Promise<void> {
	await expect(tv.locator(ROOT)).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	await expect(tv.locator(ROOT)).toHaveAttribute('data-screen', screen, { timeout: 15_000 });
}

test('attract: the phrase, then the address, then the code, each once', async ({ world }, testInfo) => {
	const tv = await world.openTv();
	await onScreen(tv, 'T-01');
	await expect(tv.locator('.attract .mount svg').first()).toBeVisible();
	await pin(
		tv,
		testInfo,
		'tv-attract',
		['.attract .hero', '.attract .address', '.attract .code', '.attract .live'],
		[address(world), t.tv.code(world.code), t.tv.t01.hero]
	);
});

test('the lobby with nobody picking, on a box with nothing to offer', async ({ world }, testInfo) => {
	const tv = await world.openTv();
	await holdWarmup(await world.openPhone('Maya'));
	await onScreen(tv, 'T-02');
	await expect(tv.locator('.lobby[data-empty]')).toBeVisible();
	await expect(tv.locator('.lobby [data-idea]')).toHaveCount(0);
	await pin(
		tv,
		testInfo,
		'tv-lobby-empty',
		['.lobby [data-col=left] > :first-child', '.lobby .name.sub'],
		[t.tv.t02.micFree, address(world), t.tv.code(world.code), 'Maya']
	);
	// Nothing to offer is no Up for grabs section at all, heading included.
	await expect(tv.locator('.lobby h2.heading')).toHaveCount(0);
	await pin(tv, testInfo, 'tv-lobby-empty-right', ['.lobby [data-join-card]'], []);
});

test('the lobby with Up for grabs, and with the switch off', async ({ world }, testInfo) => {
	await seedGrabs(world);
	const tv = await world.openTv();
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await holdWarmup(host);
	await onScreen(tv, 'T-02');
	await expect(tv.locator('.lobby [data-idea]')).toHaveCount(3, { timeout: 15_000 });
	await pin(
		tv,
		testInfo,
		'tv-lobby-up-for-grabs',
		['.lobby [data-join-card]', '.lobby h2.heading'],
		[t.tv.t02.upForGrabs, 'Song 1', address(world), t.tv.code(world.code)]
	);

	expect((await host.request.put('/api/room/settings', { data: { patch: { upForGrabs: false } } })).ok()).toBe(true);
	await expect(tv.locator('.lobby [data-idea]')).toHaveCount(0, { timeout: 10_000 });
	await pin(
		tv,
		testInfo,
		'tv-lobby-up-for-grabs-off',
		['.lobby [data-join-card]'],
		[address(world), t.tv.code(world.code)]
	);
});

// GAP: with no songs to offer (the switch off, or a box with nothing made), T-02 still shows the "Up for grabs"
// heading over nothing. T02Lobby.svelte's header names section 12's "Ideas empty" row for that case; it isn't built.
test.fixme('with no songs to offer, T-02 shows no bare Up for grabs heading', async ({ world }) => {
	const tv = await world.openTv();
	await holdWarmup(await world.openPhone('Maya'));
	await onScreen(tv, 'T-02');
	await expect(tv.locator('.lobby [data-idea]')).toHaveCount(0);
	await expect(tv.locator('.lobby h2.heading')).toHaveCount(0);
});

test('while a song is made: T-05 says the wait once, for the singer it is for', async ({ world }, testInfo) => {
	const worker = await startFakeWorker(world, { slowMs: 60_000 });
	try {
		await world.awaitDemoTrack('caroline');
		const tv = await world.openTv();
		const ana = await world.openPhone('Ana');
		await openBrowseFromHome(ana);
		await ana.locator(SEL.search).fill('caroline');
		await ana
			.locator(SEL.songRow)
			.filter({ hasText: /caroline/i })
			.locator(SEL.singAction)
			.first()
			.click();
		await onScreen(tv, 'T-05');
		await expect(tv.locator('.making')).not.toHaveAttribute('data-state', 'error');
		await pin(tv, testInfo, 'tv-making', [], [t.tv.t05.hero('Ana')]);
	} finally {
		await worker.stop();
	}
});
