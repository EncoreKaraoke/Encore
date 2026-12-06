// THE LOBBY FITS AND HOLDS STILL (#1647, #1468), on the new TV's T-02, at 1280x720 and 1920x1080. With the maker's
// "can't make karaoke" line and a row of guests, both columns fit their row (the fit pass drops or folds, never cuts)
// and Who's here stays inside the scene; as Who's here goes from one chip to ten guests' bubbles, the columns do not move.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import type { World } from '../../world/fixtures';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const SIZES = [
	{ width: 1280, height: 720 },
	{ width: 1920, height: 1080 }
];
const LOBBY = '[data-screen="T-02"] [data-t02]';

/** The room's TV, its sound on (openTv(), world/sound-on.ts), so T-07 never stands in for the lobby. */
const openNewTv = async (world: { openTv(): Promise<Page> }) => {
	const tv = await world.openTv();
	await expect(tv.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	return tv;
};

/** The night's phase follows the wall clock in the phones' zone (realtime/phases.ts), so after midnight a join can
 *  tip the room to "late" and T-09 stands in for the lobby mid-measure. The host pins it to warm-up: the clock's
 *  minutes never reach 2878. */
async function holdWarmup(world: World, phone: Page) {
	await world.becomeHost(phone);
	const res = await phone.request.put('/api/room/settings', {
		data: { patch: { phasePeakAt: 2878, phaseLateAt: 2879 } }
	});
	expect(res.status(), 'pin the night to warm-up').toBe(200);
}

/** What does not fit: a column whose content runs past its box, or a part outside the scene. */
const clipped = (tv: Page) =>
	tv.evaluate((sel) => {
		const lobby = document.querySelector(sel)!;
		const scene = lobby.closest('.scene')!.getBoundingClientRect();
		const out: string[] = [];
		for (const col of lobby.querySelectorAll<HTMLElement>('[data-col]'))
			if (col.scrollHeight > col.clientHeight + 0.5) out.push(`column ${col.dataset.col} overflows`);
		const here = lobby.querySelector('[data-whos-here]')!.getBoundingClientRect();
		if (here.top < scene.top || here.bottom > scene.bottom + 1) out.push("Who's here is off the scene");
		return out;
	}, LOBBY);

/** The two columns' tops, rounded. */
const tops = (tv: Page) =>
	tv.evaluate(
		(sel) => [...document.querySelectorAll(`${sel} [data-col]`)].map((c) => Math.round(c.getBoundingClientRect().top)),
		LOBBY
	);

test("the maker's line and a row of guests: both columns fit and Who's here is on screen", async ({ world }) => {
	test.setTimeout(90_000);
	const tv = await openNewTv(world);
	await holdWarmup(world, await world.openPhone('Maya'));
	// No worker ever connects, so once the boot grace runs out the lobby says it can't make karaoke.
	await expect(tv.locator(`${LOBBY} [data-box-line="maker"]`)).toBeVisible({ timeout: 30_000 });
	for (const size of SIZES) {
		await tv.setViewportSize(size);
		await expect.poll(() => clipped(tv), { message: `clipped at ${size.width}x${size.height}` }).toEqual([]);
	}
});

test('the columns hold still as more guests join', async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const tv = await openNewTv(world);
		// The longest name a join takes (16 UTF-16 units, D-33).
		await holdWarmup(world, await world.openPhone('Bartholomew Feat'));
		await expect(tv.locator(LOBBY)).toBeVisible();
		const at = async () => {
			const out: number[][] = [];
			for (const size of SIZES) {
				await tv.setViewportSize(size);
				await tv.waitForTimeout(300);
				out.push(await tops(tv));
			}
			return out;
		};
		const one = await at();
		for (const n of ['Maya', 'Sam', 'Priya', 'Jordan', 'Lee', 'Alex', 'Kim', 'Noor', 'Theo']) await world.openPhone(n);
		// Past eight the label drops its count and the row turns to bubbles and "10 here".
		await expect(tv.locator(`${LOBBY} [data-whos-here]`)).toContainText('10 here', { timeout: 15_000 });
		expect(await at(), 'column tops at 1280 and 1920, one guest then ten').toEqual(one);
		expect(await clipped(tv)).toEqual([]);
	} finally {
		await worker.stop();
	}
});
