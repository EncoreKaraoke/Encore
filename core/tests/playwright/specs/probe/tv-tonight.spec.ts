// Proposal 29 PR 4, on the new TV: a tap on "Show the night" holds T-11 "So far" for the server's 10 s, then the lobby
// again. Its cards are the server's recap: songs, the loudest song so far and cheers (counted as people, D-06), and a
// singer who said "Don't keep my nights" is never named or coloured on the screen or in what the TV is sent. Tap to
// T-11 <= 300 ms. Frames at 1920 and 1280 in the test's output.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { rawReact } from '../../world/reactions';
import { serverPlayback } from './audio-probe-support';
import type { Page, TestInfo } from '@playwright/test';
import type { World } from '../../world/fixtures';

test.setTimeout(240_000);
test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const SO_FAR = '[data-screen="T-11"] [data-so-far]';
const LOBBY = '[data-screen="T-02"]';

async function ready(world: World, phone: Page, query: string): Promise<void> {
	const track = await world.awaitDemoTrack(query);
	expect((await phone.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
	await expect
		.poll(
			async () => {
				const body = (await phone.request.get('/api/library').then((r) => r.json())) as {
					library: { id: string; instrumentalRef?: string | null }[];
				};
				return body.library.some((m) => m.id === track.id && !!m.instrumentalRef);
			},
			{ timeout: 60_000, message: `"${track.title}" never reached ready` }
		)
		.toBe(true);
}

/** The demo files are named like `sweet-caroline`; the frames show a song's real title. */
async function retitle(world: World, host: Page, query: string, title: string) {
	const track = await world.awaitDemoTrack(query);
	const res = await host.request.patch(`/api/admin/library/${track.id}`, { data: { title } });
	expect(res.status(), `rename "${query}"`).toBe(200);
}

const current = async (world: World) => (await serverPlayback(world.baseURL)).state.currentEntryId;

async function openNewTv(world: World): Promise<Page> {
	const tv = await world.openTv();
	await tv.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	await expect(tv.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	return tv;
}

/** One turn, start to finish, with `cheers` claps from `fan` while it plays. It plays out (the fixture songs are 8 s):
 *  a skip under 30 s is a false start, which the recap never counts (DL-BLD-59). */
async function turn(world: World, singer: Page, query: string, fan?: Page, cheers = 0) {
	await queueReady(singer, query);
	await expect.poll(() => current(world), { timeout: 30_000 }).not.toBeNull();
	for (let i = 0; i < cheers; i++) await rawReact(fan!);
	await expect.poll(() => current(world), { timeout: 30_000 }).toBeNull();
}

async function frames(tv: Page, testInfo: TestInfo, name: string) {
	for (const [w, h] of [
		[1920, 1080],
		[1280, 720]
	] as const) {
		await tv.setViewportSize({ width: w, height: h });
		await tv.screenshot({ path: testInfo.outputPath(`${name}-${w}.png`) });
	}
	await tv.setViewportSize({ width: 1920, height: 1080 });
}

/** The host's tap on "Show the night", to T-11 on the TV, both stamped in their own pages. */
async function showNight(host: Page, tv: Page): Promise<number> {
	await tv.evaluate((sel) => {
		const w = window as unknown as { soFarAt?: number };
		delete w.soFarAt;
		new MutationObserver((_, obs) => {
			if (document.querySelector(sel)) {
				w.soFarAt = Date.now();
				obs.disconnect();
			}
		}).observe(document.body, { childList: true, subtree: true });
	}, SO_FAR);
	await host.goto('/queue');
	const button = host.getByTestId('show-night');
	await expect(button).toBeVisible();
	// The tap is the real pointerdown, taken in the page (docs/E2E.md): timed from Node, Playwright's click spent up to
	// 295 ms reaching the page under load (#1412).
	await host.evaluate(() => {
		const w = window as unknown as { tappedAt?: number };
		delete w.tappedAt;
		const stamp = (e: Event) => (w.tappedAt ??= performance.timeOrigin + e.timeStamp);
		document.addEventListener('pointerdown', stamp, { capture: true, once: true });
	});
	await button.click();
	await expect(tv.locator(SO_FAR)).toBeVisible();
	// NaN, not a pass, when either stamp is missing.
	const at = await tv.evaluate(() => (window as unknown as { soFarAt?: number }).soFarAt ?? NaN);
	const tappedAt = await host.evaluate(() => (window as unknown as { tappedAt?: number }).tappedAt ?? NaN);
	return at - tappedAt;
}

const card = (tv: Page, kind: 'songs' | 'loud' | 'cheers') => tv.locator(`${SO_FAR} [data-recap-card="${kind}"]`);

test('the host shows the night: T-11 with the songs, the loudest and the cheers, then back to the lobby', async ({
	world
}, testInfo) => {
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		const maya = await world.openPhone('Maya');
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		await ready(world, theo, 'caroline');
		await ready(world, maya, 'believin');
		await retitle(world, host, 'caroline', 'Sweet Caroline');
		await retitle(world, host, 'believin', "Don't Stop Believin'");
		const tv = await openNewTv(world);
		await turn(world, theo, 'caroline', maya, 3);
		await turn(world, maya, 'believin', theo, 2);

		// A Party control since the settings split: a joined guest has "Show the night" too.
		await maya.goto('/queue');
		await expect(maya.getByTestId('show-night')).toHaveCount(1);

		await expect(tv.locator(LOBBY)).toBeVisible();
		// The host's Queue tab, with nothing on: "Show the night" under the empty state, a 44 px target at 390 and 320.
		await host.goto('/queue');
		const button = host.getByTestId('show-night');
		await expect(button).toBeVisible();
		for (const [w, h] of [
			[390, 844],
			[320, 568]
		] as const) {
			await host.setViewportSize({ width: w, height: h });
			await button.scrollIntoViewIfNeeded();
			expect((await button.boundingBox())!.height, 'Show the night is a 44 px target').toBeGreaterThanOrEqual(44);
			await host.screenshot({ path: testInfo.outputPath(`queue-show-night-${w}.png`) });
		}
		await host.setViewportSize({ width: 390, height: 844 });
		const tapMs = await showNight(host, tv);
		testInfo.annotations.push({ type: 'tap to T-11', description: `${tapMs} ms` });
		console.log(`tap to T-11: ${tapMs} ms (budget 300)`);
		expect(tapMs, 'tap to T-11').toBeLessThanOrEqual(300);
		await expect(host.getByText('Sent to the TV.', { exact: true })).toBeVisible();

		await expect(card(tv, 'songs').locator('[data-stat]')).toHaveText('2');
		// Cheers count people (D-06): Maya's three claps for Theo are one cheer, Theo's two for Maya another.
		await expect(card(tv, 'cheers').locator('[data-stat]')).toHaveText('2');
		await expect(card(tv, 'loud')).toContainText(/Sweet Caroline|Don't Stop Believin'/);
		await frames(tv, testInfo, 'so-far');

		// Then the lobby again, by itself, after the server's 10 s.
		await expect(tv.locator(LOBBY)).toBeVisible({ timeout: 15_000 });
		await expect(tv.locator(SO_FAR)).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

test('with a singer who said "Don\'t keep my nights", T-11 counts her song but never names or colours her', async ({
	world
}, testInfo) => {
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		expect((await ana.request.put('/api/me/nights/keep', { data: { keep: false } })).ok()).toBe(true);
		await ready(world, theo, 'caroline');
		await ready(world, ana, 'prayer');
		await retitle(world, host, 'caroline', 'Sweet Caroline');
		await retitle(world, host, 'prayer', 'Livin on a Prayer');
		const tv = await openNewTv(world);
		// Ana's song is the loudest: four claps from Theo against Ana's one.
		await turn(world, ana, 'prayer', theo, 4);
		await turn(world, theo, 'caroline', ana, 1);
		const colourOf = (p: Page) =>
			p.evaluate(async () => ((await (await fetch('/api/me')).json()) as { singer: { color: string } }).singer.color);
		const anaColor = await colourOf(ana);

		// What the TV is sent from here, read off its socket, so a name the screen never draws is caught too.
		const sent: string[] = [];
		tv.on('websocket', (ws) =>
			ws.on('framereceived', (f) => {
				if (typeof f.payload === 'string') sent.push(f.payload);
			})
		);
		await tv.reload();
		await expect(tv.locator(LOBBY)).toBeVisible();
		await showNight(host, tv);

		await expect(card(tv, 'songs').locator('[data-stat]')).toHaveText('2');
		await frames(tv, testInfo, 'so-far-opted-out');
		const text = await tv.locator(SO_FAR).innerText();
		expect(text).not.toContain('Ana');
		expect(text).not.toContain('Livin on a Prayer');
		const rgb = (hex: string) => {
			const n = parseInt(hex.replace('#', ''), 16);
			return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
		};
		const colours = await tv.locator(SO_FAR).evaluate((root) =>
			[root, ...root.querySelectorAll('*')].flatMap((el) => {
				const s = getComputedStyle(el);
				return [s.color, s.backgroundColor, s.borderColor];
			})
		);
		expect(colours, "Ana's colour is painted").not.toContain(rgb(anaColor));
		const recaps = sent.filter((s) => s.includes('"recap"'));
		expect(recaps.length, 'the TV was sent the recap').toBeGreaterThan(0);
		for (const s of recaps) {
			expect(s, "the TV's recap names Ana's song").not.toContain('Livin on a Prayer');
		}
	} finally {
		await worker.stop();
	}
});
