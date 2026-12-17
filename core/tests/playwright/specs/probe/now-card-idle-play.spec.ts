// #2980, #5378: a reboot whose saved room names a playing entry that is gone heals it (state/store.ts `hydrate`), and
// boot then starts the ready turn itself, so the drawer's card (C1c NowCard) shows that song, not "Nothing on".
// "Nothing on" with Play is the gap a between-songs card holds (#5264): a ready turn waits while the TV shows it.
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { SEL } from '../../world/selectors';
import { en } from '$lib/copy/en';
import { serverPlayback } from './audio-probe-support';

// A file-backed DB, so the queue survives the reboot; a 40 s song for Theo, so it is still on when the card is read.
test.use({
	coreEnv: { ENCORE_EPHEMERAL: '0' },
	demoLibrary: [[...DEMO_LIBRARY, { file: 'long.wav', seconds: 40, hz: [220] }], { scope: 'test' }]
});

test('a reboot that lost the song on stage starts the next turn; the card shows it', async ({ world }, testInfo) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world);
	const maya = await world.openPhone('Maya');
	try {
		await readySong(world, maya, 'caroline');
		await readySong(world, maya, 'long');
	} finally {
		await worker.stop();
	}
	// Maya sings first (her phone goes to her turn), Theo is next.
	const theo = await world.openPhone('Theo');
	await queueReady(maya, 'caroline');
	await queueReady(theo, 'long');
	await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).not.toBeNull();

	await world.core.restart(() => {
		const db = new DatabaseSync(join(world.core.dataDir, 'encore.sqlite'));
		try {
			expect(db.prepare(`SELECT count(*) AS n FROM queue_entries WHERE status = 'queued'`).get()).toEqual({ n: 1 });
			db.prepare(`DELETE FROM queue_entries WHERE status = 'playing'`).run();
		} finally {
			db.close();
		}
	});
	// Boot reconciles the empty stage (#5378): Theo's turn starts by itself, with no Play to press.
	await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).not.toBeNull();

	// The fake worker writes WAV stems, which boot re-encodes to FLAC ("recompress legacy stems"); a TV loading the WAV
	// as it is swapped fails the song (#5509), so the TV comes once the swap is done. The song on stage is never
	// swapped (#5512 skips it until the next boot), so when reconcile starts "long" first it keeps its WAV.
	await expect
		.poll(async () => {
			const lib = (await theo.request.get('/api/library').then((r) => r.json())) as {
				library: { title: string; instrumentalRef?: string | null }[];
			};
			return lib.library.filter((m) => m.instrumentalRef?.endsWith('.wav')).every((m) => m.title === 'long');
		})
		.toBe(true);

	// Another guest's phone, on the drawer's card: the song on stage, not "Nothing on".
	await world.openTv();
	const ana = await world.openPhone('Ana');
	await ana.goto('/now');
	await expect(ana.locator('[data-now-card="playing"]')).toContainText(/long/i, { timeout: 20_000 });
	await expect(ana.locator('[data-now-card="nothing"]')).toHaveCount(0);
	for (const width of [390, 320]) {
		await ana.setViewportSize({ width, height: 844 });
		await ana.waitForTimeout(300);
		await ana.screenshot({ path: testInfo.outputPath(`now-card-idle-play-${width}.png`) });
	}
});

test('a turn waiting behind T-11 reads "Nothing on" with Play on the card, and Play starts it before the card ends', async ({
	world
}, testInfo) => {
	test.setTimeout(120_000);
	const current = async () => (await serverPlayback(world.baseURL)).state.currentEntryId;
	const worker = await startFakeWorker(world);
	const maya = await world.openPhone('Maya');
	try {
		await readySong(world, maya, 'caroline');
		await readySong(world, maya, 'long');
	} finally {
		await worker.stop();
	}
	await world.openTv();
	// One song sung, so the night has something to show; the line is empty after it.
	await queueReady(maya, 'caroline');
	await expect.poll(current, { timeout: 30_000 }).not.toBeNull();
	await expect.poll(current, { timeout: 30_000 }).toBeNull();
	const theo = await world.openPhone('Theo');
	await theo.goto('/search');
	await theo.locator(SEL.search).fill('long');
	const ana = await world.openPhone('Ana');
	await ana.goto('/now');

	// "Show the night" (T-11) holds the stage for its 10 s, so the turn added under it waits (`nextToStart`).
	expect((await ana.request.post('/api/room/night/show', { data: {} })).ok()).toBe(true);
	const shown = Date.now();
	await queueReady(theo, 'long');
	const card = ana.locator('[data-now-card="nothing"]');
	const play = card.getByRole('button', { name: en.room.playback.play });
	await expect(play).toBeVisible();
	expect(await current()).toBeNull();
	for (const width of [390, 320]) {
		await ana.setViewportSize({ width, height: 844 });
		await ana.screenshot({ path: testInfo.outputPath(`now-card-play-${width}.png`) });
	}
	// Inside the card's time, so it is Play that ends it and starts the turn (player.ts, the idle `play`).
	expect(Date.now() - shown).toBeLessThan(9_000);
	await play.click();
	await expect(ana.locator('[data-now-card="playing"]')).toContainText(/long/i, { timeout: 5_000 });
	expect(Date.now() - shown).toBeLessThan(10_000);
});

test('a song starting live shows on another phone’s card at once', async ({ world }) => {
	// Before #2980's fix the waiting `turn.remove` was applied alone, pruned the song, and the card stayed on "Nothing
	// on" until a reload.
	const worker = await startFakeWorker(world);
	const maya = await world.openPhone('Maya');
	try {
		await readySong(world, maya, 'long');
	} finally {
		await worker.stop();
	}
	await world.openTv();
	const ana = await world.openPhone('Ana');
	await ana.goto('/now');
	await expect(ana.locator('[data-now-card="nothing"]')).toBeVisible();
	await queueReady(maya, 'long');
	await expect(ana.locator('[data-now-card="playing"]')).toContainText(/long/i, { timeout: 10_000 });
});
