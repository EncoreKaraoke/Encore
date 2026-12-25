// ENC-ROOM-413 (C-13 Crate; D-09, D-42), ENC-NGSET-006 (settings-crate, settings-crate-add): /room/crates/[crateId]
// and its pushed Add songs page on a real build, previewed (DL-BLD-58), in a real room with three made songs in
// Alex's crate "Belters". Name edits in its row, Featured is a switch (AT-SET-19), Delete confirms in its row, and
// Add songs is a page, never a sheet (NG-069).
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
const ADD = '[data-screen="C-14"]';
const k = en.room.crateEdit;
const a = en.room.addSongs;
const SONGS = ['caroline', 'prayer', 'bohemian'];
const rows = (page: Page) => page.locator(`${PAGE} [data-region="crate-songs"] li[data-item]`);
const toggle = (page: Page, name: string) => page.locator(PAGE).getByRole('switch', { name: new RegExp(`^${name}`) });
const featured = (page: Page) => toggle(page, en.room.crates.featured);
/** The Name row: its pill at rest, its field and Save while it edits. */
const nameRow = (page: Page) => page.locator(`${PAGE} [data-region="crate-name"]`);
const namePill = (page: Page) => nameRow(page).getByRole('button', { name: new RegExp(`^${en.playlist.name.label} `) });
const nameField = (page: Page) => nameRow(page).getByRole('textbox', { name: en.playlist.name.label });
const addSongs = (page: Page) => page.locator(PAGE).getByRole('link', { name: a.add });
const deleteRow = (page: Page) => page.locator(`${PAGE} [data-delete-crate]`);
/** The first row's ⋯ and its grip (C6 labels them "More for …" and "Move …"). */
const firstRow = (page: Page) => page.locator(`${PAGE} [data-region="crate-songs"] li[data-item]:first-child`);
const firstMore = (page: Page) => firstRow(page).getByRole('button', { name: /^More for / });
const firstGrip = (page: Page) => firstRow(page).getByRole('button', { name: /^Move / });
type Wire = { data: { name: string; hidden: boolean; items: { id: string; songId: string }[] } };
const crateOf = async (page: Page, id: string) =>
	((await (await page.request.get(`/api/room/crates/${id}`)).json()) as Wire).data;

/** Alex makes "Belters" (with the three made songs unless `empty`) and opens it at 390. */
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
	await expect(alex.getByRole('heading', { level: 1, name: k.title })).toBeVisible();
	await expect(namePill(alex)).toHaveText('Belters');
	if (!empty) await expect(rows(alex)).toHaveCount(3, { timeout: 15_000 });
	return { alex, id };
}
const shot = async (page: Page, name: string) => {
	const dir = process.env.CRATE_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

test.describe('previewed', () => {
	test('C-13-AT-15: an unknown crate is S-03 with a 404, and its Add songs page too', async ({ world }) => {
		const page = await world.openPhone('Di');
		expect((await page.request.get('/room/crates/nope')).status()).toBe(404);
		expect((await page.request.get('/room/crates/nope/add')).status()).toBe(404);
		await page.goto('/room/crates/nope');
		await expect(page.getByRole('heading', { name: 'Nothing here', exact: true })).toBeVisible();
	});

	test('C-13-AT-08, AT-01: a new empty crate shows the few-ready plate, Featured waits, Add songs is in view at 320', async ({
		world
	}) => {
		const { alex } = await belters(world, { empty: true });
		await expect(alex.locator(`${PAGE} [data-plate="few"]`)).toHaveText(k.fewTitle + k.fewBody(0));
		await expect(featured(alex)).toBeDisabled();
		await expect(featured(alex)).toHaveAccessibleDescription(new RegExp(en.crate.feature.needs3));
		await expect(addSongs(alex)).toBeVisible();
		await alex.setViewportSize({ width: 320, height: 568 });
		await expect(addSongs(alex)).toBeInViewport();
		// NG-069: nothing on the page is a dialog.
		await expect(alex.getByRole('dialog')).toHaveCount(0);
		await shot(alex, 'c13-empty-320');
	});

	test('C-13-AT-10: Name edits in its row: "Big ones" + Enter saves; cleared then Esc puts it back with no request', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		await namePill(alex).click();
		await expect(nameField(alex)).toBeFocused();
		const patch = alex.waitForRequest((r) => r.url().endsWith(`/api/room/crates/${id}`) && r.method() === 'PATCH');
		await nameField(alex).fill('Big ones');
		await nameField(alex).press('Enter');
		expect((await patch).postDataJSON()).toEqual({ name: 'Big ones' });
		await expect(namePill(alex)).toHaveText('Big ones');
		await expect(namePill(alex)).toBeFocused();
		expect((await crateOf(alex, id)).name).toBe('Big ones');
		const sent: string[] = [];
		alex.on('request', (r) => r.method() === 'PATCH' && sent.push(r.url()));
		await namePill(alex).click();
		await nameField(alex).fill('');
		await nameField(alex).press('Escape');
		await expect(namePill(alex)).toHaveText('Big ones');
		await alex.waitForTimeout(500);
		expect(sent).toEqual([]);
	});

	test('C-13 (the #6220 review): a refused rename keeps the row open with what was typed and says so in it', async ({
		world
	}) => {
		const { alex, id } = await belters(world, { empty: true });
		await alex.route(`**/api/room/crates/${id}`, (r) =>
			r.request().method() === 'PATCH'
				? r.fulfill({ status: 400, json: { ok: false, code: 'bad_request', retryable: false } })
				: r.continue()
		);
		await namePill(alex).click();
		await nameField(alex).fill('Big ones');
		await nameField(alex).press('Enter');
		await expect(nameRow(alex).getByRole('alert')).toHaveText(en.state.couldntSaveShort);
		await expect(nameField(alex)).toHaveValue('Big ones');
		expect((await crateOf(alex, id)).name).toBe('Belters');
		// Esc puts the row back on the saved name, and the line goes with it.
		await nameField(alex).press('Escape');
		await expect(namePill(alex)).toHaveText('Belters');
		await expect(nameRow(alex).getByRole('alert')).toHaveCount(0);
	});

	test('C-13 (the #2790 review): another phone’s edit while the name is open leaves what’s typed alone', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world, { empty: true });
		await namePill(alex).click();
		await nameField(alex).fill('Big o');
		const refetched = alex.waitForResponse(
			// C-13 reads it with `?all=1` (#4979), so the path, not the whole URL.
			(r) => new URL(r.url()).pathname.endsWith(`/api/room/crates/${id}`) && r.request().method() === 'GET'
		);
		// Sam hides the crate: cratesRev moves, so Alex's page reads the crate again.
		const sam = await world.openPhone('Sam');
		expect((await sam.request.patch(`/api/room/crates/${id}`, { data: { hidden: true } })).ok()).toBe(true);
		await refetched;
		await expect(toggle(alex, k.hide)).toHaveAttribute('aria-checked', 'true');
		await expect(nameField(alex)).toHaveValue('Big o');
		await expect(nameField(alex)).toBeFocused();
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

	test('AT-SET-19, C-13-AT-07, AT-09: Featured on puts its shelf on every phone’s Room tab; Hide from guests turns it off', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		const sam = await world.openPhone('Sam');
		const put = alex.waitForRequest((r) => r.url().endsWith('/api/room/featured-crate') && r.method() === 'PUT');
		await featured(alex).click();
		expect((await put).postDataJSON()).toEqual({ crateId: id });
		await expect(toast(alex).getByText(en.toast.crateFeatured('Belters'), { exact: true })).toBeVisible();
		await expect(featured(alex)).toHaveAttribute('aria-checked', 'true');
		// NG-069: the switch features it in place; no Feature a crate sheet.
		await expect(alex.getByRole('dialog')).toHaveCount(0);
		// Sam's Room tab leads with Belters' shelf.
		await sam.goto('/');
		const lead = sam.locator('[data-shelf="featured-crate"]');
		await expect(lead.getByRole('heading', { name: 'Belters' })).toBeVisible({ timeout: 10_000 });
		await toggle(alex, k.hide).click();
		await expect.poll(async () => (await crateOf(alex, id)).hidden).toBe(true);
		await expect(toggle(alex, k.hide)).toHaveAttribute('aria-checked', 'true');
		await expect(featured(alex)).toHaveAttribute('aria-checked', 'false');
		await expect(featured(alex)).toHaveAccessibleDescription(new RegExp(k.fewTitle));
	});

	test('AT-SET-19, C-14: Add songs pushes "Add songs to Belters"; a ＋ adds that song at once with Undo; Back shows it', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		await readySong(world, alex, 'believin');
		const extra = (await world.awaitDemoTrack('believin')).id;
		await addSongs(alex).click();
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}/add$`));
		await expect(alex.getByRole('heading', { level: 1, name: a.title('Belters') })).toBeVisible();
		await expect(alex.getByRole('dialog')).toHaveCount(0);
		const page = alex.locator(ADD);
		await page.getByRole('textbox', { name: a.searchLabel }).fill('believ');
		await expect(page.getByText(a.matches)).toBeVisible();
		const row = page.locator(`[data-song="${extra}"]`);
		await expect(row).toBeVisible({ timeout: 10_000 });
		await expect(row.locator('mark')).toHaveText(/believ/i);
		// A song already in the crate isn't offered.
		for (const q of SONGS)
			await expect(page.locator(`[data-song="${(await world.awaitDemoTrack(q)).id}"]`)).toHaveCount(0);
		const add = alex.waitForRequest((r) => r.url().endsWith(`/api/room/crates/${id}/items`) && r.method() === 'PUT');
		const plus = row.getByRole('button', { name: /^Add / });
		await plus.click();
		expect((await add).postDataJSON()).toEqual({ op: 'add-many', songIds: [extra] });
		await expect(toastSaying(alex, a.added(1, 'Belters'))).toBeVisible();
		await expect(row).toHaveAttribute('data-added', 'true');
		await expect(row.getByRole('button', { name: /is in$/ })).toBeVisible();
		await expect.poll(async () => (await crateOf(alex, id)).items.length).toBe(4);
		// Undo takes it out again, and the ＋ comes back.
		await alex.getByRole('button', { name: 'Undo' }).last().click();
		await expect.poll(async () => (await crateOf(alex, id)).items.length).toBe(3);
		await expect(row.getByRole('button', { name: /^Add / })).toBeVisible();
		await row.getByRole('button', { name: /^Add / }).click();
		await expect.poll(async () => (await crateOf(alex, id)).items.length).toBe(4);
		await shot(alex, 'c14-added-390');
		// Back is the crate, with the song in.
		await alex.goBack();
		await expect(alex).toHaveURL(new RegExp(`/room/crates/${id}$`));
		await expect(rows(alex)).toHaveCount(4, { timeout: 10_000 });
	});

	test('C-13-AT-03: Delete crate confirms in its row; Keep puts it back; Delete crate deletes, and C-12 takes its place with Undo', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { alex, id } = await belters(world);
		await deleteRow(alex).getByRole('button', { name: en.confirm.delCrate.yes }).click();
		const ask = deleteRow(alex).getByRole('group', { name: en.confirm.delCrate.titleGeneric });
		await expect(ask).toBeVisible();
		await expect(alex.getByRole('alertdialog')).toHaveCount(0);
		await expect(ask.getByRole('button', { name: en.room.screen.keep })).toBeFocused();
		await shot(alex, 'c13-delete-390');
		await ask.getByRole('button', { name: en.room.screen.keep }).click();
		await expect(ask).toHaveCount(0);
		await expect(deleteRow(alex).getByRole('button', { name: en.confirm.delCrate.yes })).toBeFocused();
		await deleteRow(alex).getByRole('button', { name: en.confirm.delCrate.yes }).click();
		const del = alex.waitForRequest((r) => r.url().endsWith(`/api/room/crates/${id}`) && r.method() === 'DELETE');
		await ask.getByRole('button', { name: en.confirm.delCrate.yes }).click();
		await del;
		await expect(alex).toHaveURL(/\/room\/crates$/);
		const crates = alex.locator('[data-screen="C-12"]');
		await expect(crates).toBeVisible();
		expect((await alex.request.get(`/api/room/crates/${id}`)).status()).toBe(404);
		await expect(toastSaying(alex, k.deleted('Belters'))).toBeVisible();
		// C-12's row for it (its starter chip is named Belters too).
		const row = crates.locator(`[data-region="crate-rows"] [data-crate="${id}"]`);
		await expect(row).toHaveCount(0);
		// Undo brings the crate back, on C-12 too.
		const restore = alex.waitForRequest((r) => r.url().endsWith(`/api/room/crates/${id}/restore`));
		await alex.getByRole('button', { name: 'Undo' }).click();
		await restore;
		await expect.poll(async () => (await alex.request.get(`/api/room/crates/${id}`)).status()).toBe(200);
		await expect(row).toContainText('Belters', { timeout: 10_000 });
		// The crate's entry was replaced, so Back doesn't return to it.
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
		await expect(deleteRow(sam).getByRole('button', { name: en.confirm.delCrate.yes })).toBeDisabled();
		await expect(namePill(sam)).toBeDisabled();
		await shot(sam, 'c13-locked-390');
		await alex.context().setOffline(true);
		await expect(toggle(alex, k.hide)).toBeDisabled({ timeout: 15_000 });
		await expect(firstGrip(alex)).toHaveCount(0);
		await alex.context().setOffline(false);
	});

	// AT-W-27 (ENC-NGW-001): the canvas opens the crate in its centre column, one page with Back; no split list.
	test('C-13 §3, AT-W-27: at 1280 the crate opens in the centre column, with no area list', async ({ world }) => {
		test.setTimeout(180_000);
		const { alex } = await belters(world);
		await alex.setViewportSize({ width: 1280, height: 800 });
		await expect(alex.locator(`.enc-canvas ${PAGE}`)).toBeVisible();
		await expect(alex.locator(`${PAGE} [data-region="room-areas"]`)).toBeHidden();
		// The crate's grips stay shown with the mouse off the rows, as the prototype's handles (not C-ROW-05's hover).
		await alex.mouse.move(2, 2);
		expect(await firstGrip(alex).evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(1);
		await shot(alex, 'c13-canvas-1280');
	});

	// Retired (ENC-NGW-001): the #3496 two-up grip drag at 1440. The canvas's centre column has no room for two-up
	// rows; ENC-NGW-009 redraws the crate editor (spot-crate-edit) and brings its own drag test.
});
