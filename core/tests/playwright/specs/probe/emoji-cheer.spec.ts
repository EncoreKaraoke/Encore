/*
 * NEW-01 (#5933) on the new TV: an emoji cheer takes the icon's place in the header slot (TvReacts). The icon's box is
 * fixed (1.5rem) and the glyph takes the line's font size, so a wide one (a ZWJ family, a flag) could spill out of it.
 * Each glyph's painted text box is measured against its box, and the box against a built-in's; a frame of each is
 * attached (1920x1080), lit and settled.
 */
import { test, expect } from '../../world/fixtures';
import { rawReact, stage } from '../../world/reactions';
import type { Locator, Page, TestInfo } from '@playwright/test';

const GLYPHS = [
	{ name: 'party', emoji: '\u{1F389}' },
	{ name: 'zwj-family', emoji: '\u{1F469}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}' },
	{ name: 'flag', emoji: '\u{1F1EF}\u{1F1F5}' }
];
/** The text box measured is the glyph's line box, a little taller than its ink, so a pixel of it may overhang. */
const SPILL = 1;
const SLOT = 'main.scene [data-tv-header] [data-slot="cheers"]';

/** The box, and the glyph's painted text box inside it, rounded to 0.1 px. */
const fit = (box: Locator) =>
	box.evaluate((el) => {
		const r = el.getBoundingClientRect();
		const range = document.createRange();
		range.selectNodeContents(el);
		const g = range.getBoundingClientRect();
		const n = (v: number) => Math.round(v * 10) / 10;
		return {
			box: [n(r.width), n(r.height)],
			spill: n(Math.max(r.left - g.left, g.right - r.right, r.top - g.top, g.bottom - r.bottom, 0))
		};
	});

async function shoot(target: Locator, info: TestInfo, name: string): Promise<void> {
	const path = info.outputPath(`${name}.png`);
	await target.screenshot({ path, animations: 'disabled' });
	await info.attach(`${name}.png`, { path, contentType: 'image/png' });
}

async function cheer(fan: Page, emoji?: string): Promise<void> {
	await (emoji ? rawReact(fan, 'emoji', emoji) : rawReact(fan, 'clap'));
}

test('an emoji cheer fits the icon box in the header slot', async ({ world }, info) => {
	test.setTimeout(240_000);
	const { worker, fans, tv } = await stage(world, 2);
	try {
		await tv.setViewportSize({ width: 1920, height: 1080 });
		// The built-in first, for scale: its icon box is the one every glyph must keep.
		await cheer(fans[0]!);
		const clap = tv.locator(`${SLOT} .cheer[data-lit] .i.k-clap`);
		await expect(clap).toBeVisible({ timeout: 10_000 });
		const builtin = await fit(clap);
		await shoot(tv.locator(SLOT), info, 'slot-clap-lit');

		for (const [i, g] of GLYPHS.entries()) {
			await cheer(fans[(i + 1) % fans.length]!, g.emoji);
			const glyph = tv.locator(`${SLOT} .cheer .i.emoji`).filter({ hasText: g.emoji });
			await expect(glyph, `${g.name} in the header slot`).toBeVisible({ timeout: 10_000 });
			await expect(tv.locator(`${SLOT} .cheer[data-lit]`)).toBeVisible();
			const lit = await fit(glyph);
			await shoot(tv.locator(SLOT), info, `slot-${g.name}-lit`);
			expect.soft(lit.box, `${g.name}: the slot's box is the built-in's`).toEqual(builtin.box);
			expect.soft(lit.spill, `${g.name}: the glyph stays inside the slot's box`).toBeLessThanOrEqual(SPILL);

			// Settled: the slot drops its lit look after its 2 s hold and keeps the glyph.
			await expect(tv.locator(`${SLOT} .cheer[data-lit]`)).toHaveCount(0, { timeout: 5_000 });
			await expect(glyph).toBeVisible();
			await shoot(tv.locator(SLOT), info, `slot-${g.name}-settled`);
		}
	} finally {
		await worker.stop();
	}
});
