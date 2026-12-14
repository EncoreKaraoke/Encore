// ENC-ROOM-413 (C-13 Crate editor; D-09, D-42): /room/crates/[crateId] on a real build, previewed (DL-BLD-58), in a
// real room with three made songs in Alex's crate "Belters".
// shortcut: no fixtures run in this build, so AT-02's quality matrix, AT-04's parity and AT-12's `?state=save-fails`
// land with the fixture-backed probes; AT-05's keyboard drag and AT-06's swipe are C6's own (LineRow), probed on the
// line and G-13.
import type { Page } from '@playwright/test';
import { en } from '$lib/copy/en';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast, toastSaying } from '../../world/toast';

const PAGE = '[data-screen="C-13"]';
const k = en.room.crateEdit;
const SONGS = ['caroline', 'prayer', 'bohemian'];
const rows = (page: Page) => page.locator(`${PAGE} [data-region="crate-songs"] li[data-item]`);
const toggle = (page: Page, name: string) => page.locator(PAGE).getByRole('switch', { name: new RegExp(`^${name}`) });
/** The first row's ⋯ and its grip (C6 labels them "More for …" and "Move …"). */
const firstRow = (page: Page) => page.locator(`${PAGE} [data-region="crate-songs"] li[data-item]:first-child`);
const firstMore = (page: Page) => firstRow(page).getByRole('button', { name: /^More for / });
const firstGrip = (page: Page) => firstRow(page).getByRole('button', { name: /^Move / });
type Wire = { data: { name: string; hidden: boolean; items: { id: string }[] } };
const crateOf = async (page: Page, id: string) =>
	((await (await page.request.get(`/api/room/crates/${id}`)).json()) as Wire).data;

/** Alex makes "Belters" (with the three made songs unless `empty`) and opens its editor at 390. */
async function belters(world: World, { empty = false } = {}) {
	const alex = await world.openPhone('Alex');
	if (!empty) {
		await startFakeWorker(world);
		for (const q of SONGS) await readySong(world, alex, q);
	}
	const made = (await alex.request.post('/api/room/crates', { data: { name: 'Belters' } }).then((r) => r.json())) as {
		data: { id: string };
	};
	const id = made.data.id;
	if (!empty) {
		const songIds = await Promise.all(SONGS.map(async (q) => (await world.awaitDemoTrack(q)).id));
		const added = await alex.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } });
		expect(added.ok()).toBe(true);
	}
	await alex.setViewportSize({ width: 390, height: 844 });
	await alex.goto(`/room/crates/${id}`);
	await expect(alex.getByRole('heading', { level: 1, name: 'Belters' })).toBeVisible();
	if (!empty) await expect(rows(alex)).toHaveCount(3, { timeout: 15_000 });
	return { alex, id };
}
const shot = async (page: Page, name: string) => {
	const dir = process.env.CRATE_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

test.describe('previewed', () => {
	test('C-13-AT-15: an unknown crate is S-03 with a 404', async ({ world }) => {
		const page = await world.openPhone('Di');
		expect((await page.request.get('/room/crates/nope')).status()).toBe(404);
		await page.goto('/room/crates/nope');
		await expect(page.getByRole('heading', { name: "That doesn't exist" })).toBeVisible();
	});

	test('C-13-AT-08, AT-01: a new empty crate shows the few-ready plate, Feature it waits, Add songs is in view at 320 t130', async ({
		world
	}) => {
		const { alex } = await belters(world, { empty: true });
		await expect(alex.locator(`${PAGE} [data-plate="few"]`)).toHaveText(k.fewTitle + k.fewBody(0));
		await expect(alex.locator(PAGE)).toContainText(en.line.mineEmpty);
		const feature = toggle(alex, k.feature);
		await expect(feature).toBeDisabled();
		await expect(feature).toHaveAccessibleDescription(new RegExp(en.crate.feature.needs3));
		// Add songs opens C-14's sheet at its own URL (room-add-songs.spec.ts).
		await expect(alex.locator(PAGE).getByRole('button', { name: en.room.addSongs.add })).toBeEnabled();
		await alex.setViewportSize({ width: 320, height: 568 });
		await alex.evaluate(() => (document.documentElement.style.fontSize = '130%'));
		await expect(alex.locator(PAGE).getByRole('button', { name: en.room.addSongs.add })).toBeInViewport();
		await shot(alex, 'c13-empty-320-130');
	});

	test('C-13-AT-10: Rename to "Big ones" + Enter saves and retitles; clearing and blurring restores with no request', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		const name = alex.locator('#crname');
		const patch = alex.waitForRequest((r) => r.url().endsWith(`/api/room/crates/${id}`) && r.method() === 'PATCH');
		await name.fill('Big ones');
		await name.press('Enter');
		expect((await patch).postDataJSON()).toEqual({ name: 'Big ones' });
		await expect(alex.getByRole('heading', { level: 1, name: 'Big ones' })).toBeVisible();
		await expect(alex.locator(`${PAGE} [data-region="crate-name"]`).getByRole('status')).toHaveText(en.state.saved);
		expect((await crateOf(alex, id)).name).toBe('Big ones');
		const sent: string[] = [];
		alex.on('request', (r) => r.method() === 'PATCH' && sent.push(r.url()));
		await name.fill('');
		await name.blur();
		await expect(name).toHaveValue('Big ones');
		await alex.waitForTimeout(500);
		expect(sent).toEqual([]);
	});

	test('C-13 (the #2790 review): another phone’s edit while the name has focus leaves what’s typed alone', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world, { empty: true });
		const name = alex.locator('#crname');
		await name.fill('Big o');
		const refetched = alex.waitForResponse(
			// C-13 reads it with `?all=1` (#4979), so the path, not the whole URL.
			(r) => new URL(r.url()).pathname.endsWith(`/api/room/crates/${id}`) && r.request().method() === 'GET'
		);
		// Sam hides the crate: cratesRev moves, so Alex's page reads the crate again.
		const sam = await world.openPhone('Sam');
		expect((await sam.request.patch(`/api/room/crates/${id}`, { data: { hidden: true } })).ok()).toBe(true);
		await refetched;
		await expect(toggle(alex, k.hide)).toHaveAttribute('aria-checked', 'true');
		await expect(name).toHaveValue('Big o');
		await expect(name).toBeFocused();
	});

	test('C-13 §6: ⋯ › Remove from Belters shows at once with Undo, which brings it back; ⋯ › Move down moves it', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		const firstTitle = (await firstRow(alex).innerText()).split('\n').find((l) => l.trim() && !/^\d+$/.test(l.trim()))!;
		await firstMore(alex).click();
		await alex.getByRole('menuitem', { name: en.line.menuMoveDown }).click();
		await expect(rows(alex).nth(1)).toContainText(firstTitle);
		await expect(toastSaying(alex, k.moved(firstTitle))).toBeVisible();
		await firstMore(alex).click();
		await alex.getByRole('menuitem', { name: en.line.menuRemoveFromList('Belters') }).click();
		await expect(rows(alex)).toHaveCount(2);
		await expect.poll(async () => (await crateOf(alex, id)).items.length).toBe(2);
		await expect(toast(alex).getByText(/^Removed .* from Belters$/)).toBeVisible();
		// The newest toast's Undo (the Moved one may still be leaving).
		await alex.getByRole('button', { name: 'Undo' }).last().click();
		await expect(rows(alex)).toHaveCount(3);
		await expect.poll(async () => (await crateOf(alex, id)).items.length).toBe(3);
		await shot(alex, 'c13-default-390');
	});

	test('C-13-AT-07, AT-09: Feature it features Belters with Undo; Hide from guests then turns Feature it off', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		const put = alex.waitForRequest((r) => r.url().endsWith('/api/room/featured-crate') && r.method() === 'PUT');
		await toggle(alex, k.feature).click();
		expect((await put).postDataJSON()).toEqual({ crateId: id });
		await expect(toast(alex).getByText(en.toast.crateFeatured('Belters'), { exact: true })).toBeVisible();
		await expect(toggle(alex, k.feature)).toHaveAttribute('aria-checked', 'true');
		await toggle(alex, k.hide).click();
		await expect.poll(async () => (await crateOf(alex, id)).hidden).toBe(true);
		await expect(toggle(alex, k.hide)).toHaveAttribute('aria-checked', 'true');
		await expect(toggle(alex, k.feature)).toHaveAttribute('aria-checked', 'false');
		await expect(toggle(alex, k.feature)).toHaveAccessibleDescription(new RegExp(en.room.crateEdit.fewTitle));
	});

	test('C-13-AT-03: Delete crate confirms, deletes, and C-12 takes its place with "Deleted Belters" and Undo', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		await alex.getByRole('button', { name: en.confirm.delCrate.yes }).click();
		const dialog = alex.getByRole('alertdialog', { name: en.confirm.delCrate.titleGeneric });
		await expect(dialog).toBeVisible();
		await shot(alex, 'c13-delete-390');
		const del = alex.waitForRequest((r) => r.url().endsWith(`/api/room/crates/${id}`) && r.method() === 'DELETE');
		await dialog.getByRole('button', { name: en.confirm.delCrate.yes }).click();
		await del;
		await expect(alex).toHaveURL(/\/room\/crates$/);
		const crates = alex.locator('[data-screen="C-12"]');
		await expect(crates).toBeVisible();
		expect((await alex.request.get(`/api/room/crates/${id}`)).status()).toBe(404);
		await expect(toastSaying(alex, k.deleted('Belters'))).toBeVisible();
		// C-12's tile for it (its starter chip is named Belters too).
		const tile = crates.locator(`[data-region="crate-tiles"] [data-crate="${id}"]`);
		await expect(tile).toHaveCount(0);
		// Undo brings the crate back, on C-12 too.
		const restore = alex.waitForRequest((r) => r.url().endsWith(`/api/room/crates/${id}/restore`));
		await alex.getByRole('button', { name: 'Undo' }).click();
		await restore;
		await expect.poll(async () => (await alex.request.get(`/api/room/crates/${id}`)).status()).toBe(200);
		await expect(tile).toContainText('Belters', { timeout: 10_000 });
		// The editor's entry was replaced, so Back doesn't return to it.
		await alex.goBack();
		await expect(alex).not.toHaveURL(new RegExp(`/room/crates/${id}$`));
	});

	test('C-13-AT-11: locked, the plate shows and every control is off; offline the same', async ({ world }) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		const sam = await world.openPhone('Sam');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['crates'], all: false } })).ok()).toBe(
			true
		);
		await sam.goto(`/room/crates/${id}`);
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toBeVisible();
		await expect(rows(sam)).toHaveCount(3, { timeout: 15_000 });
		await expect(firstGrip(sam)).toHaveCount(0);
		await expect(toggle(sam, k.hide)).toBeDisabled();
		await expect(sam.getByRole('button', { name: en.confirm.delCrate.yes })).toBeDisabled();
		await expect(sam.locator('#crname')).toBeDisabled();
		await shot(sam, 'c13-locked-390');
		await alex.context().setOffline(true);
		await expect(toggle(alex, k.hide)).toBeDisabled({ timeout: 15_000 });
		await expect(firstGrip(alex)).toHaveCount(0);
		await alex.context().setOffline(false);
	});

	test('C-13 §3: at 1280 the area list sits beside the page with Crates current', async ({ world }) => {
		test.setTimeout(180_000);
		const { alex } = await belters(world);
		await alex.setViewportSize({ width: 1280, height: 800 });
		const areas = alex.locator(`${PAGE} [data-region="room-areas"]`);
		await expect(areas).toBeVisible();
		await expect(areas.locator('[aria-current="page"]')).toContainText('Crates');
		// The crate's grips stay shown with the mouse off the rows, as the prototype's handles (not C-ROW-05's hover).
		await alex.mouse.move(2, 2);
		expect(await firstGrip(alex).evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(1);
		await shot(alex, 'c13-split-1280');
	});

	test('C-13 (the #3496 review): at 1440 the songs go two-up and a right-column grip drags by where it is', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		await alex.setViewportSize({ width: 1440, height: 900 });
		const box = async (i: number) => (await rows(alex).nth(i).boundingBox())!;
		await expect.poll(async () => (await box(1)).x > (await box(0)).x + 100).toBe(true);
		const order = async () => (await crateOf(alex, id)).items.map((i) => i.id);
		const before = await order();
		const grip = async (i: number) => {
			const b = (await rows(alex)
				.nth(i)
				.getByRole('button', { name: /^Move / })
				.boundingBox())!;
			return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
		};
		// A press and release on the right column's grip, with no drag, leaves the crate as it was.
		const right = await grip(1);
		await alex.mouse.move(right.x, right.y);
		await alex.mouse.down();
		await alex.mouse.up();
		await alex.waitForTimeout(500);
		expect(await order()).toEqual(before);
		// Dragged across onto the left column's first row, it goes 1st.
		const left = await grip(0);
		await alex.mouse.move(right.x, right.y);
		await alex.mouse.down();
		await alex.mouse.move(left.x, left.y, { steps: 8 });
		await alex.mouse.up();
		await expect.poll(order).toEqual([before[1], before[0], before[2]]);
		await expect(rows(alex).nth(0)).toHaveAttribute('data-item', before[1]!);
	});
});
