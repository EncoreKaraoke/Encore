// Proposal 42, PR 1: when nobody's queued, the TV lobby offers three songs this room sings that are already made.
// Never a song that isn't ready, never one sung tonight, one per artist; the row holds its height, so it comes and goes
// with CLS 0; and the host's switch takes it away whole. `GRABS_SHOTS=<dir>` also writes the frames and a filmstrip.
// See docs/FRONTEND.md#up-for-grabs and docs/SERVER.md#up-for-grabs.
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { seedMadeLibrary } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import type { Page } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// A file-backed DB, so the plays written while core is down are there when it boots again.
test.use({ coreEnv: { ENCORE_EPHEMERAL: '0' } });

const DAY = 86_400_000;
const ARTISTS = ['Queen', 'ABBA', 'Toto', 'Journey', 'Heart', 'Blondie', 'Prince'];
const id = (i: number) => `01MADE${String(i).padStart(8, '0')}`;
const GRABS = '[data-testid="up-for-grabs"]';
const shots = process.env.GRABS_SHOTS;

/** Seven made songs (Song 6 is not ready) and the plays a past party left: Song 6 the most played, Song 0 next but
 *  sung tonight too, then Songs 1, 2, 3 and 4. So the row must read Song 1, Song 2, Song 3. */
async function seed(world: World): Promise<void> {
	await world.core.restart(() => {
		seedMadeLibrary(world.mediaDir, 7, { artist: (i) => ARTISTS[i]!, unready: [6] });
		const db = new DatabaseSync(join(world.core.dataDir, 'encore.sqlite'));
		const add = db.prepare('INSERT INTO plays (id, media_id, entry_id, at) VALUES (?, ?, ?, ?)');
		let n = 0;
		const played = (song: number, times: number, ago: number) => {
			for (let k = 0; k < times; k++, n++) add.run(`seedplay${n}`, id(song), `seedentry${n}`, Date.now() - ago - k);
		};
		played(6, 9, 3 * DAY);
		played(0, 5, 3 * DAY);
		played(0, 1, 3_600_000);
		played(1, 4, 3 * DAY);
		played(2, 3, 3 * DAY);
		played(3, 2, 3 * DAY);
		played(4, 1, 3 * DAY);
		db.close();
	});
}

/** The `queue:sync` a fresh socket from this page is sent, as the TV's hello reply is built. */
function helloSync(page: Page) {
	return page.evaluate(
		() =>
			new Promise<{ entries: { id: string; status: string }[]; upForGrabs?: unknown[] }>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
				ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', lastRev: -1 }));
				ws.onerror = () => reject(new Error('the probe socket would not open'));
				ws.onmessage = (e: MessageEvent<string>) => {
					const m = JSON.parse(e.data) as { type: string };
					if (m.type !== 'queue:sync') return;
					ws.close();
					resolve(m as never);
				};
			})
	);
}

/** Remove every turn still queued, as the Queue tab's remove does. */
async function clearQueue(page: Page): Promise<void> {
	const { entries } = await helloSync(page);
	await page.evaluate(
		async (ids) => {
			const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
			await new Promise((r) => (ws.onopen = r));
			for (const id of ids)
				ws.send(
					JSON.stringify({ type: 'queue:command', command: { clientOpId: `grabs-${id}`, op: { op: 'remove', id } } })
				);
		},
		entries.filter((e) => e.status !== 'done').map((e) => e.id)
	);
}

/** At 1920 and 1280: the lobby stays on screen and the row clears the QR. Frames too, with GRABS_SHOTS. */
async function frames(tv: Page, name: string): Promise<void> {
	if (shots) mkdirSync(shots, { recursive: true });
	for (const [w, h] of [
		[1920, 1080],
		[1280, 720]
	] as const) {
		await tv.setViewportSize({ width: w, height: h });
		await tv.waitForTimeout(500);
		const fit = await tv.evaluate((sel) => {
			const top = document.querySelector('.lobby .brand')!.getBoundingClientRect().top;
			const row = document.querySelector(sel)?.getBoundingClientRect();
			const qr = document.querySelector('.lobby .hero')!.getBoundingClientRect();
			return { top, clear: row ? qr.top - row.bottom : 0 };
		}, GRABS);
		expect(fit.top, `${name} at ${w}: the lobby runs off the top`).toBeGreaterThanOrEqual(0);
		expect(fit.clear, `${name} at ${w}: the row runs into the QR`).toBeGreaterThanOrEqual(0);
		if (shots) await tv.screenshot({ path: join(shots, `${name}-${w}.png`) });
	}
	await tv.setViewportSize({ width: 1920, height: 1080 });
}

const titles = (tv: Page) => tv.locator(`${GRABS} .grab b`).allTextContents();

test('the lobby offers the three most-sung ready songs, never one sung tonight or not made, one per artist', async ({
	world
}) => {
	test.setTimeout(180_000);
	await seed(world);
	const tv = await world.openTv();
	await world.openPhone('Ana');
	await expect(tv.locator(SEL.lobby)).toBeVisible();
	await expect.poll(() => titles(tv), { timeout: 15_000 }).toEqual(['Song 1', 'Song 2', 'Song 3']);
	await expect(tv.locator(GRABS)).toContainText('Up for grabs');
	await expect(tv.locator(`${GRABS} .grab`).first()).toContainText('ABBA');
	// Not made (the most played of all), and sung tonight: never offered.
	await expect(tv.locator(GRABS)).not.toContainText('Song 6');
	await expect(tv.locator(GRABS)).not.toContainText('Song 0');
	// Songs only on the wire: no singer's id, name or colour.
	const sync = await helloSync(tv);
	expect(sync.upForGrabs).toHaveLength(3);
	for (const s of sync.upForGrabs as Record<string, unknown>[])
		expect(Object.keys(s).sort()).toEqual(['artist', 'mediaId', 'title']);
	await frames(tv, 'tv-lobby-up-for-grabs');
});

test('a turn being made takes the songs away and an empty queue brings fresh ones, with nothing moving', async ({
	world
}) => {
	test.setTimeout(180_000);
	await seed(world);
	const worker = await startFakeWorker(world, { slowMs: 60_000 });
	try {
		await world.awaitDemoTrack('caroline');
		const tv = await world.openTv();
		const ana = await world.openPhone('Ana');
		await expect.poll(() => titles(tv), { timeout: 15_000 }).toHaveLength(3);
		// The row's own geometry: its height, and its gaps to the line above and the QR below. The lobby re-centres when
		// its headline changes (a pick, as on main), so the row's page position is not the measure; these are.
		const box = () =>
			tv.evaluate((sel) => {
				const r = document.querySelector(sel)!.getBoundingClientRect();
				const above = document.querySelector('.lobby .copy')!.getBoundingClientRect().bottom;
				const below = document.querySelector('.lobby .hero')!.getBoundingClientRect().top;
				return { height: r.height, width: r.width, gapAbove: r.top - above, gapBelow: below - r.bottom };
			}, GRABS);
		const rest = await box();
		const sub = await tv.locator('.lobby .sub').boundingBox();

		// Ana picks a song nobody has made: the lobby says so, and the songs fade out where they stood.
		await openBrowseFromHome(ana);
		await ana.locator(SEL.search).fill('caroline');
		await ana
			.locator(SEL.songRow)
			.filter({ hasText: /caroline/i })
			.locator(SEL.singAction)
			.first()
			.click();
		await expect(tv.locator(GRABS)).not.toHaveClass(/\bon\b/, { timeout: 15_000 });
		expect(await box(), 'the row moved when its songs left').toEqual(rest);
		const strip: Promise<void>[] = [];
		if (shots) {
			await tv.waitForTimeout(600);
			await frames(tv, 'tv-lobby-up-for-grabs-making');
			// The fade back in, frame by frame, for the GIF.
			let on = true;
			let i = 0;
			strip.push(
				(async () => {
					while (on && i < 40)
						await tv.screenshot({
							path: join(shots, `fade-${String(i++).padStart(3, '0')}.png`),
							clip: { x: 0, y: sub!.y - 40, width: 1920, height: 260 }
						});
				})()
			);
			setTimeout(() => (on = false), 1_500);
		}

		// The turn goes: the queue is empty again, and the songs fade back in.
		await clearQueue(ana);
		await expect(tv.locator(GRABS)).toHaveClass(/\bon\b/, { timeout: 15_000 });
		await Promise.all(strip);
		expect(await titles(tv)).toEqual(['Song 1', 'Song 2', 'Song 3']);
		expect(await box(), 'the row moved when its songs came back').toEqual(rest);
	} finally {
		await worker.stop();
	}
});

test("the host's switch takes the songs off the wire and the lobby, and puts them back", async ({ world, browser }) => {
	test.setTimeout(180_000);
	await seed(world);
	const tv = await world.openTv();
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await expect.poll(() => titles(tv), { timeout: 15_000 }).toHaveLength(3);

	for (const [w, h] of [
		[390, 844],
		[320, 568]
	] as const) {
		const ctx = await browser.newContext({ viewport: { width: w, height: h }, baseURL: world.baseURL });
		await ctx.addCookies(await host.context().cookies());
		const page = await ctx.newPage();
		await page.goto('/settings');
		const toggle = page.getByRole('switch', { name: "Suggest songs when nobody's queued" });
		await toggle.scrollIntoViewIfNeeded();
		await expect(toggle).toBeChecked();
		// The whole row is the target, as for the chorus switch beside it.
		const row = page.locator('label', { has: toggle });
		expect((await row.boundingBox())!.height, `the switch row is a 44 px target at ${w}`).toBeGreaterThanOrEqual(44);
		if (shots) {
			mkdirSync(shots, { recursive: true });
			await page.screenshot({ path: join(shots, `phone-settings-${w}.png`) });
		}
		await ctx.close();
	}

	await host.goto('/settings');
	const toggle = host.getByRole('switch', { name: "Suggest songs when nobody's queued" });
	await toggle.click();
	await expect(toggle).not.toBeChecked();
	// Off: the field is gone from the sync, and the lobby has no row at all.
	await expect(tv.locator(GRABS)).toHaveCount(0, { timeout: 10_000 });
	expect(await helloSync(tv)).not.toHaveProperty('upForGrabs');
	await frames(tv, 'tv-lobby-up-for-grabs-off');

	await toggle.click();
	await expect(toggle).toBeChecked();
	await expect.poll(() => titles(tv), { timeout: 10_000 }).toEqual(['Song 1', 'Song 2', 'Song 3']);
});
