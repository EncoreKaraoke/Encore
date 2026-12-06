// Proposal 42: when nobody's queued, the room is offered three songs it sings that are already made. Never a song that
// isn't ready, never one sung tonight, one per artist; the phone's Queue offers them with Sing it, and the host's switch
// takes them away whole. On the new TV, T-02's Up for grabs shows the same songs.
// `GRABS_SHOTS=<dir>` also writes the phone frames and a filmstrip. See docs/SERVER.md#up-for-grabs.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { helloSync, seedGrabs as seed } from '../../world/grabs';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// A file-backed DB, so the plays written while core is down are there when it boots again.
test.use({ coreEnv: { ENCORE_EPHEMERAL: '0', ENCORE_PREVIEW_UI: '1' } });

const shots = process.env.GRABS_SHOTS;
const ROOT = '[data-ui="enc-tv"]';
const PHONE_GRABS = '[data-testid="phone-up-for-grabs"]';
/** The songs on the wire, as every phone and the TV are sent them. */
const offered = async (page: Page) =>
	((await helloSync(page)).upForGrabs as { title: string }[] | undefined)?.map((s) => s.title);

test('the room is offered the three most-sung ready songs, never one sung tonight or not made, one per artist', async ({
	world
}) => {
	test.setTimeout(180_000);
	await seed(world);
	const ana = await world.openPhone('Ana');
	await expect.poll(() => offered(ana), { timeout: 15_000 }).toEqual(['Song 1', 'Song 2', 'Song 3']);
	// Not made (Song 6, the most played of all), and sung tonight (Song 0): never offered. Songs only on the wire: no
	// singer's id, name or colour.
	const songs = (await helloSync(ana)).upForGrabs as Record<string, unknown>[];
	expect(songs.map((s) => s.artist)).toEqual(['ABBA', 'Toto', 'Journey']);
	for (const s of songs) expect(Object.keys(s).sort()).toEqual(['artist', 'mediaId', 'title']);
});

test('T-02 shows the same three songs under Up for grabs while nobody is queued', async ({ world }) => {
	test.setTimeout(180_000);
	await seed(world);
	const tv = await world.openTv();
	await world.openPhone('Ana');
	await expect(tv.locator(ROOT)).toHaveAttribute('data-screen', 'T-02', { timeout: 15_000 });
	await expect(tv.locator(`${ROOT} [data-t02]`)).toContainText('Up for grabs');
	await expect(tv.locator(`${ROOT} [data-t02] [data-idea] .song`)).toHaveText(['Song 1', 'Song 2', 'Song 3'], {
		timeout: 15_000
	});
	// The column drops songs from the bottom rather than cut one (TVS-14): every song shown sits inside it, the first
	// always shown.
	const fit = () =>
		tv.locator(`${ROOT} [data-col="right"]`).evaluate((col) => {
			const bottom = col.getBoundingClientRect().bottom;
			const shown = [...col.querySelectorAll<HTMLElement>('[data-idea]')].filter((e) => !e.hidden);
			return { shown: shown.length, cut: shown.filter((e) => e.getBoundingClientRect().bottom > bottom + 0.5).length };
		});
	await expect.poll(async () => (await fit()).cut, { timeout: 5_000 }).toBe(0);
	expect((await fit()).shown).toBeGreaterThan(0);
});

test("the queue's empty state offers the same songs, and Sing it starts one with no wait (PR 2)", async ({ world }) => {
	test.setTimeout(180_000);
	await seed(world);
	const ana = await world.openPhone('Ana');
	await ana.goto('/queue');
	const list = ana.locator(PHONE_GRABS);
	await expect.poll(() => list.locator('.g-title').allTextContents(), { timeout: 15_000 }).toEqual(await offered(ana));
	for (const [w, h] of [
		[390, 844],
		[320, 568]
	] as const) {
		await ana.setViewportSize({ width: w, height: h });
		const sing = list.getByRole('button', { name: 'Sing it' }).first();
		expect((await sing.boundingBox())!.height, `Sing it is a 44 px target at ${w}`).toBeGreaterThanOrEqual(44);
		const fits = await ana.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
		expect(fits, `the queue scrolls sideways at ${w}`).toBe(true);
		if (shots) {
			mkdirSync(shots, { recursive: true });
			await ana.screenshot({ path: join(shots, `phone-queue-up-for-grabs-${w}.png`) });
		}
	}
	await ana.setViewportSize({ width: 390, height: 844 });

	// A ready song is a plain add: it is Ana's turn at once, nothing says it is being made, and the songs leave the wire.
	// The seeded songs are stub files, so this probe stops short of the audio itself.
	const first = (await list.locator('.g-title').first().textContent())!;
	// A key this phone last sang the song in rides the add, as on Songs (`rememberedKey`).
	const firstId = ((await helloSync(ana)).upForGrabs as { mediaId: string }[])[0]!.mediaId;
	await ana.evaluate((id) => localStorage.setItem(`encore:key:${id}`, '2'), firstId);
	// With GRABS_SHOTS, the tap frame by frame for the GIF: a few frames before it, then the list leaving.
	let filming = !!shots;
	const film = (async () => {
		for (let i = 0; filming && i < 60; i++)
			await ana.screenshot({ path: join(shots!, `tap-${String(i).padStart(3, '0')}.png`) });
	})();
	if (shots) await ana.waitForTimeout(400);
	await list.getByRole('button', { name: 'Sing it' }).first().click();
	await expect(list).toHaveCount(0, { timeout: 10_000 });
	if (shots) await ana.waitForTimeout(1_200);
	filming = false;
	await film;
	await expect(ana.getByText(first, { exact: true }).first()).toBeVisible();
	await expect(ana.getByText(/Making karaoke/)).toHaveCount(0);
	const entry = async () =>
		((await helloSync(ana)).entries as unknown as { mediaId: string; keyShift?: number }[]).find(
			(e) => e.mediaId === firstId
		);
	await expect.poll(async () => (await entry())?.keyShift, { timeout: 10_000 }).toBe(2);
});

test('a song on and nothing queued: "Nobody\'s up next" offers the other songs, and the stage shows none (#1535)', async ({
	world
}) => {
	test.setTimeout(180_000);
	await seed(world);
	// The seeded songs are stub files the TV cannot play, so the song on stage is a demo track the fake worker makes.
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const tv = await world.openTv();
		const ana = await world.openPhone('Ana');
		await readySong(world, ana, 'caroline');
		await queueReady(ana, 'caroline');
		await expect(tv.locator(`${ROOT}[data-screen="T-04"] p.ly`).first()).toBeVisible({ timeout: 30_000 });

		// Ana's song is on and nobody is after it: every Queue still offers the room's songs, never the one playing.
		// Theo is not singing, so his Queue is the empty state alone.
		const theo = await world.openPhone('Theo');
		for (const p of [ana, theo]) {
			await p.goto('/queue');
			await expect(p.getByText("Nobody's up next")).toBeVisible({ timeout: 15_000 });
			const titles = p.locator(PHONE_GRABS).locator('.g-title');
			await expect(titles).toHaveText(['Song 1', 'Song 2', 'Song 3'], { timeout: 15_000 });
		}
		// The TV is on stage: T-04 draws no song ideas.
		await expect(tv.locator(ROOT)).toHaveAttribute('data-screen', 'T-04');
		await expect(tv.locator(`${ROOT} [data-idea]`)).toHaveCount(0);
		if (shots) mkdirSync(shots, { recursive: true });
		for (const [w, h, big] of [
			[390, 844, false],
			[320, 568, false],
			[320, 568, true]
		] as const) {
			await theo.setViewportSize({ width: w, height: h });
			// 200% text, the browser's text-only zoom, as less-text.spec.ts does it.
			await theo.evaluate((on) => document.documentElement.style.setProperty('font-size', on ? '32px' : ''), big);
			const fits = await theo.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
			expect(fits, `the queue scrolls sideways at ${w}${big ? ' at 200%' : ''}`).toBe(true);
			const tag = `${w}${big ? ' at 200%' : ''}`;
			// The bottom row too (#1587): at 200% text the list is taller than the screen, so it is the one the dock
			// could cover.
			const last = theo.locator(PHONE_GRABS).getByRole('button', { name: 'Sing it' }).last();
			await last.scrollIntoViewIfNeeded();
			const lastBox = (await last.boundingBox())!;
			expect(lastBox.height, `the last Sing it is a 44 px target at ${tag}`).toBeGreaterThanOrEqual(44);
			const dockTop = await theo.locator('.dock').evaluate((d) => d.getBoundingClientRect().top);
			expect(lastBox.y + lastBox.height, `the dock covers the last Sing it at ${tag}`).toBeLessThanOrEqual(dockTop);
			const sing = theo.locator(PHONE_GRABS).getByRole('button', { name: 'Sing it' }).first();
			expect((await sing.boundingBox())!.height, `Sing it is a 44 px target at ${tag}`).toBeGreaterThanOrEqual(44);
			await sing.scrollIntoViewIfNeeded();
			if (shots) await theo.screenshot({ path: join(shots, `phone-nobody-up-next-${w}${big ? '-200' : ''}.png`) });
		}
	} finally {
		await worker.stop();
	}
});

test("the host's switch takes the songs off the wire and the Queue, and puts them back", async ({ world }) => {
	test.setTimeout(180_000);
	await seed(world);
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await expect.poll(() => offered(host), { timeout: 15_000 }).toHaveLength(3);

	// The switch's page went with #2821; Room settings has no Up for grabs row (D-43), so it is set by the room's route.
	const grabs = async (on: boolean) =>
		expect((await host.request.put('/api/room/settings', { data: { patch: { upForGrabs: on } } })).ok()).toBe(true);
	await grabs(false);
	// Off: the field is gone from the sync.
	await expect.poll(async () => Object.hasOwn(await helloSync(host), 'upForGrabs'), { timeout: 10_000 }).toBe(false);
	// And the queue's empty state is today's: no songs, Find a song as the one primary.
	await host.goto('/queue');
	await expect(host.getByRole('link', { name: 'Find a song' })).toBeVisible();
	await expect(host.locator(PHONE_GRABS)).toHaveCount(0);

	await grabs(true);
	await expect.poll(() => offered(host), { timeout: 10_000 }).toEqual(['Song 1', 'Song 2', 'Song 3']);
});
