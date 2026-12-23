// #6072: T-03's You're up splash shows no room notice, and it holds the ones that are up or arrive while it shows. Once
// T-04 is up, its header shows each held notice for its whole time (TVS-17's 5 s), counted from the splash's end.
// The fixture's notice is up from the T-03 load; T-04 is loaded once the server has dropped it, so only the hold can
// show it there.
import { test, expect } from '../../world/fixtures';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const NOTICE = '[data-tv-header] .notice';
const SAYS = 'Alex locked everything';

test('#6072: a notice up during the You`re up splash shows in T-04`s header for its full 5 s after it', async ({
	world,
	browser
}) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-02' });
	try {
		await tv.load('theo', 'T-03/notice');
		await expect(tv.page.locator('main.scene')).toHaveAttribute('data-screen', 'T-03');
		await expect(tv.page.locator('[data-tv-splash]')).toBeVisible();
		await expect(tv.page.locator('main.scene'), 'the splash shows the notice').not.toContainText(SAYS);
		// Past the notice's 5 s on the server: the T-04 snapshot carries no notice.
		await tv.page.waitForTimeout(6_000);
		await tv.load('theo', 'T-04');
		await expect(tv.page.locator('main.scene')).toHaveAttribute('data-screen', 'T-04');
		await expect(tv.page.locator(NOTICE), 'the held notice never showed on T-04').toContainText(SAYS);
		const from = Date.now();
		// Its whole time from the splash's end, not what was left of it.
		await tv.page.waitForTimeout(3_500);
		await expect(tv.page.locator(NOTICE), 'the held notice left before its 5 s').toContainText(SAYS);
		await expect(tv.page.locator(NOTICE)).toHaveCount(0, { timeout: 4_000 });
		expect(Date.now() - from, 'the held notice stayed past its 5 s').toBeLessThan(7_500);
	} finally {
		await tv.close();
	}
});
