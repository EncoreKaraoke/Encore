// ENC-ROOM-310 (H-10 §3 (a); D-09, AR-22): Discover's crate ⋯ on a real build, previewed (DL-BLD-58), in a room where
// Sam made Belters and Duets (three ready songs each). Nothing is featured and no crate is a phase's, so Discover has
// no lead crate shelf until one is featured; both crates show in More crates. #2782: an item that can't be picked says
// why.
// shortcut: no fixtures run in this build, so the locked (AT-08) and `?state=` parity (AT-04) cases land with the
// fixture-backed probes. The sheet over /room went in ENC-NGSET-003.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';

const m = en.crate.menu;
const LEAD = '[data-shelf="featured-crate"]';
const MORE = '[data-region="crate-tiles"]';

async function room(world: World) {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	const lib = (await sam.request.get('/api/library').then((r) => r.json())) as { library: { id: string }[] };
	const songIds = lib.library.map((x) => x.id);
	const ids: Record<string, string> = {};
	for (const name of ['Belters', 'Duets']) {
		const made = await sam.request.post('/api/room/crates', { data: { name } });
		expect(made.ok(), name).toBe(true);
		const id = ((await made.json()) as { data: { id: string } }).data.id;
		const add = { op: 'add-many', songIds };
		expect((await sam.request.put(`/api/room/crates/${id}/items`, { data: add })).ok(), name).toBe(true);
		ids[name] = id;
	}
	await sam.setViewportSize({ width: 390, height: 844 });
	return { worker, sam, ids };
}

async function discover(page: Page) {
	await page.goto('/');
	await expect(page.locator(MORE)).toBeVisible({ timeout: 15_000 });
}
const moreButton = (page: Page, scope: string) => page.locator(`${scope} button[aria-haspopup="menu"]`);
const menu = (page: Page) => page.locator('[data-region="shelf-menu"] [role="menu"]');

test.describe('previewed', () => {
	test('H-10-AT-05, AT-03: More crates ⋯ → Feature Duets: it leads every phone’s Discover; Undo puts it back', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		const bo = await world.openPhone('Bo');
		await discover(sam);
		await discover(bo);
		await expect(sam.locator(LEAD)).toHaveCount(0);
		const depth = await sam.evaluate(() => history.length);
		await moreButton(sam, MORE).click();
		await expect(menu(sam).getByRole('menuitem')).toHaveText([m.feature('Belters'), m.feature('Duets')]);
		const puts: unknown[] = [];
		sam.on(
			'request',
			(r) => r.method() === 'PUT' && r.url().endsWith('/featured-crate') && puts.push(r.postDataJSON())
		);
		await menu(sam)
			.getByRole('menuitem', { name: m.feature('Duets') })
			.click();
		await expect(toast(sam).getByText(en.toast.crateFeatured('Duets'), { exact: true })).toBeVisible({
			timeout: 10_000
		});
		expect(puts).toEqual([{ crateId: ids.Duets }]);
		await expect(menu(sam)).toHaveCount(0);
		await expect(sam.locator(LEAD)).toBeVisible({ timeout: 10_000 });
		await expect(bo.locator(LEAD)).toBeVisible({ timeout: 10_000 });
		expect(await sam.evaluate(() => history.length), 'featuring adds no entry').toBe(depth);
		await sam.getByRole('button', { name: 'Undo' }).click();
		// Undo is a restore (#5020): the server skips its 3-ready check for the room's last one off.
		await expect.poll(() => puts.at(-1)).toEqual({ crateId: null, restore: true });
		await expect(sam.locator(LEAD)).toHaveCount(0, { timeout: 10_000 });
		await worker.stop();
	});

	test('H-10-AT-06, AT-10: the lead shelf’s ⋯ says Stop featuring Belters; keys open it, Esc gives focus back', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.Belters } })).ok()).toBe(true);
		await discover(sam);
		const more = moreButton(sam, LEAD);
		await more.focus();
		await sam.keyboard.press('Enter');
		await expect(menu(sam).getByRole('menuitem')).toHaveText([m.stop('Belters')]);
		await expect(menu(sam).getByRole('menuitem').first()).toBeFocused();
		await sam.keyboard.press('Escape');
		await expect(menu(sam)).toHaveCount(0);
		await expect(more).toBeFocused();
		await more.click();
		await menu(sam)
			.getByRole('menuitem', { name: m.stop('Belters') })
			.click();
		await expect(toast(sam).getByText(en.toast.crateStopped)).toBeVisible({ timeout: 10_000 });
		await expect(sam.locator(LEAD)).toHaveCount(0, { timeout: 10_000 });
		await worker.stop();
	});

	test('H-10-AT-08, AT-SET-23: with Crates locked by Alex, Stop featuring shows the lock and toasts, and nothing changes', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.Belters } })).ok()).toBe(true);
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		const locks = await alex.request.put('/api/room/host/locks', { data: { locks: ['crates'], all: false } });
		expect(locks.ok()).toBe(true);
		await discover(sam);
		const puts: string[] = [];
		sam.on('request', (r) => r.method() === 'PUT' && r.url().endsWith('/featured-crate') && puts.push(r.url()));
		await moreButton(sam, LEAD).click();
		await menu(sam)
			.getByRole('menuitem', { name: m.stop('Belters') })
			.click();
		const said = sam.locator('[data-sonner-toast]').filter({ hasText: en.host.locked.toast('Alex') });
		await expect(said).toBeVisible({ timeout: 10_000 });
		await expect(sam.getByRole('dialog', { name: en.host.locked.title(en.host.control.crates.label) })).toHaveCount(0);
		expect(puts).toEqual([]);
		await expect(sam.locator(LEAD)).toBeVisible();
		await worker.stop();
	});

	// Discover lists only crates with 3 ready songs (D-09), so the "Needs 3 ready songs" reason is for a crate that
	// drops under 3 while shown (shelf-menu.test.ts); offline is the reason a phone meets, said once at the foot.
	test('#2782: offline, every item is greyed and the menu says why once, at its foot; online again it is not', async ({
		world
	}, testInfo) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await discover(sam);
		await moreButton(sam, MORE).click();
		const belters = () => menu(sam).getByRole('menuitem', { name: m.feature('Belters'), exact: true });
		const foot = () => menu(sam).locator('.foot');
		await expect(belters()).toBeEnabled();
		await expect(foot()).toHaveCount(0);
		await sam.context().setOffline(true);
		try {
			await expect(belters()).toBeDisabled({ timeout: 10_000 });
			await expect(menu(sam).getByRole('menuitem', { name: m.feature('Duets'), exact: true })).toBeDisabled();
			await expect(foot()).toHaveText(en.state.conn.wait);
			await expect(menu(sam).getByText(en.state.conn.wait)).toHaveCount(1);
			await menu(sam).scrollIntoViewIfNeeded();
			await sam.screenshot({ path: testInfo.outputPath('shelf-menu-offline-390.png') });
			if (process.env.H10_SHOTS) await sam.screenshot({ path: `${process.env.H10_SHOTS}/offline-390.png` });
		} finally {
			await sam.context().setOffline(false);
		}
		await expect(belters()).toBeEnabled({ timeout: 15_000 });
		await expect(foot()).toHaveCount(0);
		await worker.stop();
	});

	// The PR's frames: H10_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the More crates menu at 390 and 320, and the lead shelf’s', async ({ world }) => {
		const dir = process.env.H10_SHOTS;
		test.skip(!dir, 'H10_SHOTS not set');
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await discover(sam);
			await moreButton(sam, MORE).click();
			await menu(sam).scrollIntoViewIfNeeded();
			await sam.waitForTimeout(400);
			await sam.screenshot({ path: `${dir}/more-${width}.png` });
		}
		expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.Belters } })).ok()).toBe(true);
		await sam.setViewportSize({ width: 390, height: 844 });
		await discover(sam);
		await moreButton(sam, LEAD).click();
		await sam.waitForTimeout(400);
		await sam.screenshot({ path: `${dir}/lead-390.png` });
		await worker.stop();
	});
});
