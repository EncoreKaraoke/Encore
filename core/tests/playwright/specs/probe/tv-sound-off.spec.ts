// #4513: while the room's TV reports its sound blocked (T-07, `tv:audio`), the host's Now bar says TV sound is off and
// Press OK on the TV remote; a guest's bar is unchanged, and the row goes the moment the TV has sound again.
import { test, expect } from '../../world/fixtures';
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
	world
}, testInfo) => {
	const ana = await world.openPhone('Ana');
	expect((await ana.request.post('/api/room/host')).status()).toBe(200);
	await ana.reload();
	const bo = await world.openPhone('Bo');
	const bar = (p: typeof ana) => p.locator('[data-region="nowbar"]');
	// The room's own TV, not a fixture room: its `tv:audio` is what the phones hear.
	const tv = await world.openTv({ sound: 'as-is', init: mockBlocked });
	const root = tv.locator('main.scene');
	try {
		await expect(root).toHaveAttribute('data-screen', 'T-07', { timeout: 10_000 });
		await expect(bar(ana)).toContainText(en.nowbar.tvSoundOff, { timeout: 10_000 });
		await expect(bar(ana)).toContainText(en.nowbar.pressOk);
		await expect(bar(bo)).not.toContainText(en.nowbar.tvSoundOff);
		// The PR's own frames, at 390 and 320 px.
		for (const width of [390, 320]) {
			await ana.setViewportSize({ width, height: 844 });
			await ana.screenshot({ path: testInfo.outputPath(`sound-off-${width}.png`) });
		}
		// A press on the TV is what unlocks it (T-07 §5).
		await tv.evaluate(() => ((window as unknown as { __blocked: boolean }).__blocked = false));
		await tv.mouse.click(40, 40);
		await expect(root).not.toHaveAttribute('data-screen', 'T-07');
		await expect(bar(ana)).not.toContainText(en.nowbar.tvSoundOff, { timeout: 10_000 });
	} finally {
		await tv.context().close();
	}
});
