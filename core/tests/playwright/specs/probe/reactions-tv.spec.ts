/*
 * ROOM REACTIONS, end to end on the real core: what the server sends to whom, and that the new TV draws it.
 *
 * WIRING (server.ts itself, not a copy): the TV's WebSocket frames are recorded, read as the new TV reads them: the
 * bursts in its `cheers`. A fan's `react` cmd (D-06) must reach the TV (the positive control that makes the rest
 * mean something), and the TV must show it in the header's cheers column (TvReacts, #6055); the singer's own cmd,
 * and a fan's after the room switched reactions off, must reach nobody. (Phones hear the same `cheers` delta.)
 *
 * The column's own rise, hold, settle and combo are tv-reacts-header.spec's (AT-TV-13, AT-TV-14).
 */
import { test, expect } from '../../world/fixtures';
import { putRoom, rawReact, stage } from '../../world/reactions';
import { TAP } from '../gate/measured-design-register';

/** Long enough for any frame the server sends to have arrived. */
const SETTLE_MS = 1_500;
const CHEER = '[data-tv-header] [data-slot="cheers"] .cheer';

test('the server sends a reaction to the TV only, and refuses the singer and a room that turned them off', async ({
	world
}) => {
	const { worker, star, fans, tv, told } = await stage(world, 1);
	try {
		// Positive control: a fan's REAL tap on the drawer card's Clap (G-27) sends exactly one `react`, and it reaches
		// the TV. A pointer click, so Playwright's actionability check refuses a button hit-testing cannot reach. The
		// card's own behaviour (one op per tap, More reactions, offline) is cheer.spec's G-27 tests.
		const fan = fans[0];
		await fan.locator('[data-region="nowbar"] .open').click();
		const rx = fan.locator('[data-region="reactions"]');
		const clap = rx.getByRole('button', { name: /^Clap for / });
		await expect(clap).toBeVisible({ timeout: 10_000 });
		// Every reaction key on the card clears the 44 px tap floor, at 320 too. measured-hit-extents sweeps an idle
		// room only. The layout box (offset*), not the rect, so a press-in scale cannot shrink it.
		for (const width of [390, 320]) {
			await fan.setViewportSize({ width, height: 844 });
			for (const key of await rx.getByRole('button').all()) {
				const side = await key.evaluate((e) =>
					Math.min((e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight)
				);
				expect(side, `${width}px: a reaction key under the tap floor`).toBeGreaterThanOrEqual(TAP);
			}
		}
		await clap.click({ timeout: 5_000 });
		await expect.poll(() => told.size, { message: 'a fan reaction never reached the TV' }).toBe(1);
		// …and the TV shows it in the header, named.
		await expect(tv.locator(CHEER), 'the TV never showed the cheer').toBeVisible({ timeout: 5_000 });

		// The singer cheering their own song: refused by the server, not just hidden on the phone. Singing, their
		// phone is on `/turn`, with no reaction keys at all (G-27-AT-05).
		await expect(star.locator('[data-region="turn"]')).toBeVisible();
		await expect(star.locator('[data-region="reactions"]')).toHaveCount(0);
		await rawReact(star, 'love');
		await tv.waitForTimeout(SETTLE_MS);
		expect(told.size, "the singer's own react reached the TV").toBe(1);

		// "Reactions on TV" off: the server drops a fan's frame, so the TV's socket hears nothing.
		await putRoom(star, { tvOnScreen: { cheers: false } });
		await tv.waitForTimeout(1_000); // past the last tick, so only the setting can keep it off the TV
		await rawReact(fans[0], 'clap');
		await tv.waitForTimeout(SETTLE_MS);
		expect(told.size, 'a reaction reached the TV with "Reactions on TV" off').toBe(1);
	} finally {
		await worker.stop();
	}
});
