// THE "COULDN'T PLAY" NOTICE, pinned (#1430), on the new TV (T-06): Theo's file is dead on this TV, so when Maya skips
// to him the TV says so in the notice band across the top, not in an alarm. A pixel baseline on the band alone at
// 1920x1080 and 1280x720: fixed names and nothing else inside it. TV_NOTICE_OUT=<dir> also writes the whole stage.
// Dropped from the old TV's version: the notice no longer sits in the next singer's (Ana's) band as "Up next", and it
// carries T-06's Alert icon, so "no svg" is gone too.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, transportTap } from '../../world/actors';
import { blockingFaces } from '../../../component/faces';
import { t } from '$lib/copy/en-tv';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

test.setTimeout(180_000);

// One run per size: the band holds only a few seconds, too short to resize and re-shoot inside.
for (const [w, h] of [
	[1920, 1080],
	[1280, 720]
] as const) {
	test(`the notice is a band across the top of the stage, at ${w}`, async ({ world }, testInfo) => {
		const out = process.env.TV_NOTICE_OUT ?? testInfo.outputDir;
		mkdirSync(out, { recursive: true });
		const worker = await startFakeWorker(world, { seconds: 60 });
		try {
			const maya = await world.openPhone('Maya');
			const theo = await world.openPhone('Theo');
			const ana = await world.openPhone('Ana', { stop: 'Home' });
			for (const q of ['caroline', 'believin', 'prayer']) await readySong(world, maya, q);
			const dead = (await world.awaitDemoTrack('believin')).id;
			const tv = await world.openTv();
			// #5631: the route below turns the cache off, so the band's face would come too late for `optional`.
			await blockingFaces(tv);
			await tv.reload();
			await tv.setViewportSize({ width: w, height: h });
			await tv.route(`**/*${dead}*`, (r) => r.fulfill({ status: 404, body: '' }));
			const root = tv.locator('main.scene');
			await expect(root).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });

			await queueReady(maya, 'caroline');
			await expect(root).toHaveAttribute('data-screen', 'T-04', { timeout: 30_000 });
			await queueReady(theo, 'believin');
			await queueReady(ana, 'prayer');

			await transportTap(maya, 'skip');
			const notice = tv.locator('[data-region="band"][data-band="failed"]');
			await expect(notice).toHaveText(t.tv.band.failed('Theo'), { timeout: 20_000 });
			await expect(root).toHaveAttribute('data-screen', 'T-04');
			await expect(notice).toHaveScreenshot(`tv-notice-${w}.png`, { animations: 'disabled' });
			await tv.screenshot({ path: join(out, `tv-notice-${w}.png`), animations: 'disabled', caret: 'hide' });
		} finally {
			await worker.stop();
		}
	});
}
