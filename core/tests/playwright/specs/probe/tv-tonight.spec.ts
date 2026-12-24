// Proposal 29 PR 4, on the new TV: "Show the night" (D-17, POST /api/room/night/show) holds T-11 "So far" for the
// server's 10 s, then the lobby again. Its cards are the server's recap: songs, the loudest song so far and cheers
// (counted as people, D-06), and a singer who said "Don't keep my nights" is never named or coloured on the screen or
// in what the TV is sent. Frames at 1920 and 1280 in the test's output. The host taps it in the Room hub's
// Tonight's moments (C-01), whose row is in the output at 390 and 320.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { rawReact } from '../../world/reactions';
import { toastSaying } from '../../world/toast';
import { serverPlayback } from './audio-probe-support';
import type { Page, TestInfo } from '@playwright/test';
import type { World } from '../../world/fixtures';

test.setTimeout(240_000);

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

/** Online, with its sound really running (openTv()'s soundOn resumes the real context): the songs play out here. */
const online = async (tv: Page) => {
	const scene = tv.locator('main.scene');
	await expect(scene).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	await expect(scene).not.toHaveAttribute('data-screen', 'T-07', { timeout: 10_000 });
};

async function openNewTv(world: World): Promise<Page> {
	const tv = await world.openTv();
	await online(tv);
	return tv;
}

/** One turn, start to finish, with `cheers` claps from `fan` while it plays. It plays out (the fixture songs are 8 s):
 *  a skip under 30 s is a false start, which the recap never counts (DL-BLD-59). */
async function turn(world: World, singer: Page, query: string, fan?: Page, cheers = 0) {
	await queueReady(singer, query);
	await expect.poll(() => current(world), { timeout: 30_000 }).not.toBeNull();
	// No cheers while the song waits for its Start (G-27 section 4, #5133): the claps go once it plays.
	if (cheers)
		await expect
			.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying, { timeout: 30_000 })
			.toBe(true);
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

/** The host taps "Show the night" in Room settings' Tonight group (ENC-NGSET-003), then T-11 on the TV. `shots`: the
 *  row at 390 and 320 first, in the test's output. */
async function showNight(host: Page, tv: Page, shots?: TestInfo): Promise<void> {
	const button = host.locator('[data-region="room-settings"]').getByRole('button', { name: /^Show the night/ });
	for (const width of shots ? [320, 390] : [390]) {
		await host.setViewportSize({ width, height: width === 320 ? 640 : 844 });
		await host.goto('/room');
		await expect(button).toBeEnabled({ timeout: 10_000 });
		await button.scrollIntoViewIfNeeded();
		if (shots) await host.screenshot({ path: shots.outputPath(`hub-show-night-${width}.png`) });
	}
	await button.click();
	// The toast itself: its words are in the toaster's live region too, once that region fills (#4704).
	await expect(toastSaying(host, 'On the TV now')).toBeVisible();
	await expect(tv.locator(SO_FAR)).toBeVisible();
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

		await expect(tv.locator(LOBBY)).toBeVisible();
		await showNight(host, tv, testInfo);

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
		// A singer carries a colour slot alone (#3337); the TV paints it as `--enc-color-singer-<slot>`.
		const slotOf = (p: Page) =>
			p.evaluate(async () => ((await (await fetch('/api/me')).json()) as { singer: { slot: number } }).singer.slot);
		const anaSlot = await slotOf(ana);

		// What the TV is sent from here, read off its socket, so a name the screen never draws is caught too.
		const sent: string[] = [];
		tv.on('websocket', (ws) =>
			ws.on('framereceived', (f) => {
				if (typeof f.payload === 'string') sent.push(f.payload);
			})
		);
		await tv.reload();
		await online(tv);
		await expect(tv.locator(LOBBY)).toBeVisible();
		await showNight(host, tv);

		await expect(card(tv, 'songs').locator('[data-stat]')).toHaveText('2');
		await frames(tv, testInfo, 'so-far-opted-out');
		const text = await tv.locator(SO_FAR).innerText();
		expect(text).not.toContain('Ana');
		expect(text).not.toContain('Livin on a Prayer');
		const anaColor = await tv.locator(SO_FAR).evaluate((root, slot) => {
			if (!getComputedStyle(root).getPropertyValue(`--enc-color-singer-${slot}`).trim()) return '';
			const probe = root.appendChild(document.createElement('span'));
			probe.style.color = `var(--enc-color-singer-${slot})`;
			const c = getComputedStyle(probe).color;
			probe.remove();
			return c;
		}, anaSlot);
		expect(anaColor, "Ana's slot has a colour on the TV").toMatch(/^rgb/);
		const colours = await tv.locator(SO_FAR).evaluate((root) =>
			[root, ...root.querySelectorAll('*')].flatMap((el) => {
				const s = getComputedStyle(el);
				return [s.color, s.backgroundColor, s.borderColor];
			})
		);
		expect(colours, "Ana's colour is painted").not.toContain(anaColor);
		const recaps = sent.filter((s) => s.includes('"recap"'));
		expect(recaps.length, 'the TV was sent the recap').toBeGreaterThan(0);
		for (const s of recaps) {
			expect(s, "the TV's recap names Ana's song").not.toContain('Livin on a Prayer');
		}
	} finally {
		await worker.stop();
	}
});
