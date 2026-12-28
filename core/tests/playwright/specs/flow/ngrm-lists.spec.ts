// ENC-NGRM-002, ENC-NGSET-012 on a real build: a shelf's cog pushes its options (AT-SET-28), See all and a crate are
// the list-shelf and list-crate pages with flat rows and ⋯ (AT-RM-04), each with a drift baseline at 390 and 360.
// The probes (shelf-options, browse-see-all, crate) keep the controls' other paths.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';

const READY = '[data-shelf="ready-tonight"]';

/** Sam joined, three songs made and in Sam's crate "Belters", then the Room tab at 390. */
async function room(world: World): Promise<{ worker: FakeWorker; sam: Page; crate: string }> {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	const lib = (await sam.request.get('/api/library').then((r) => r.json())) as {
		library: { id: string; title: string }[];
	};
	// The library's order isn't fixed between runs; the crate's rows follow the order they were added in.
	lib.library.sort((a, b) => a.title.localeCompare(b.title));
	const made = await sam.request.post('/api/room/crates', { data: { name: 'Belters' } });
	const crate = ((await made.json()) as { data: { id: string } }).data.id;
	const add = { op: 'add-many', songIds: lib.library.map((x) => x.id) };
	expect((await sam.request.put(`/api/room/crates/${crate}/items`, { data: add })).ok()).toBe(true);
	await sam.setViewportSize({ width: 390, height: 844 });
	await sam.goto('/');
	await expectScreen(sam, 'G-05');
	await expect(sam.locator(READY)).toBeVisible({ timeout: 15_000 });
	return { worker, sam, crate };
}

test('AT-SET-28, AT-RM-04: a shelf’s cog opens its options; its See all lists flat rows, each with ⋯', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam } = await room(world);
	const title = en.shelf['ready-tonight'].title;
	const cog = sam.locator(READY).getByRole('link', { name: en.discover.shelfOptions(title) });
	await cog.click();
	await expect(sam.getByRole('heading', { level: 1, name: title })).toBeVisible();
	await expect(sam.getByRole('switch', { name: en.wide.shelves.show })).toBeChecked();
	await sam.goBack();
	await sam.locator(READY).getByRole('link', { name: en.discover.seeAll }).click();
	await expect(sam).toHaveURL(/\/browse\/ready$/);
	const rows = sam.locator('[data-region="browse-list"] [data-song-row]');
	await expect(rows).toHaveCount(3, { timeout: 15_000 });
	const more = rows.first().getByRole('button', { name: /^More for / });
	await more.click();
	await expect(sam.getByRole('menuitem', { name: en.turn.yours.save })).toBeVisible();
	await sam.keyboard.press('Escape');
	await worker.stop();
});

for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`ENC-NGRM-002: the shelf options, See all and crate at ${w} px match their baselines, nothing past the screen`, async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, crate } = await room(world);
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await sam.setViewportSize({ width: w, height: h });
		const shoot = async (name: string) => {
			const fits = await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
			expect(fits, `${name}: nothing runs past the screen`).toBe(true);
			// The sign face loads on first use; the frame waits for it rather than catching its fallback.
			await sam.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
			await expect(sam).toHaveScreenshot(`${name}-${w}.png`, {
				animations: 'disabled',
				// The art's colour comes from the song's id, new each run.
				mask: [sam.locator('[data-region="nowbar"]'), sam.locator('[data-song-row] .art')]
			});
		};
		await sam.goto('/profile/shelves/ready-tonight');
		await expect(sam.getByRole('switch', { name: en.wide.shelves.show })).toBeVisible({ timeout: 15_000 });
		await shoot('shelf-options');
		await sam.goto('/browse/ready');
		await expect(sam.locator('[data-song-row]')).toHaveCount(3, { timeout: 15_000 });
		await shoot('list-shelf');
		await sam.goto(`/crates/${crate}`);
		await expect(sam.locator('[data-song-row]')).toHaveCount(3, { timeout: 15_000 });
		await shoot('list-crate');
		await worker.stop();
	});
