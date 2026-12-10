// Proposal 42: when nobody's queued, the room is offered three songs it sings that are already made. Never a song that
// isn't ready, never one sung tonight, one per artist; and the host's switch takes them away whole. On the new TV,
// T-02's Up for grabs shows the same songs, and so does the Line's empty Everyone view on a phone, where a tap adds one
// as your turn. See docs/SERVER.md#up-for-grabs.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openLine, queueReady, readySong } from '../../world/actors';
import { seedGrabs as seed } from '../../world/grabs';
import { helloRoom } from '../../world/frames';
import type { Page } from '@playwright/test';

// A file-backed DB, so the plays written while core is down are there when it boots again.
test.use({ coreEnv: { ENCORE_EPHEMERAL: '0' } });

const ROOT = 'main.scene';
/** The songs on the wire, as every phone and the TV are sent them. */
const offered = async (page: Page) => (await helloRoom(page)).room.upForGrabs?.map((s) => s.title);

test('the room is offered the three most-sung ready songs, never one sung tonight or not made, one per artist', async ({
	world
}) => {
	test.setTimeout(180_000);
	await seed(world);
	const ana = await world.openPhone('Ana');
	await expect.poll(() => offered(ana), { timeout: 15_000 }).toEqual(['Song 1', 'Song 2', 'Song 3']);
	// Not made (Song 6, the most played of all), and sung tonight (Song 0): never offered. Songs only on the wire: no
	// singer's id, name or colour.
	const songs = (await helloRoom(ana)).room.upForGrabs ?? [];
	expect(songs.map((s) => s.artist)).toEqual(['ABBA', 'Toto', 'Journey']);
	for (const s of songs) expect(Object.keys(s).sort()).toEqual(['artist', 'songId', 'title']);
});

test('T-02 shows the same three songs under Up for grabs while nobody is queued', async ({ world }) => {
	test.setTimeout(180_000);
	await seed(world);
	const tv = await world.openTv();
	await world.openPhone('Ana');
	await expect(tv.locator(ROOT)).toHaveAttribute('data-screen', 'T-02', { timeout: 15_000 });
	await expect(tv.locator(`${ROOT} [data-t02]`)).toContainText('Up for grabs');
	// #5175: the column shows them in as many as fit (#4689): in warm-up, under the join card, that is two at 1080p,
	// so the rotation's groups are read, in order, until all three have shown; the first group leads with Song 1.
	const songs = tv.locator(`${ROOT} [data-t02] [data-idea] .song`);
	await expect(songs.first()).toHaveText('Song 1', { timeout: 15_000 });
	const seen: string[] = [];
	await expect
		.poll(
			async () => {
				for (const s of await songs.allTextContents()) if (!seen.includes(s.trim())) seen.push(s.trim());
				return seen;
			},
			{ timeout: 30_000, intervals: [250] }
		)
		.toEqual(['Song 1', 'Song 2', 'Song 3']);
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

test('a song on and nothing queued: the stage shows no song ideas (#1535)', async ({ world }) => {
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

		// Ana's song is on and nobody is after it: the wire still offers the room's songs, never the one playing.
		await expect.poll(() => offered(ana), { timeout: 15_000 }).toEqual(['Song 1', 'Song 2', 'Song 3']);
		// The TV is on stage: T-04 draws no song ideas.
		await expect(tv.locator(ROOT)).toHaveAttribute('data-screen', 'T-04');
		await expect(tv.locator(`${ROOT} [data-idea]`)).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

test("the host's switch takes the songs off the wire, and puts them back", async ({ world }) => {
	test.setTimeout(180_000);
	await seed(world);
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await expect.poll(() => offered(host), { timeout: 15_000 }).toHaveLength(3);

	// The switch's page went with #2821; Room settings has no Up for grabs row (D-43), so it is set by the room's route.
	const grabs = async (on: boolean) =>
		expect((await host.request.put('/api/room/settings', { data: { patch: { upForGrabs: on } } })).ok()).toBe(true);
	await grabs(false);
	// Off: none offered.
	await expect.poll(async () => (await helloRoom(host)).room.upForGrabs ?? null, { timeout: 10_000 }).toBeNull();

	await grabs(true);
	await expect.poll(() => offered(host), { timeout: 10_000 }).toEqual(['Song 1', 'Song 2', 'Song 3']);
});

test('the Line`s empty state offers the same songs, and a tap starts the night with one of them', async ({
	world
}, testInfo) => {
	test.setTimeout(180_000);
	await seed(world);
	const ana = await world.openPhone('Ana');
	await openLine(ana);
	const grabs = ana.locator('[data-region="line-grabs"]');
	await expect(grabs).toContainText('Up for grabs', { timeout: 15_000 });
	await expect(grabs.locator('button b')).toHaveText(['Song 1', 'Song 2', 'Song 3']);
	// The songs say it already: no "No one in line yet." above them.
	await expect(ana.getByText('No one in line yet.')).toHaveCount(0);
	await ana.screenshot({ path: testInfo.outputPath('line-grabs.png') });

	await grabs.getByRole('button', { name: 'Sing Song 2' }).click();
	// The night has started: Song 2 is Ana's turn, and with nobody ahead it goes straight on.
	await expect
		.poll(
			async () => {
				const r = await helloRoom(ana);
				return r.turns.length + (r.now ? 1 : 0);
			},
			{ timeout: 10_000 }
		)
		.toBe(1);
	await expect(ana.getByText('Song 2').first()).toBeVisible({ timeout: 10_000 });
	await ana.screenshot({ path: testInfo.outputPath('line-grabs-added.png') });
});
