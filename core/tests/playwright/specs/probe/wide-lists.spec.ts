// ENC-WIDE-004 (WIDE.md R2-11, decision 7): wider than a phone, song lists go two-up; on the canvas Discover's shelves
// are EncRail rows in the centre column (ENC-NGW-006). On a real build, previewed.
// The line's rows stay one column (the prototype has no two-up rule for them).
import type { Locator, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const READY = '[data-shelf="ready-tonight"]';

/** Sam with three made songs (the Ready tonight shelf); `crate` also files them in a crate of their own. */
async function room(world: World, crate = false) {
	const worker = await startFakeWorker(world);
	const page = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
	if (!crate) return { worker, page, crateId: '' };
	const songIds = await Promise.all(
		['caroline', 'prayer', 'bohemian'].map(async (q) => (await world.awaitDemoTrack(q)).id)
	);
	const made = await page.request.post('/api/room/crates', { data: { name: 'Bangers' } });
	const { id } = ((await made.json()) as { data: { id: string } }).data;
	await page.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } });
	return { worker, page, crateId: id };
}

/** The shown items' tops and lefts, rounded. */
const boxesOf = (list: Locator) =>
	list.evaluateAll((els) =>
		els
			.filter((el) => (el as HTMLElement).offsetParent !== null)
			.map((el) => {
				const r = el.getBoundingClientRect();
				return { top: Math.round(r.top), left: Math.round(r.left) };
			})
	);

const shot = async (page: Page, name: string) => {
	const dir = process.env.WIDE_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

test.describe('previewed', () => {
	// ENC-NGW-006 (AT-W-20) replaced R2-11's one-row grid on the canvas: a shelf there is EncRail, one row that scrolls
	// inside the centre column (its tile counts are discover-wide.spec.ts's).
	test('wide (1280): a Discover shelf is one rail row inside the centre column; a phone keeps the rail', async ({
		world
	}) => {
		const { worker, page } = await room(world);
		try {
			const list = page.locator(`${READY} ul`);
			await page.setViewportSize({ width: 390, height: 844 });
			await page.goto('/');
			await expect(page.locator(READY)).toBeVisible({ timeout: 15_000 });
			// The phone's shelf is EncRail too since ENC-NGRM-001.
			await expect(list).toHaveAttribute('data-rail', '');

			await page.setViewportSize({ width: 1280, height: 800 });
			await expect(list).toHaveAttribute('data-rail', '');
			const items = await boxesOf(list.locator('> li'));
			expect(items.length).toBeGreaterThan(0);
			expect(new Set(items.map((b) => b.top)).size, JSON.stringify(items)).toBe(1);
			const col = (await page.locator('[data-region="discover"] .bd').boundingBox())!;
			const rail = (await list.boundingBox())!;
			expect(rail.x + rail.width).toBeLessThanOrEqual(col.x + col.width);
			await shot(page, 'discover-1280x800');
		} finally {
			await worker.stop();
		}
	});

	// The wide canvas's centre column (ENC-NGW-001) is too narrow for two-up rows beside the Line pane; ENC-NGW-006
	// redraws its lists. Until then a list there fits its column, and a phone keeps one column.
	test('a song list fits the canvas centre column, and stays one column on a phone', async ({ world }) => {
		const { worker, page, crateId } = await room(world, true);
		try {
			const list = page.locator('[data-region="browse-list"]');
			const rows = list.locator('> li');
			await page.setViewportSize({ width: 768, height: 1024 });
			await page.goto(`/crates/${crateId}`);
			await expect(rows.first()).toBeVisible({ timeout: 15_000 });
			expect((await boxesOf(rows)).length).toBeGreaterThanOrEqual(2);
			expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
			await shot(page, 'crate-768x1024');

			await page.setViewportSize({ width: 390, height: 844 });
			const phone = await boxesOf(rows);
			expect(new Set(phone.map((b) => b.left)).size, JSON.stringify(phone)).toBe(1);
		} finally {
			await worker.stop();
		}
	});
});
