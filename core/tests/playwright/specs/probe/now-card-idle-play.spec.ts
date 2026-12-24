// #2980, #5378: a reboot whose saved room names a playing entry that is gone heals it (state/store.ts `hydrate`), and
// boot then starts the ready turn itself, so the drawer's card (C1c NowCard) shows that song, not "Nothing on".
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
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
