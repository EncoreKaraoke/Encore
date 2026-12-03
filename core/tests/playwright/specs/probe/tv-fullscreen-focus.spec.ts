// A remote user who moves focus to the full-screen button and waits past the controls' idle fade must still be able
// to press OK (#1784): the faded button keeps its focus, so Enter toggles full screen.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';

const focused = (tv: import('@playwright/test').Page) =>
	tv.evaluate((q) => document.activeElement?.matches(q) ?? false, SEL.fsBtn);

test('the full-screen button keeps focus through the idle fade, and Enter toggles full screen', async ({ world }) => {
	const tv = await world.openTv();
	await tv.locator(SEL.tvConnected).waitFor({ state: 'attached', timeout: 15_000 });
	// Tab, as a remote's D-pad moves focus: a real keypress, which also wakes the controls.
	for (let i = 0; i < 12 && !(await focused(tv)); i++) await tv.keyboard.press('Tab');
	expect(await focused(tv), 'Tab reaches the full-screen button').toBe(true);

	// Past the 4 s idle fade: the button has faded out, and focus must not have dropped to <body>.
	await expect(tv.locator(SEL.fsBtn)).not.toHaveClass(/\bshown\b/, { timeout: 8_000 });
	await tv.waitForTimeout(1_000);
	expect(await focused(tv), 'the faded button still has focus').toBe(true);

	await tv.keyboard.press('Enter');
	await expect.poll(() => tv.evaluate(() => document.fullscreenElement !== null)).toBe(true);
});
