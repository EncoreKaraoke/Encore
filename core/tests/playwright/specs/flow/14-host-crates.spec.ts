// ENC-QA-015 (#2156), flow 14 · Host crates (EncoreUI-Assets flows/14-host-crates.md), on a real build, one test per
// branch of the diagrams, each step on the screen it names (C-12, C-13, C-14, H-10, G-05, G-08, T-10) with its copy,
// on a 390 phone and a 1280 laptop. Crates are the room's, kept by the server, so this is a real room, not a fixture
// moment; each action's request is asserted whole. The diagram's words predate the screen specs: the copy is en.ts's.
// The host's "⋯ Feature a crate" is /room's area row (H-10 §3 (b)). The diagram's "drag a handle" is ⋯ Move down here;
// the grip drag is C6's own (LineRow). Not built yet: H-10's empty "Make a crate" button and that row on a laptop (both
// fixme below, fixed by #3310), and T-10's "Sam's taking it" flip.
import type { Page, Request } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';
import { t as tvEn } from '$lib/copy/en-tv';

const SIZES = [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'laptop', width: 1280, height: 800 }
];
const SONGS = ['caroline', 'prayer', 'bohemian'];
const k = en.room.crateEdit;
const a = en.room.addSongs;
const f = en.crate.feature;

type Song = { id: string; title: string };
type Room = { alex: Page; sam: Page; songs: Song[] };

// The test's fake worker, stopped after it whether it passed or not.
let worker: FakeWorker | undefined;
test.afterEach(async () => {
	await worker?.stop();
	worker = undefined;
});

/** Alex hosts, Sam is a guest, and the three songs are made; both phones at `size`. */
async function hostRoom(world: World, size: { width: number; height: number }): Promise<Room> {
	worker = await startFakeWorker(world);
	const alex = await world.openPhone('Alex');
	await world.becomeHost(alex);
	const sam = await world.openPhone('Sam');
	const songs: Song[] = [];
	for (const q of SONGS) {
		const title = await readySong(world, alex, q);
		songs.push({ id: (await world.awaitDemoTrack(q)).id, title });
	}
	for (const p of [alex, sam]) await p.setViewportSize(size);
	return { alex, sam, songs };
}

/** A crate made through the API with these songs; returns its id. */
async function crate(page: Page, name: string, songIds: string[]): Promise<string> {
	const made = await page.request.post('/api/room/crates', { data: { name } });
	expect(made.ok(), `POST /api/room/crates -> ${made.status()}`).toBe(true);
	const { id } = ((await made.json()) as { data: { id: string } }).data;
	if (songIds.length) {
		const put = await page.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } });
		expect(put.ok(), `PUT items -> ${put.status()}`).toBe(true);
	}
	return id;
}

/** The JSON body of the first `method` request to a path ending in `path` that `act` sends. */
async function sent(page: Page, method: string, path: string | RegExp, act: () => Promise<unknown>) {
	const hit = (r: Request) =>
		r.method() === method &&
		(typeof path === 'string' ? new URL(r.url()).pathname.endsWith(path) : path.test(new URL(r.url()).pathname));
	const [req] = await Promise.all([page.waitForRequest(hit), act()]);
	return req.postDataJSON() as unknown;
}

const editor = (page: Page) => page.locator('[data-screen="C-13"]');
const rows = (page: Page) => editor(page).locator('[data-region="crate-songs"] li[data-item]');
const picker = (page: Page) => page.locator('[data-screen="C-14"]');
const crateTile = (page: Page, name: string) =>
	page.locator('[data-region="crate-tiles"]').getByRole('link', { name: new RegExp(`^${name}`) });
// fixme: at 55em and up /room is the split view, which hides the hub's own list and with it Feature a crate (#3310).
const NO_SHEET_ON_LAPTOP = "the laptop's /room split view has no Feature a crate row (#3310)";

for (const size of SIZES)
	test.describe(`at ${size.width}`, () => {
		test(`flow 14 · no crates yet → the four starters; Belters → the editor; Add songs, tick 3 → live on Discover (${size.name})`, async ({
			world
		}) => {
			test.setTimeout(240_000);
			const { alex, sam, songs } = await hostRoom(world, size);
			await alex.goto('/room/crates');
			await expectScreen(alex, 'C-12');
			await expect(alex.getByRole('heading', { level: 1, name: en.room.crates.title })).toBeVisible();
			await expect(alex.getByText(en.room.crates.startTitle)).toBeVisible();
			const starters = alex.locator('[data-region="crate-starters"]').getByRole('button');
			await expect(starters).toHaveText(['Belters', 'Duets', 'Warm-up', 'Last call']);

			// Pick a starter: the crate is made, and its editor opens empty, hidden from guests until 3 ready songs.
			expect(
				await sent(alex, 'POST', '/api/room/crates', () => starters.filter({ hasText: 'Belters' }).click())
			).toEqual({ name: 'Belters' });
			await expectScreen(alex, 'C-13');
			await expect(alex.getByRole('heading', { level: 1, name: 'Belters' })).toBeVisible();
			await expect(editor(alex)).toContainText(k.fewTitle + k.fewBody(0));

			// Add songs: search, tick 3, Add 3 songs, back in the editor with all three.
			await editor(alex).getByRole('button', { name: k.add }).click();
			await expectScreen(alex, 'C-14');
			await expect(picker(alex).getByRole('heading', { name: a.title('Belters') })).toBeVisible();
			const field = picker(alex).getByRole('textbox', { name: a.searchLabel });
			for (const s of songs) {
				await field.fill(s.title);
				await picker(alex).locator(`[data-region="crate-picks"] button[aria-pressed][data-song="${s.id}"]`).click();
			}
			const add = picker(alex).locator('[data-add]');
			await expect(add).toHaveText(a.addN(3));
			expect(await sent(alex, 'PUT', /\/api\/room\/crates\/[^/]+\/items$/, () => add.click())).toEqual({
				op: 'add-many',
				songIds: songs.map((s) => s.id)
			});
			await expect(alex.getByText(a.added(3, 'Belters'))).toBeVisible();
			await expectScreen(alex, 'C-13');
			await expect(rows(alex)).toHaveCount(3);
			await expect(editor(alex)).not.toContainText(k.fewTitle);

			// Live: Sam's Discover has it, and its tile is G-08 with the three songs.
			await sam.goto('/');
			await expectScreen(sam, 'G-05');
			await crateTile(sam, 'Belters').click();
			await expectScreen(sam, 'G-08');
			await expect(sam.getByRole('heading', { level: 2 })).toHaveText('Belters');
			for (const s of songs) await expect(sam.locator('[data-region="crate"]')).toContainText(s.title);
		});

		test(`flow 14 · fewer than 3 ready songs → the editor says guests don't see it, and Discover doesn't show it (${size.name})`, async ({
			world
		}) => {
			test.setTimeout(240_000);
			const { alex, sam, songs } = await hostRoom(world, size);
			const id = await crate(alex, 'Belters', [songs[0]!.id, songs[1]!.id]);
			await crate(
				alex,
				'Duets',
				songs.map((s) => s.id)
			);
			await alex.goto(`/room/crates/${id}`);
			await expectScreen(alex, 'C-13');
			await expect(editor(alex)).toContainText(k.fewTitle + k.fewBody(2));
			// The Few → Picker edge: the note's way on is Add songs.
			await expect(editor(alex).getByRole('button', { name: k.add })).toBeEnabled();
			await sam.goto('/');
			await expectScreen(sam, 'G-05');
			await expect(crateTile(sam, 'Duets')).toBeVisible({ timeout: 10_000 });
			await expect(crateTile(sam, 'Belters')).toHaveCount(0);
		});

		test(`flow 14 · crates already → New crate or tap one opens the editor; ⋯ Move down, ⋯ Remove with Undo (${size.name})`, async ({
			world
		}) => {
			test.setTimeout(240_000);
			const { alex, songs } = await hostRoom(world, size);
			const id = await crate(
				alex,
				'Belters',
				songs.map((s) => s.id)
			);
			await alex.goto('/room/crates');
			await expectScreen(alex, 'C-12');
			const newCrate = alex
				.locator('[data-region="room-actions"]')
				.getByRole('button', { name: en.room.crates.newCrate });
			expect(await sent(alex, 'POST', '/api/room/crates', () => newCrate.click())).toEqual({
				name: en.room.crates.defaultName
			});
			await expectScreen(alex, 'C-13');
			await expect(alex.getByRole('heading', { level: 1, name: en.room.crates.defaultName })).toBeVisible();
			await alex.goBack();
			await expectScreen(alex, 'C-12');
			await alex.locator(`[data-region="crate-tiles"] [data-crate="${id}"] a`).click();
			await expectScreen(alex, 'C-13');
			await expect(alex.getByRole('heading', { level: 1, name: 'Belters' })).toBeVisible();
			await expect(rows(alex)).toHaveCount(3);

			// The crate's items, in the order the songs were added.
			const items = (
				(await (await alex.request.get(`/api/room/crates/${id}`)).json()) as { data: { items: { id: string }[] } }
			).data.items.map((i) => i.id);
			const first = songs[0]!;
			const more = () =>
				rows(alex)
					.first()
					.getByRole('button', { name: /^More for / });
			await more().click();
			expect(
				await sent(alex, 'PUT', /\/items$/, () => alex.getByRole('menuitem', { name: en.line.menuMoveDown }).click())
			).toEqual({ op: 'move', itemId: items[0], toIndex: 1 });
			await expect(rows(alex).nth(1)).toContainText(first.title);
			await expect(alex.getByText(k.moved(first.title))).toBeVisible();

			await more().click();
			const second = songs[1]!;
			const removed = alex.waitForResponse(
				(r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/room/crates/${id}/items`)
			);
			expect(
				await sent(alex, 'PUT', /\/items$/, () =>
					alex.getByRole('menuitem', { name: en.line.menuRemoveFromList('Belters') }).click()
				)
			).toEqual({ op: 'remove', itemId: items[1] });
			const { undo } = ((await (await removed).json()) as { data: { undo: string } }).data;
			expect(undo).toEqual(expect.any(String));
			await expect(rows(alex)).toHaveCount(2);
			await expect(alex.getByText(k.removed(second.title, 'Belters'))).toBeVisible();
			// The remove's Undo (the move's toast may still be leaving), with the token the remove returned.
			expect(
				await sent(alex, 'PUT', /\/items$/, () => alex.getByRole('button', { name: 'Undo' }).last().click())
			).toEqual({ op: 'undo', undo });
			await expect(rows(alex)).toHaveCount(3);
		});

		test(`flow 14 · link to a phase, then ⋯ Delete crate → "Delete this crate?" → back on Crates (${size.name})`, async ({
			world
		}) => {
			test.setTimeout(240_000);
			const { alex, songs } = await hostRoom(world, size);
			const id = await crate(
				alex,
				'Last call',
				songs.map((s) => s.id)
			);
			await alex.goto(`/room/crates/${id}`);
			await expectScreen(alex, 'C-13');
			const late = editor(alex).getByRole('group', { name: k.phase }).getByRole('radio', { name: k.late });
			expect(await sent(alex, 'PATCH', `/api/room/crates/${id}`, () => late.click())).toEqual({ phase: 'late' });
			await expect(late).toBeChecked();

			await editor(alex).getByRole('button', { name: k.delete }).click();
			const dialog = alex.getByRole('alertdialog', { name: k.delTitle });
			await expect(dialog).toContainText(k.delBody);
			const del = alex.waitForRequest((r) => r.method() === 'DELETE' && r.url().endsWith(`/api/room/crates/${id}`));
			await dialog.getByRole('button', { name: k.delYes }).click();
			await del;
			await expectScreen(alex, 'C-12');
			await expect(alex).toHaveURL(/\/room\/crates$/);
			await expect(alex.getByText(k.deleted('Last call'))).toBeVisible();
		});

		test(`flow 14 · Feature it now → first on every phone, and the TV shows the featured crate (${size.name})`, async ({
			world
		}) => {
			test.setTimeout(240_000);
			const { alex, sam, songs } = await hostRoom(world, size);
			const tv = await world.openTv();
			const id = await crate(
				alex,
				'Belters',
				songs.map((s) => s.id)
			);
			await alex.goto(`/room/crates/${id}`);
			await expectScreen(alex, 'C-13');
			const feature = editor(alex).getByRole('switch', { name: new RegExp(`^${k.feature}`) });
			expect(await sent(alex, 'PUT', '/api/room/featured-crate', () => feature.click())).toEqual({ crateId: id });
			await expect(alex.getByText(en.toast.crateFeatured('Belters'))).toBeVisible();
			await expect(feature).toHaveAttribute('aria-checked', 'true');
			await sam.goto('/');
			await expectScreen(sam, 'G-05');
			await expect(sam.locator('[data-shelf]').first()).toHaveAttribute('data-shelf', 'featured-crate');
			await expect(
				sam.locator('[data-shelf="featured-crate"]').getByRole('heading', { name: 'Belters' })
			).toBeVisible();
			await expectScreen(tv, 'T-10');
			await expect(tv.locator('[data-screen="T-10"]')).toContainText(tvEn.tv.t10.kicker('Alex'));
		});

		test(`flow 14 · mid-party: Feature a crate → the sheet with ready counts → Belters, toast with Undo, on the TV (${size.name})`, async ({
			world
		}) => {
			test.fixme(size.name === 'laptop', NO_SHEET_ON_LAPTOP);
			test.setTimeout(240_000);
			const { alex, sam, songs } = await hostRoom(world, size);
			const tv = await world.openTv();
			const id = await crate(
				alex,
				'Belters',
				songs.map((s) => s.id)
			);
			await crate(alex, 'Few', [songs[0]!.id]);
			await alex.goto('/room');
			await alex.getByRole('link', { name: new RegExp(`^${en.room.areas.featureCrate}`) }).click();
			await expectScreen(alex, 'H-10');
			const sheet = alex.getByRole('dialog', { name: f.title });
			await expect(sheet).toContainText(f.none);
			const tile = (name: string) => sheet.getByRole('button', { name: new RegExp(`^${name}`) });
			await expect(tile('Belters')).toContainText(f.ready(3));
			await expect(tile('Few')).toContainText(f.needs3);
			await expect(tile('Few')).toBeDisabled();
			expect(await sent(alex, 'PUT', '/api/room/featured-crate', () => tile('Belters').click())).toEqual({
				crateId: id
			});
			await expect(alex.getByText(en.toast.crateFeatured('Belters'))).toBeVisible();
			await expect(alex.getByRole('button', { name: 'Undo' }).last()).toBeVisible();
			await sam.goto('/');
			await expect(sam.locator('[data-shelf]').first()).toHaveAttribute('data-shelf', 'featured-crate');
			await expectScreen(tv, 'T-10');
		});

		test(`flow 14 · mid-party with no crates → Feature a crate says No crates yet (${size.name})`, async ({
			world
		}) => {
			test.fixme(size.name === 'laptop', NO_SHEET_ON_LAPTOP);
			test.setTimeout(120_000);
			const alex = await world.openPhone('Alex');
			await world.becomeHost(alex);
			await alex.setViewportSize(size);
			await alex.goto('/room');
			await alex.getByRole('link', { name: new RegExp(`^${en.room.areas.featureCrate}`) }).click();
			await expectScreen(alex, 'H-10');
			const sheet = alex.getByRole('dialog', { name: f.title });
			await expect(sheet.getByRole('heading', { name: f.emptyTitle })).toBeVisible();
			await expect(sheet).toContainText(f.emptyBody);
		});
	});

// fixme: H-10's empty state has no "Make a crate" button yet (`crate.feature.make` is unused); #3310 adds it.
test.fixme('flow 14 · mid-party with no crates → Make a crate opens a starter in the editor', async ({ world }) => {
	const alex = await world.openPhone('Alex');
	await world.becomeHost(alex);
	await alex.goto('/room');
	await alex.getByRole('link', { name: new RegExp(`^${en.room.areas.featureCrate}`) }).click();
	await alex.getByRole('dialog', { name: f.title }).getByRole('button', { name: f.make }).click();
	await expectScreen(alex, 'C-13');
});
