// ENC-NGRM-002, ENC-NGSET-012 (AT-SET-28, AT-RM-05; H-10 §3 (a), §6; D-09, AR-22): every phone shelf's cog pushes
// its options, on a real build, previewed (DL-BLD-58), in a room where Sam made Belters and Duets (three ready songs
// each). The page has Show on home (this phone only) and, on a crate shelf, Feature on every phone: the lead crate's
// own switch, with its lock (C-24) and its offline tap; More crates' opens Crates. #2782: a row that can't be used
// says why. The ⋯ menu these replace was ENC-ROOM-310's.
// shortcut: no fixtures run in this build, so the `?state=` parity (AT-04) case lands with the fixture-backed probes.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';

const s = en.wide.shelves;
const LEAD = '[data-shelf="featured-crate"]';
const MORE = '[data-region="crate-tiles"]';
const PAGE = '[data-screen="shelf-options"]';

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
const cog = (page: Page, scope: string) => page.locator(`${scope} a[data-cog-for]`);
const options = (page: Page) => page.locator(PAGE);
const featureSwitch = (page: Page) => options(page).getByRole('switch', { name: s.feature });
const back = (page: Page) =>
	page
		.getByRole('button', { name: en.nav.back })
		.or(page.getByRole('link', { name: en.nav.back }))
		.first();
/** Whether the crates API says `id` is featured, as every phone reads it. */
const featured = async (page: Page, id: string) =>
	(
		(await page.request.get('/api/room/crates').then((r) => r.json())) as { data: { id: string; featured: boolean }[] }
	).data.find((c) => c.id === id)?.featured;

test.describe('previewed', () => {
	test('AT-SET-28: each shelf’s cog opens its options, titled with the shelf; Show on home hides it here only', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await discover(sam);
		// Every shelf on screen has one, named for the shelf.
		const shelves = sam.locator(`[data-shelf], ${MORE}, [data-region="playlists"]`);
		await expect(sam.locator('a[data-cog-for]')).toHaveCount(await shelves.count());
		const loves = cog(sam, '[data-shelf="room-loves"]');
		await expect(loves).toHaveAccessibleName(en.discover.shelfOptions(en.shelf['room-loves'].title));
		await loves.click();
		await expect(sam).toHaveURL(/\/profile\/shelves\/room-loves$/);
		await expect(sam.getByRole('heading', { level: 1, name: en.shelf['room-loves'].title })).toBeVisible();
		const show = options(sam).getByRole('switch', { name: s.show });
		await expect(show).toBeChecked();
		await expect(options(sam).getByText(s.justHere, { exact: true })).toBeVisible();
		// A built-in shelf has no Feature row: the room can only feature a crate (#6231).
		await expect(options(sam).getByText(s.feature)).toHaveCount(0);
		await show.click();
		await expect(show).not.toBeChecked();
		await back(sam).click();
		await expect(sam.locator(MORE)).toBeVisible({ timeout: 15_000 });
		await expect(sam.locator('[data-shelf="room-loves"]')).toHaveCount(0);

		// More crates: its Feature row opens Crates, where featuring one of several lives.
		await cog(sam, MORE).click();
		await expect(sam).toHaveURL(/\/profile\/shelves\/crates$/);
		await expect(sam.getByRole('heading', { level: 1, name: en.discover.moreCratesNone })).toBeVisible();
		await expect(options(sam).getByRole('link', { name: new RegExp(`^${s.feature}`) })).toHaveAttribute(
			'href',
			'/room/crates'
		);
		// An unknown shelf is its 404.
		expect((await sam.request.get('/profile/shelves/nope')).status()).toBe(404);
		await worker.stop();
	});

	test('AT-RM-05, H-10-AT-05: the lead crate’s Feature on every phone features it for every phone; Undo puts it back', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		// Belters is the night's phase's crate, so it leads Discover without being featured.
		expect((await sam.request.put('/api/room/phase', { data: { phase: 'peak' } })).ok()).toBe(true);
		const patch = { data: { phase: 'peak' } };
		expect((await sam.request.patch(`/api/room/crates/${ids.Belters}`, patch)).ok()).toBe(true);
		const bo = await world.openPhone('Bo');
		await discover(sam);
		await expect(cog(sam, LEAD)).toHaveAccessibleName(en.discover.shelfOptions('Belters'));
		await cog(sam, LEAD).click();
		await expect(sam.getByRole('heading', { level: 1, name: 'Belters' })).toBeVisible();
		await expect(featureSwitch(sam)).not.toBeChecked();
		await expect(options(sam).getByText(en.singer.host, { exact: true })).toBeVisible();
		const puts: unknown[] = [];
		sam.on(
			'request',
			(r) => r.method() === 'PUT' && r.url().endsWith('/featured-crate') && puts.push(r.postDataJSON())
		);
		await featureSwitch(sam).click();
		await expect(toast(sam).getByText(en.toast.crateFeatured('Belters'), { exact: true })).toBeVisible({
			timeout: 10_000
		});
		expect(puts).toEqual([{ crateId: ids.Belters }]);
		await expect(featureSwitch(sam)).toBeChecked();
		await expect.poll(() => featured(bo, ids.Belters!)).toBe(true);
		await sam.getByRole('button', { name: 'Undo' }).click();
		// Undo is a restore (#5020): the server skips its 3-ready check for the room's last one off.
		await expect.poll(() => puts.at(-1)).toEqual({ crateId: null, restore: true });
		await expect(featureSwitch(sam)).not.toBeChecked({ timeout: 10_000 });
		await worker.stop();
	});

	test('H-10-AT-06: a featured lead crate’s switch is on; turning it off stops featuring, and the shelf goes', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.Belters } })).ok()).toBe(true);
		await discover(sam);
		await cog(sam, LEAD).click();
		await expect(featureSwitch(sam)).toBeChecked();
		await featureSwitch(sam).click();
		await expect(toast(sam).getByText(en.toast.crateStopped)).toBeVisible({ timeout: 10_000 });
		await expect(featureSwitch(sam)).not.toBeChecked();
		await back(sam).click();
		await expect(sam.locator(MORE)).toBeVisible({ timeout: 15_000 });
		await expect(sam.locator(LEAD)).toHaveCount(0, { timeout: 10_000 });
		await worker.stop();
	});

	test('H-10-AT-08, AT-SET-23: with Crates locked by Alex, the row shows the lock and opens C-24; nothing changes', async ({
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
		await cog(sam, LEAD).click();
		const locked = options(sam).getByRole('button', { name: new RegExp(`^${s.feature}`) });
		await expect(locked).toContainText(en.host.locked.plateLead('Alex'));
		await locked.click();
		await expect(sam.getByRole('dialog', { name: en.host.locked.title(en.host.control.crates.label) })).toBeVisible({
			timeout: 10_000
		});
		expect(puts).toEqual([]);
		expect(await featured(sam, ids.Belters!)).toBe(true);
		await worker.stop();
	});

	// Discover lists only crates with 3 ready songs (D-09), so the "Needs 3 ready songs" reason is for a crate that
	// drops under 3 while shown (shelf-menu.test.ts); offline is the reason a phone meets, said on the tap.
	test('#2782: offline, the Feature switch is held and a tap says why; online again it is not', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam, ids } = await room(world);
		expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: ids.Belters } })).ok()).toBe(true);
		await discover(sam);
		await cog(sam, LEAD).click();
		await expect(featureSwitch(sam)).not.toHaveAttribute('aria-disabled', 'true');
		const puts: string[] = [];
		sam.on('request', (r) => r.method() === 'PUT' && r.url().endsWith('/featured-crate') && puts.push(r.url()));
		await sam.context().setOffline(true);
		try {
			await expect(featureSwitch(sam)).toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });
			await featureSwitch(sam).click();
			await expect(toast(sam).getByText(en.state.conn.tapToast)).toBeVisible({ timeout: 10_000 });
			expect(puts).toEqual([]);
		} finally {
			await sam.context().setOffline(false);
		}
		await expect(featureSwitch(sam)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
		await worker.stop();
	});
});
