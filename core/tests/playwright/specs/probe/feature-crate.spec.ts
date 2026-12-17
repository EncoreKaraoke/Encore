// ENC-ROOM-310 (H-10 §3 (b); D-09, AR-22, AR-32): the Feature a crate sheet over /room on a real build, previewed
// (DL-BLD-58), in a room where Sam made Belters (three ready songs) and Few (one).
// shortcut: no fixtures run in this build, so the `?state=` cases (locked, AT-08; no crates, AT-09; the parity, AT-04)
// land with the fixture-backed probes. Discover's shelf ⋯ (§3 (a), AT-05, AT-06) is part 2.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast, toastSaying } from '../../world/toast';
import { en } from '$lib/copy/en';
import type { CrateSummary } from '$lib/contract/crates';

const f = en.crate.feature;

async function room(world: World) {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	const lib = (await sam.request.get('/api/library').then((r) => r.json())) as { library: { id: string }[] };
	const songIds = lib.library.map((m) => m.id);
	const ids: Record<string, string> = {};
	for (const [name, n] of [
		['Belters', 3],
		['Few', 1]
	] as const) {
		const made = await sam.request.post('/api/room/crates', { data: { name } });
		expect(made.ok(), name).toBe(true);
		const id = ((await made.json()) as { data: { id: string } }).data.id;
		const add = { op: 'add-many', songIds: songIds.slice(0, n) };
		expect((await sam.request.put(`/api/room/crates/${id}/items`, { data: add })).ok(), name).toBe(true);
		ids[name] = id;
	}
	await sam.setViewportSize({ width: 390, height: 844 });
	return { worker, sam, ids };
}

const sheet = (page: Page) => page.getByRole('dialog', { name: f.title });
const tile = (page: Page, name: string) => sheet(page).getByRole('button', { name: new RegExp(`^${name}`) });

async function openSheet(page: Page) {
	await page.goto('/room');
	await page.getByRole('link', { name: new RegExp(`^${en.crate.feature.title}`) }).click();
	await expect(sheet(page)).toBeVisible();
	await expect(tile(page, 'Belters')).toBeVisible({ timeout: 10_000 });
}

test.describe('previewed', () => {
	test('H-10-AT-03, AT-07, §6: the sheet on its own entry; Belters features it with Undo; Few needs 3; Back closes', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		await sam.goto('/room');
		const before = await sam.evaluate(() => history.length);
		await openSheet(sam);
		await expect(sam).toHaveURL(/\/room$/);
		expect(await sam.evaluate(() => history.length)).toBe(before + 1);
		await expect(sheet(sam)).toContainText(f.none);
		await expect(tile(sam, 'Belters')).toContainText(f.ready(3));
		await expect(tile(sam, 'Few')).toContainText(f.needs3);
		await expect(tile(sam, 'Few')).toBeDisabled();

		const puts: unknown[] = [];
		sam.on(
			'request',
			(r) => r.method() === 'PUT' && r.url().endsWith('/featured-crate') && puts.push(r.postDataJSON())
		);
		await tile(sam, 'Belters').click();
		await expect(toast(sam).getByText(en.toast.crateFeatured('Belters'), { exact: true })).toBeVisible({
			timeout: 10_000
		});
		const tv = en.notice.crate({ by: 'Sam', what: 'feature', name: 'Belters' });
		await expect(toast(sam).getByText(en.toast.onTv(tv))).toBeVisible();
		await expect(tile(sam, 'Belters')).toHaveAttribute('aria-pressed', 'true');
		await expect(sheet(sam)).toContainText(f.now('Belters'));
		expect(puts).toEqual([{ crateId: ids.Belters }]);
		expect(await sam.evaluate(() => history.length), 'featuring adds no entry').toBe(before + 1);

		// Undo puts back what was there: nothing.
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect(sheet(sam)).toContainText(f.none, { timeout: 10_000 });
		// The Undo is a restore, so the server skips its 3-ready check for the room's last one off (#5020).
		expect(puts.at(-1)).toEqual({ crateId: null, restore: true });

		await sam.goBack();
		await expect(sheet(sam)).toHaveCount(0);
		await expect(sam).toHaveURL(/\/room$/);
		await worker.stop();
	});

	test('#5806: a crate with a song still to make says its songs ready now, features, and stays enabled', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		// The three made songs, and one the box can still make, which the 3-song gate counts but isn't ready now.
		const lib = (await sam.request.get('/api/library').then((r) => r.json())) as { library: { id: string }[] };
		const toMake = await world.awaitDemoTrack('believin');
		const made = await sam.request.post('/api/room/crates', { data: { name: 'Most' } });
		const id = ((await made.json()) as { data: { id: string } }).data.id;
		const add = { op: 'add-many', songIds: [...lib.library.map((m) => m.id), toMake.id] };
		expect((await sam.request.put(`/api/room/crates/${id}/items`, { data: add })).ok()).toBe(true);
		const list = (await sam.request.get('/api/room/crates?for=feature').then((r) => r.json())) as {
			data: CrateSummary[];
		};
		const most = list.data.find((c) => c.id === id)!;
		expect(most.readyCount, 'a song still to make counts for the gate').toBeGreaterThan(most.readyNow);
		expect(most.readyNow).toBeGreaterThanOrEqual(3);

		await openSheet(sam);
		await expect(tile(sam, 'Most')).toContainText(f.ready(most.readyNow));
		await expect(tile(sam, 'Most')).toBeEnabled();
		await tile(sam, 'Most').click();
		await expect(tile(sam, 'Most')).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
		await expect(tile(sam, 'Most')).toContainText(f.onEveryPhone);
		await expect(tile(sam, 'Most')).toBeEnabled();
		await worker.stop();
	});

	test('H-10 §6: with Belters featured, Stop featuring clears it, says so, and the TV line names who', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.Belters } })).ok()).toBe(true);
		await openSheet(sam);
		await expect(sheet(sam)).toContainText(f.now('Belters'));
		await sheet(sam).getByRole('button', { name: f.stop }).click();
		await expect(toast(sam).getByText(en.toast.crateStopped)).toBeVisible({ timeout: 10_000 });
		const tv = en.notice.crate({ by: 'Sam', what: 'unfeature', name: 'Belters' });
		await expect(toast(sam).getByText(en.toast.onTv(tv))).toBeVisible();
		await expect(sheet(sam)).toContainText(f.none);
		await expect(sheet(sam).getByRole('button', { name: f.stop })).toHaveCount(0);
		await worker.stop();
	});

	test('#4931: Edit crates replaces the sheet’s entry, so Back is /room without it; the server refuses Few', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		const few = await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.Few } });
		expect(few.status()).toBe(400);
		expect(await few.json()).toMatchObject({ code: 'bad_request', detail: { reason: 'needs3' } });
		await openSheet(sam);
		await sheet(sam).getByRole('link', { name: f.edit }).click();
		await expect(sam).toHaveURL(/\/room\/crates$/);
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
		await expect(sheet(sam)).toHaveCount(0);
		await worker.stop();
	});

	test('H-10-AT-13 for Undo: a refused Undo puts the new crate back and says Couldn’t save', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openSheet(sam);
		await tile(sam, 'Belters').click();
		await expect(toast(sam).getByText(en.toast.crateFeatured('Belters'), { exact: true })).toBeVisible({
			timeout: 10_000
		});
		await sam.route('**/api/room/featured-crate', (r) => r.fulfill({ status: 500, body: '{}' }));
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect(toastSaying(sam, en.state.couldntSave)).toBeVisible({ timeout: 10_000 });
		await expect(sheet(sam)).toContainText(f.now('Belters'));
		await expect(tile(sam, 'Belters')).toHaveAttribute('aria-pressed', 'true');
		await worker.stop();
	});

	test('#5088: an Undo refused because the crate is gone says so, not Couldn’t save', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openSheet(sam);
		await tile(sam, 'Belters').click();
		await expect(toast(sam).getByText(en.toast.crateFeatured('Belters'), { exact: true })).toBeVisible({
			timeout: 10_000
		});
		const gone = JSON.stringify({ ok: false, code: 'not_found', retryable: false });
		await sam.route('**/api/room/featured-crate', (r) =>
			r.fulfill({ status: 404, contentType: 'application/json', body: gone })
		);
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect(toastSaying(sam, f.gone)).toBeVisible({ timeout: 10_000 });
		await expect(toastSaying(sam, en.state.couldntSave)).toHaveCount(0);
		await worker.stop();
	});

	test('#5089: the subtitle and Stop featuring come from the room, even when the list fails to load', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.Belters } })).ok()).toBe(true);
		await sam.goto('/room');
		await sam.route('**/api/room/crates?for=feature', (r) => r.fulfill({ status: 500, body: '{}' }));
		await sam.getByRole('link', { name: new RegExp(`^${en.crate.feature.title}`) }).click();
		await expect(sheet(sam).getByText(f.loadFailed)).toBeVisible({ timeout: 10_000 });
		await expect(sheet(sam)).toContainText(f.now('Belters'));
		await expect(sheet(sam).getByRole('button', { name: f.stop })).toBeVisible();
		await worker.stop();
	});

	test('#5089: a featured crate that drops under 3 ready songs stays pressed and says Needs 3', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.Belters } })).ok()).toBe(true);
		const crate = (await (await sam.request.get(`/api/room/crates/${ids.Belters}`)).json()) as {
			data: { items: { id: string }[] };
		};
		const remove = { op: 'remove', itemId: crate.data.items[0]!.id };
		expect((await sam.request.put(`/api/room/crates/${ids.Belters}/items`, { data: remove })).ok()).toBe(true);
		await openSheet(sam);
		await expect(tile(sam, 'Belters')).toHaveAttribute('aria-pressed', 'true');
		await expect(tile(sam, 'Belters')).toContainText(f.needs3);
		// #5313 review: the sheet says why guests see another crate.
		await expect(sheet(sam)).toContainText(f.thin('Belters'));
		await expect(sheet(sam).getByRole('button', { name: f.stop })).toBeVisible();
		await worker.stop();
	});

	// The PR's frames: H10_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the sheet at 390 and 320, and with Belters featured', async ({ world }) => {
		const dir = process.env.H10_SHOTS;
		test.skip(!dir, 'H10_SHOTS not set');
		test.setTimeout(240_000);
		// No crates yet: the empty state's Make a crate, on a phone and in the laptop's split view.
		const di = await world.openPhone('Di');
		for (const width of [390, 1280]) {
			await di.setViewportSize({ width, height: 844 });
			await di.goto('/room');
			await di.getByRole('link', { name: new RegExp(`^${en.crate.feature.title}`) }).click();
			await expect(sheet(di).getByRole('link', { name: f.make })).toBeVisible();
			await di.waitForTimeout(500);
			await di.screenshot({ path: `${dir}/empty-${width}.png` });
		}
		const { worker, sam } = await room(world);
		await sam.setViewportSize({ width: 1280, height: 800 });
		await openSheet(sam);
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/sheet-1280.png` });
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openSheet(sam);
			await sam.waitForTimeout(500);
			await sam.screenshot({ path: `${dir}/sheet-${width}.png` });
		}
		await tile(sam, 'Belters').click();
		await expect(tile(sam, 'Belters')).toHaveAttribute('aria-pressed', 'true');
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/featured-320.png` });
		await worker.stop();
	});
});
