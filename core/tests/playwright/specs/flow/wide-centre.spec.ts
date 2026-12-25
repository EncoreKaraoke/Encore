// ENC-NGW-002, part 2 (wide.md §2 Centre page, §4): a pushed phone page opens in the centre column with its own Back
// and title, the top band giving way and the Line and the band staying (AT-W-04); an Add's toast reads "Added · round
// N · See", and See opens your songs (AT-W-06).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';

const WIDE = { width: 1180, height: 820 };
const CENTRE = '.enc-shell-page';
const topBand = (page: Page) => page.locator('[data-region="top-band"]');
/** "Added · round N": the toast draws its " · " as a dot, so the text runs the two parts together. */
const ADDED = (n: number | string) => new RegExp(`\\bAdded\\W*round ${n}\\b`);

/** On a centre page: no top band, the page's Back and its one title lead, and the Line and the band stay. */
async function centrePage(page: Page, path: string): Promise<void> {
	await expect(page).toHaveURL(new RegExp(`${path}$`));
	await expect(page.locator('[data-centre-page]')).toBeVisible();
	await expect(topBand(page)).toHaveCount(0);
	await expect(page.locator(CENTRE).getByRole('button', { name: en.nav.back }).first()).toBeVisible();
	await expect(page.locator(CENTRE).locator('h1')).toHaveCount(1);
	await expect(page.locator('[data-region="line-pane"]')).toBeVisible();
	await expect(page.locator('[data-region="nowbar"]')).toBeVisible();
}

test('AT-W-04: a phone link to a pushed page opens it in the centre column, with Back to its parent', async ({
	world
}) => {
	test.setTimeout(120_000);
	const page = await world.openPhone('Sam');
	await page.setViewportSize(WIDE);
	// ENC-NGSET-011: Help and about is Profile's door; Profile is a centre page itself.
	for (const [from, name, path] of [
		['/you', en.you.name.title, '/you/name'],
		['/you', en.you.account.title, '/you/account'],
		['/you', en.you.nights.title, '/you/nights'],
		['/profile', en.you.help.title, '/you/help']
	] as const)
		await test.step(`${from} → ${name}`, async () => {
			const you = page.locator(`[data-screen="${from === '/you' ? 'G-29' : 'profile'}"]`);
			await page.goto(from);
			await expect(you).toBeVisible({ timeout: 15_000 });
			if (from === '/you') await expect(topBand(page)).toBeVisible();
			await you.getByRole('link', { name: new RegExp(`^${name}`) }).click();
			await centrePage(page, path);
			await page.locator(CENTRE).getByRole('button', { name: en.nav.back }).first().click();
			await expect(page).toHaveURL(new RegExp(`${from}$`));
			await expect(from === '/you' ? topBand(page) : you).toBeVisible();
		});
	await test.step('Room settings → Turns', async () => {
		await page.goto('/room');
		await expect(topBand(page)).toBeVisible({ timeout: 15_000 });
		await page
			.locator('[data-region="room-group"]')
			.getByRole('link', { name: new RegExp(`^${en.room.turns.title}`) })
			.filter({ visible: true })
			.first()
			.click();
		// NG-072's two panes (ENC-NGSET-014): Turns opens on the right of Room settings' list, whose Back and title
		// are the centre page's; the browser's Back closes it again.
		await centrePage(page, '/room/turns');
		await expect(
			page.locator('[data-region="settings-split"]').getByRole('region', { name: en.room.turns.title })
		).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL(/\/room$/);
		await expect(page.locator('[data-region="settings-split"] .sdet.empty')).toBeAttached();
	});
});

test('AT-W-06: an Add says "Added · round N · See" above the band, and See opens your songs in the Line', async ({
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	const titles: string[] = [];
	for (const q of ['caroline', 'prayer', 'bohemian']) titles.push(await readySong(world, sam, q));
	// Zed sings first, so Sam's Add waits in the line in round 1.
	await queueReady(await world.openPhone('Zed'), 'caroline');
	await sam.setViewportSize(WIDE);
	await sam.goto('/');
	const card = sam.locator('[data-shelf="ready-tonight"] [data-song-card="tile"]', { hasText: titles[1]! });
	await card.getByRole('button', { name: /^Add / }).click();
	const shown = toast(sam).locator('[data-region="toast"]', { hasText: ADDED(1) });
	await expect(shown).toBeVisible({ timeout: 10_000 });
	await toast(sam).getByRole('button', { name: en.wide.see, exact: true }).click();
	const view = sam.locator('[data-region="line-pane"] [role="group"]');
	// The wide Line's switch reads "Mine 1" (ENC-NGW-005), not the phone's "Mine (1)".
	await expect(view.getByRole('button', { name: `${en.wide.mine} 1` })).toHaveAttribute('aria-pressed', 'true');
	await worker.stop();
});

// The PR's frames: WIDE_CENTRE_SHOTS=<dir> writes them at wide.md's two shot sizes; any other run skips this.
test('frames: a centre page and the Added toast at 1180 × 820 and 820 × 1180', async ({ world }) => {
	const dir = process.env.WIDE_CENTRE_SHOTS;
	test.skip(!dir, 'WIDE_CENTRE_SHOTS not set');
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	// One song per size, so each Add is a new one.
	const titles = [await readySong(world, sam, 'prayer'), await readySong(world, sam, 'bohemian')];
	await queueReady(await world.openPhone('Zed'), 'caroline');
	for (const [w, h, title] of [
		[1180, 820, titles[0]!],
		[820, 1180, titles[1]!]
	] as const) {
		await sam.setViewportSize({ width: w, height: h });
		await sam.goto('/you/name');
		await expect(sam.locator('[data-centre-page]')).toBeVisible({ timeout: 15_000 });
		await sam.screenshot({ path: `${dir}/name-${w}.png`, animations: 'disabled' });
		await sam.goto('/');
		const card = sam.locator('[data-shelf="ready-tonight"] [data-song-card="tile"]', { hasText: title });
		await card.getByRole('button', { name: /^Add / }).click();
		const shown = toast(sam).locator('[data-region="toast"]', { hasText: ADDED('\\d') });
		await expect(shown).toBeVisible({ timeout: 10_000 });
		await sam.screenshot({ path: `${dir}/added-${w}.png`, animations: 'disabled' });
	}
	await worker.stop();
});
