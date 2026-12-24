/*
 * NEW-01 (#5933) on the new TV: an emoji cheer takes the icon's place in the header slot (TvReacts) and in the cheer
 * lane's chip (CheerChip), and in the dense-cheers fountain. The icon's box is fixed (1.5rem in the slot, the icon size
 * in a chip) and the glyph takes the line's font size, so a wide one (a ZWJ family, a flag) could spill out of it.
 * Each glyph's painted text box is measured against its box, and the box against a built-in's; a frame of each is
 * attached (1920x1080), lit and settled.
 */
import { test, expect } from '../../world/fixtures';
import { rawReact, stage } from '../../world/reactions';
import { TEST_HOST_KEY } from '../../world/core';
import type { Locator, Page, TestInfo } from '@playwright/test';

const GLYPHS = [
	{ name: 'party', emoji: '\u{1F389}' },
	{ name: 'zwj-family', emoji: '\u{1F469}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}' },
	{ name: 'flag', emoji: '\u{1F1EF}\u{1F1F5}' }
];
/** The text box measured is the glyph's line box, a little taller than its ink, so a pixel of it may overhang. Before
 *  the glyph was sized from its box, a chip's spilled 26 px into the name. */
const SPILL = 1;
const SLOT = 'main.scene [data-tv-header] [data-slot="cheers"]';
const LANE = 'main.scene .lane';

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

interface ChipRead {
	text: string;
	box: number[];
	spill: number;
}

/** Every lane chip icon as it mounts (a chip flies for about 1.4 s, so it is read on arrival): its glyph text (empty
 *  for a built-in's svg), its box and how far the glyph spills out of it. */
async function watchLane(tv: Page): Promise<void> {
	await tv.evaluate((lane) => {
		const w = window as unknown as { __icons: ChipRead[] };
		w.__icons = [];
		const read = (el: Element) => {
			const r = el.getBoundingClientRect();
			const range = document.createRange();
			range.selectNodeContents(el);
			const g = range.getBoundingClientRect();
			const n = (v: number) => Math.round(v * 10) / 10;
			const spill = Math.max(r.left - g.left, g.right - r.right, r.top - g.top, g.bottom - r.bottom, 0);
			w.__icons.push({ text: el.textContent ?? '', box: [n(r.width), n(r.height)], spill: n(spill) });
		};
		new MutationObserver(() => {
			for (const el of document.querySelectorAll(`${lane} .icon:not([data-read])`)) {
				el.setAttribute('data-read', '');
				requestAnimationFrame(() => read(el));
			}
		}).observe(document.body, { childList: true, subtree: true });
	}, LANE);
}
const laneReads = (tv: Page) => tv.evaluate(() => (window as unknown as { __icons: ChipRead[] }).__icons);

/** The lane as it is now, without waiting for the flight to settle. */
async function shootLane(tv: Page, info: TestInfo, name: string): Promise<void> {
	const clip = await tv.locator(LANE).boundingBox();
	if (!clip) return;
	const path = info.outputPath(`${name}.png`);
	await tv.screenshot({ path, clip });
	await info.attach(`${name}.png`, { path, contentType: 'image/png' });
}

async function shoot(target: Locator, info: TestInfo, name: string): Promise<void> {
	const path = info.outputPath(`${name}.png`);
	await target.screenshot({ path, animations: 'disabled' });
	await info.attach(`${name}.png`, { path, contentType: 'image/png' });
}

async function cheer(fan: Page, emoji?: string): Promise<void> {
	await (emoji ? rawReact(fan, 'emoji', emoji) : rawReact(fan, 'clap'));
}

test('an emoji cheer fits the icon box in the header slot and the lane chip', async ({ world }, info) => {
	test.setTimeout(240_000);
	const { worker, fans, tv } = await stage(world, 2);
	try {
		await tv.setViewportSize({ width: 1920, height: 1080 });
		await watchLane(tv);
		const chipOf = async (text: string) => {
			await expect.poll(async () => (await laneReads(tv)).some((r) => r.text === text), { timeout: 10_000 }).toBe(true);
			return (await laneReads(tv)).find((r) => r.text === text)!;
		};
		// The built-in first, for scale: its icon box is the one every glyph must keep.
		await cheer(fans[0]!);
		await expect(tv.locator(`${LANE} [data-cheer="clap"]`).first()).toBeVisible({ timeout: 10_000 });
		await shootLane(tv, info, 'chip-clap');
		const clap = tv.locator(`${SLOT} .cheer[data-lit] .i.k-clap`);
		await expect(clap).toBeVisible({ timeout: 10_000 });
		const builtin = await fit(clap);
		await shoot(tv.locator(SLOT), info, 'slot-clap-lit');
		const chipBox = (await chipOf('')).box;

		for (const [i, g] of GLYPHS.entries()) {
			// The lane flies one chip at a time: wait out the one before.
			await expect(tv.locator(`${LANE} .icon`)).toHaveCount(0, { timeout: 10_000 });
			await cheer(fans[(i + 1) % fans.length]!, g.emoji);
			await expect(tv.locator(`${LANE} .glyph`).first(), `${g.name} on a lane chip`).toBeVisible({ timeout: 10_000 });
			await shootLane(tv, info, `chip-${g.name}`);
			const glyph = tv.locator(`${SLOT} .cheer .i.emoji`).filter({ hasText: g.emoji });
			await expect(glyph, `${g.name} in the header slot`).toBeVisible({ timeout: 10_000 });
			await expect(tv.locator(`${SLOT} .cheer[data-lit]`)).toBeVisible();
			const lit = await fit(glyph);
			await shoot(tv.locator(SLOT), info, `slot-${g.name}-lit`);
			expect.soft(lit.box, `${g.name}: the slot's box is the built-in's`).toEqual(builtin.box);
			expect.soft(lit.spill, `${g.name}: the glyph stays inside the slot's box`).toBeLessThanOrEqual(SPILL);

			const inChip = await chipOf(g.emoji);
			expect.soft(inChip.box, `${g.name}: the chip's glyph box is the icon's`).toEqual(chipBox);
			expect.soft(inChip.spill, `${g.name}: the glyph stays inside the chip's box`).toBeLessThanOrEqual(SPILL);

			// Settled: the slot drops its lit look after its 2 s hold and keeps the glyph.
			await expect(tv.locator(`${SLOT} .cheer[data-lit]`)).toHaveCount(0, { timeout: 5_000 });
			await expect(glyph).toBeVisible();
			await shoot(tv.locator(SLOT), info, `slot-${g.name}-settled`);
		}
	} finally {
		await worker.stop();
	}
});

test('the dense-cheers fountain draws an emoji in its chip box', async ({ world }, info) => {
	test.setTimeout(240_000);
	const { worker, fans, tv } = await stage(world, 3);
	try {
		const admin = fans[0]!;
		expect((await admin.request.post('/api/admin/session', { data: { key: TEST_HOST_KEY } })).ok()).toBe(true);
		const res = await admin.request.put('/api/admin/tv-extras/dense-cheers', { data: { enabled: true } });
		expect(res.status(), 'turn dense-cheers on').toBe(200);
		await tv.setViewportSize({ width: 1920, height: 1080 });
		await watchLane(tv);
		const zwj = GLYPHS[1]!.emoji;
		// Enough at once that the lane fountains them, a ZWJ family among them.
		await Promise.all([cheer(fans[0]!), cheer(fans[1]!, zwj), cheer(fans[2]!, GLYPHS[2]!.emoji)]);
		await Promise.all([cheer(fans[0]!, GLYPHS[0]!.emoji), cheer(fans[1]!), cheer(fans[2]!, zwj)]);
		const group = tv.locator(`${LANE} [data-fountain="group"]`).first();
		await expect(group, 'a fountain group').toBeVisible({ timeout: 10_000 });
		await shootLane(tv, info, 'fountain');
		await expect.poll(async () => (await laneReads(tv)).some((r) => r.text === zwj), { timeout: 10_000 }).toBe(true);
		const m = (await laneReads(tv)).find((r) => r.text === zwj)!;
		expect.soft(m.spill, 'the ZWJ family stays inside the fountain chip box').toBeLessThanOrEqual(SPILL);
	} finally {
		await worker.stop();
	}
});
