// HONEST PROGRESS, driven for real: one song is made first so the room has history, then Maya sings a second one
// whose separation hangs, and the new TV's T-05 shows it being made, then says it is taking longer than usual. Frames go to HONEST_PROGRESS_OUT (or the test's output dir): the TV at 1920x1080, while
// processing and overdue. (The old Queue tab's making card, with its bar and percentage, went with `/queue`; no phone
// screen draws a making figure now, and the room's figures never running back is probe/p23-progress-never-backwards.)
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// The new TV (`/tv?ui=next`) is behind the preview.
test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

/** One song made end to end, quickly, so the next one has a history to be timed against. */
async function makeHistory(world: World): Promise<void> {
	const quick = await startFakeWorker(world, { workerId: 'box', slowMs: 150, ranAsAsked: true });
	const theo = await world.openPhone('Theo');
	const first = await world.awaitDemoTrack('believin');
	expect((await theo.request.post('/api/process', { data: { mediaId: first.id } })).ok()).toBe(true);
	await expect
		.poll(
			async () => {
				const body = (await theo.request.get('/api/library').then((r) => r.json())) as {
					library: { id: string; lyricsRef?: string | null; instrumentalRef?: string | null }[];
				};
				return body.library.some((m) => m.id === first.id && !!m.instrumentalRef && !!m.lyricsRef);
			},
			{ timeout: 60_000, message: 'the history song never finished' }
		)
		.toBe(true);
	await quick.stop();
}

async function sing(maya: Page, world: World, query: string): Promise<void> {
	await world.awaitDemoTrack(query);
	await openBrowseFromHome(maya);
	await maya.locator(SEL.search).fill(query);
	const row = maya.locator(SEL.songRow).filter({ hasText: new RegExp(query, 'i') });
	await row.locator(SEL.singAction).first().click();
	// Leaving before the Add has taken would drop it. Wait as `queueReady` does.
	await expect(row.locator(SEL.added).first()).toBeVisible({ timeout: 15_000 });
}

const outDir = (fallback: string): string => {
	const out = process.env.HONEST_PROGRESS_OUT ?? fallback;
	mkdirSync(out, { recursive: true });
	return out;
};

test('a song well past its time says so on the TV, instead of "under a minute" for as long as it runs', async ({
	world
}, testInfo) => {
	// The history makes a separation take well under a second, so "overdue" is that plus the minute's grace.
	test.setTimeout(240_000);
	const out = outDir(testInfo.outputDir);
	await makeHistory(world);

	const slow = await startFakeWorker(world, { workerId: 'box', hang: 'stems', keepaliveMs: 2_000, ranAsAsked: true });
	try {
		const maya = await world.openPhone('Maya');
		const tv = await world.openTv();
		await sing(maya, world, 'caroline');
		// Nothing is on stage and Maya's is the first turn, so the TV shows it being made (T-05).
		const making = tv.locator('[data-screen="T-05"] .making[data-state="ready"]');
		await expect(making).toBeVisible({ timeout: 30_000 });
		await tv.screenshot({ path: join(out, 'tv-while-processing.png') });
		await expect(making.locator('.foot')).toHaveText('Taking longer than usual.', { timeout: 135_000 });
		await tv.screenshot({ path: join(out, 'tv-overdue.png') });
	} finally {
		await slow.stop();
	}
});
