// THE LOBBY FITS AND HOLDS STILL (#1647, #1468), at 1280x720 and 1920x1080. The roster strip holds two rows' height
// from the first guest, so the lobby does not move up as guests join; under a stuck turn's two-line headline it does
// not, so at 720p nothing in the column is pushed off the screen or under the roster.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';

const SIZES = [
	{ width: 1280, height: 720 },
	{ width: 1920, height: 1080 }
];
const COLUMN = ['.lobby h1', '.lobby .hero', '.lobby .url', '.lobby .code'];

/** Each column part's box, and the strip's top, at the current size. */
const boxes = (tv: Page) =>
	tv.evaluate((sels) => {
		const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
		return { parts: sels.map((s) => ({ s, top: r(s).top, bottom: r(s).bottom })), strip: r('.lobby .strip').top };
	}, COLUMN);

test('a stuck two-line headline and one row of guests: the whole column is on screen, above the roster', async ({
	world
}) => {
	test.setTimeout(90_000);
	const tv = await world.openTv();
	await world.openPhone('Maya');
	// No worker ever connects, so once the boot grace runs out the lobby says so in its longest headline.
	await expect(tv.locator('.lobby h1')).toHaveText("Can't make new karaoke right now", { timeout: 30_000 });
	for (const size of SIZES) {
		await tv.setViewportSize(size);
		await expect
			.poll(
				async () => {
					const { parts, strip } = await boxes(tv);
					return parts.filter((p) => p.top < 0 || p.bottom > strip + 1).map((p) => p.s);
				},
				{ message: `clipped at ${size.width}x${size.height}` }
			)
			.toEqual([]);
	}
});

test('the lobby holds still as the roster wraps from one row to two', async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const tv = await world.openTv();
		// The longest name a join takes (16 UTF-16 units, D-33).
		await world.openPhone('Bartholomew Feat');
		await expect(tv.locator('.lobby h1')).toHaveText('Pick a song');
		const tops = async () => {
			const out: number[] = [];
			for (const size of SIZES) {
				await tv.setViewportSize(size);
				await tv.waitForTimeout(300);
				out.push(Math.round((await boxes(tv)).parts[0]!.top));
			}
			return out;
		};
		const one = await tops();
		for (const n of ['Maya', 'Sam', 'Priya', 'Jordan', 'Lee', 'Alex', 'Kim', 'Noor', 'Theo']) await world.openPhone(n);
		await expect(tv.locator('.lobby .person')).toHaveCount(10, { timeout: 15_000 });
		expect(await tops(), 'heading top at 1280 and 1920, one row then two').toEqual(one);
	} finally {
		await worker.stop();
	}
});
