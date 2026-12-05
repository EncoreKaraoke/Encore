// #2980: an idle room with a ready song can be started from the new phone. The server starts the next song itself on
// any queue change, so the probe reaches that room the way a real one does: a reboot whose saved room names a
// playing entry that is gone, which boot heals to idle with a ready queue (state/store.ts `hydrate`). The drawer's
// card (C1c NowCard) then reads "Nothing on" and "Up next", with the old dock's one Play beside them.
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { serverPlayback } from './audio-probe-support';
import { en } from '$lib/copy/en';

// A file-backed DB, so the queue survives the reboot; a 40 s song for Theo, so it is still on when the card is read.
test.use({
	coreEnv: { ENCORE_EPHEMERAL: '0' },
	demoLibrary: [[...DEMO_LIBRARY, { file: 'long.wav', seconds: 40, hz: [220] }], { scope: 'test' }]
});

test('idle with a ready song: the drawer card offers Play, and Play starts it', async ({ world }, testInfo) => {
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
	expect((await serverPlayback(world.baseURL)).state.currentEntryId).toBeNull();

	// The room's TV, to play it; another guest's phone, on the drawer's card.
	await world.openTv();
	const ana = await world.openPhone('Ana');
	await ana.goto('/now');
	const card = ana.locator('[data-now-card="nothing"]');
	await expect(card).toContainText(en.drawer.nothingOn, { timeout: 20_000 });
	await expect(card).toContainText(en.drawer.upNext('Theo', false));
	// One control, and it is Play.
	await expect(card.getByRole('button')).toHaveCount(1);
	const play = card.getByRole('button', { name: en.room.playback.play, exact: true });
	await expect(play).toBeVisible();
	for (const width of [390, 320]) {
		await ana.setViewportSize({ width, height: 844 });
		await ana.waitForTimeout(300);
		await ana.screenshot({ path: testInfo.outputPath(`now-card-idle-play-${width}.png`) });
	}

	await play.click();
	await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).not.toBeNull();
	// The same card follows it, with no reload: the turn leaving the line and the stage naming it are one frame.
	await expect(ana.locator('[data-now-card="playing"]')).toContainText(/long/i, { timeout: 10_000 });
	await expect(ana.locator('[data-now-card="nothing"]')).toHaveCount(0);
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
