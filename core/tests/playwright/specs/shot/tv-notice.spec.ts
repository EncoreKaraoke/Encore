// THE "WOULDN'T PLAY" NOTICE, pinned (#1430): Theo's file is dead on this TV, so when Maya skips to him the TV says so
// in Ana's band, the next turn, rather than in an alarm. A pixel baseline on the notice alone at 1920x1080 and
// 1280x720: fixed names, Ana on the ring's first stop, the fixture's song title, nothing else inside it.
// TV_NOTICE_OUT=<dir> also writes the whole stage.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, transportTap } from '../../world/actors';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

test.setTimeout(180_000);

// One run per size: the notice holds for SKIP_NOTICE_MS (4 s), too short to resize and re-shoot inside.
for (const [w, h] of [
	[1920, 1080],
	[1280, 720]
] as const) {
	test(`the notice is a turn change in the next singer's band, at ${w}`, async ({ world }, testInfo) => {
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
			await tv.setViewportSize({ width: w, height: h });
			await tv.route(`**/*${dead}*`, (r) => r.fulfill({ status: 404, body: '' }));

			await queueReady(maya, 'caroline');
			await expect(tv.locator(SEL.stateNext)).toBeVisible({ timeout: 30_000 });
			await queueReady(theo, 'believin');
			await queueReady(ana, 'prayer');
			await expect(tv.locator(SEL.stateNext)).toBeHidden({ timeout: 20_000 });

			await transportTap(maya, 'skip');
			const notice = tv.locator(SEL.stateError);
			await expect(notice.locator('.up-name')).toHaveText('Ana', { timeout: 12_000 });
			await expect(notice).toContainText("Theo's song wouldn't play - Up next");
			await expect(notice.locator('svg')).toHaveCount(0);
			await expect(notice).toHaveScreenshot(`tv-notice-${w}.png`, { animations: 'disabled' });
			await tv.screenshot({ path: join(out, `tv-notice-${w}.png`), animations: 'disabled', caret: 'hide' });
		} finally {
			await worker.stop();
		}
	});
}
