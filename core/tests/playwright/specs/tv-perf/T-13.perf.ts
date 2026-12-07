// T-13 §11 (TVS-38): the board over 20 s mid-song with a line change every 3 s, at both CPU rates: 0 long tasks, 0
// frames over 50 ms, median 60 fps, p5 55 fps, no layout in rAF. The change is G-28's invite turn (Priya's, 4th)
// going in and out, so the rows under it move while the progress fill runs.
// shortcut: TVS-41's JSON.parse and update-rate counts and TVS-42's three-song heap hold wait for the heap harness (ENC-TVP).
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const BOARD = { role: 'board' };
const SECONDS = 20;
const EVERY_MS = 3_000;

for (const rate of TV_RATES)
	test(`T-13 board over ${SECONDS} s with a line change every 3 s at ${rate}× CPU`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', overrides: BOARD, motion: 'no-preference' });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
			let changes = 0;
			const reorder = async () => {
				for (let t = EVERY_MS; t < SECONDS * 1000; t += EVERY_MS) {
					await tv.page.waitForTimeout(EVERY_MS);
					await tv.load('theo', changes % 2 ? undefined : 'invite', BOARD);
					changes++;
				}
			};
			const [failures] = await Promise.all([
				tvPerf(tv.page, { seconds: SECONDS, rate, state: 'T-13-reorder', testInfo }),
				reorder()
			]);
			expect(changes).toBeGreaterThanOrEqual(6);
			expect(failures).toEqual([]);
		} finally {
			await tv.close();
		}
	});
