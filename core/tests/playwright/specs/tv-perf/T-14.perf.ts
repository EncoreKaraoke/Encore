// T-14 §11 (TVS-38): the words copy over 30 s mid-song at `theo`, at both CPU rates: 0 long tasks, 0 frames over 50 ms,
// median 60 fps, p5 55 fps, no layout in rAF while the lit row wipes.
// shortcut: TVS-41's drift-check and measureText counts and TVS-42's three-song heap hold wait for the heap harness (ENC-TVP).
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`T-14 words only over 30 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: { role: 'words' },
			motion: 'no-preference'
		});
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-14');
			await tv.page.evaluate(() => document.fonts.ready);
			expect(await tvPerf(tv.page, { seconds: 30, rate, state: 'T-14', testInfo })).toEqual([]);
		} finally {
			await tv.close();
		}
	});
