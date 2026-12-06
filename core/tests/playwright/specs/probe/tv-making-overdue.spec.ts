// T-05 AGREES WITH THE PHONE ONCE A SONG IS OVERDUE (#2154's TV switch): three songs are made first so the room has
// history, then Maya's hangs on its stems step. T-05 opens on the history's "Usually about a minute."; once her phone
// says "Taking longer than usual", T-05 says the same and drops the estimate (tv-lobby-wait's recipe, on the new TV).
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, openQueue } from '../../world/actors';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

/** Three songs made end to end, quickly: the fewest T-05's "Usually about…" is worked out from (SPEED_MIN_SONGS). */
async function makeHistory(world: World): Promise<void> {
	const quick = await startFakeWorker(world, { workerId: 'box', slowMs: 150, ranAsAsked: true });
	const theo = await world.openPhone('Theo');
	for (const q of ['believin', 'prayer', 'bohemian']) {
		const song = await world.awaitDemoTrack(q);
		expect((await theo.request.post('/api/process', { data: { mediaId: song.id } })).ok()).toBe(true);
		await expect
			.poll(
				async () => {
					const body = (await theo.request.get('/api/library').then((r) => r.json())) as {
						library: { id: string; lyricsRef?: string | null; instrumentalRef?: string | null }[];
					};
					return body.library.some((m) => m.id === song.id && !!m.instrumentalRef && !!m.lyricsRef);
				},
				{ timeout: 60_000, message: `the history song ${q} never finished` }
			)
			.toBe(true);
	}
	await quick.stop();
	expect((await theo.request.post('/api/room/leave')).ok()).toBe(true);
	await theo.close();
}

test("T-05 drops the history's estimate for the phone's overdue line", async ({ world }, testInfo) => {
	// The history makes a separation take well under a second, so "overdue" is that plus the minute's grace.
	test.setTimeout(240_000);
	await makeHistory(world);
	const slow = await startFakeWorker(world, { workerId: 'box', hang: 'stems', keepaliveMs: 2_000, ranAsAsked: true });
	try {
		const maya = await world.openPhone('Maya');
		const tv = await world.openTv();
		await world.awaitDemoTrack('caroline');
		await openBrowseFromHome(maya);
		await maya.locator(SEL.search).fill('caroline');
		await maya
			.locator(SEL.songRow)
			.filter({ hasText: /caroline/i })
			.locator(SEL.singAction)
			.first()
			.click();
		await openQueue(maya);

		const foot = tv.locator('main.scene[data-screen="T-05"] .foot');
		await expect(foot).toHaveText('Usually about a minute.', { timeout: 30_000 });
		await tv.screenshot({ path: testInfo.outputPath('t05-usually.png') });
		await expect(maya.locator(SEL.processing).first()).toContainText('Taking longer than usual', { timeout: 120_000 });
		await expect(foot).toHaveText('Taking longer than usual.', { timeout: 15_000 });
		await tv.screenshot({ path: testInfo.outputPath('t05-overdue.png') });
		await maya.screenshot({ path: testInfo.outputPath('phone-overdue.png') });
	} finally {
		await slow.stop();
	}
});
