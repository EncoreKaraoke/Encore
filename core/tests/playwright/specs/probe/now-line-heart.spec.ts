// The now-line heart, hidden until switch (ENC-API-040, DL-BLD-53): D-08 deleted saves, so the old strip keeps the
// heart's slot, hidden and inert, on everyone's song, until the G-12..G-17 switch PRs save to playlists.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { DEMO_LIBRARY } from '../../world/seed';
import type { Page } from '@playwright/test';

// Ana's song has to stay on stage while Theo's phone loads: the 8 s fixture is too short.
test.use({ demoLibrary: [[...DEMO_LIBRARY, { file: 'long.wav', seconds: 40, hz: [220] }], { scope: 'test' }] });

const heartOf = (page: Page) => page.locator(`${SEL.npStrip} .heart`);

test("the heart keeps its slot, hidden and inert, on someone else's song as on your own", async ({ world }) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world);
	try {
		await world.openTv();
		const ana = await world.openPhone('Ana');
		const title = await readySong(world, ana, 'long');
		await ana.goto('/');
		await queueReady(ana, 'long');
		// The old strip is on /queue alone since the switch (#2007), and Ana's own song takes her phone to /turn.
		await ana.goto('/queue');
		await expect(ana.locator(SEL.npStripTitle)).toHaveText(title, { timeout: 30_000 });
		const theo = await world.openPhone('Theo');
		await theo.goto('/queue');
		await expect(theo.locator(SEL.npStripTitle)).toHaveText(title);
		for (const phone of [ana, theo]) {
			await expect(heartOf(phone)).toBeHidden();
			await expect(heartOf(phone)).toHaveAttribute('inert', '');
		}
	} finally {
		await worker.stop();
	}
});
