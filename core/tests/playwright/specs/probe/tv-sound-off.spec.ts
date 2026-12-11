// #4513: while the room's TV reports its sound blocked (T-07, `tv:audio`), the host's Now bar says TV sound is off and
// Press OK on the TV remote; a guest's bar is unchanged, and the row goes the moment the TV has sound again.
import { test, expect } from '../../world/fixtures';
import { openTvRoom } from '../../world/tv-room';
import { en } from '$lib/copy/en';

/** The page's AudioContext stays suspended, and its resume does nothing, while `window.__blocked` is true. */
function mockBlocked() {
	const w = window as unknown as { __blocked: boolean; AudioContext: typeof AudioContext };
	w.__blocked = true;
	const Real = w.AudioContext;
	w.AudioContext = class extends Real {
		get state(): AudioContextState {
			return w.__blocked ? 'suspended' : super.state;
		}
		resume(): Promise<void> {
			return w.__blocked ? Promise.resolve() : super.resume();
		}
	};
}

test('#4513: the host sees TV sound is off until the TV is pressed; a guest sees nothing', async ({
	world,
	browser
}) => {
	const ana = await world.openPhone('Ana');
	expect((await ana.request.post('/api/room/host')).status()).toBe(200);
	await ana.reload();
	const bo = await world.openPhone('Bo');
	const bar = (p: typeof ana) => p.locator('[data-region="nowbar"]');
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', init: mockBlocked });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-07', { timeout: 5_000 });
		await expect(bar(ana)).toContainText(en.nowbar.tvSoundOff, { timeout: 10_000 });
		await expect(bar(ana)).toContainText(en.nowbar.pressOk);
		await expect(bar(bo)).not.toContainText(en.nowbar.tvSoundOff);
		// A press on the TV is what unlocks it (T-07 §5).
		await tv.page.evaluate(() => ((window as unknown as { __blocked: boolean }).__blocked = false));
		await tv.page.mouse.click(40, 40);
		await expect(tv.root).not.toHaveAttribute('data-screen', 'T-07');
		await expect(bar(ana)).not.toContainText(en.nowbar.tvSoundOff, { timeout: 10_000 });
	} finally {
		await tv.close();
	}
});
