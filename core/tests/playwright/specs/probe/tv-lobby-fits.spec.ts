// BETWEEN HOLDS STILL (#1647, #1468), on the new TV's T-02, at 1280x720 and 1920x1080. Between has no roster (#6052):
// as the room goes from one guest to ten, only the header's "n here" changes; the stage's boxes do not move, and
// nothing runs off the scene.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import type { World } from '../../world/fixtures';

const SIZES = [
	{ width: 1280, height: 720 },
	{ width: 1920, height: 1080 }
];
const BETWEEN = '[data-screen="T-02"] [data-tv-between]';

/** The room's TV, its sound on (openTv(), world/sound-on.ts), so T-07 never stands in for Between. */
const openNewTv = async (world: { openTv(): Promise<Page> }) => {
	const tv = await world.openTv();
	await expect(tv.locator('main.scene')).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	return tv;
};

/** The night's phase follows the wall clock in the phones' zone (realtime/phases.ts), so after midnight a join can
 *  tip the room to "late" and T-09 stands in for Between mid-measure. The host pins it to warm-up: the clock's
 *  minutes never reach 2878. */
async function holdWarmup(world: World, phone: Page) {
	await world.becomeHost(phone);
	const res = await phone.request.put('/api/room/settings', {
		data: { patch: { phasePeakAt: 2878, phaseLateAt: 2879 } }
	});
	expect(res.status(), 'pin the night to warm-up').toBe(200);
}

/** The stage's boxes, rounded, and any part of the screen off the scene. */
const boxes = (tv: Page) =>
	tv.evaluate((sel) => {
		const stage = document.querySelector(sel)!;
		const scene = stage.closest('.scene')!.getBoundingClientRect();
		const off: string[] = [];
		for (const el of [stage, document.querySelector('[data-tv-header]')!]) {
			const r = el.getBoundingClientRect();
			if (r.top < scene.top - 0.5 || r.bottom > scene.bottom + 1 || r.right > scene.right + 1)
				off.push(`${el.tagName} off the scene`);
		}
		const rects = [...stage.querySelectorAll<HTMLElement>('[data-box]')].map((b) => {
			const r = b.getBoundingClientRect();
			return `${b.dataset.box} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
		});
		return { rects, off };
	}, BETWEEN);

test('the stage holds still as more guests join', async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const tv = await openNewTv(world);
		// The longest name a join takes (16 UTF-16 units, D-33).
		await holdWarmup(world, await world.openPhone('Bartholomew Feat'));
		await expect(tv.locator(BETWEEN)).toBeVisible({ timeout: 15_000 });
		const at = async () => {
			const out: Awaited<ReturnType<typeof boxes>>[] = [];
			for (const size of SIZES) {
				await tv.setViewportSize(size);
				await tv.waitForTimeout(300);
				out.push(await boxes(tv));
			}
			return out;
		};
		const one = await at();
		for (const b of one) expect(b.off, 'nothing off the scene, one guest').toEqual([]);
		for (const n of ['Maya', 'Sam', 'Priya', 'Jordan', 'Lee', 'Alex', 'Kim', 'Noor', 'Theo']) await world.openPhone(n);
		await expect(tv.locator('[data-tv-header] [data-slot="anchor"]')).toContainText('10 here', { timeout: 15_000 });
		expect(await at(), 'stage boxes at 1280 and 1920, one guest then ten').toEqual(one);
	} finally {
		await worker.stop();
	}
});
