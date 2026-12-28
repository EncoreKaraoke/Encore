// ENC-QA-015 (#2156), flow 14 · Host crates (EncoreUI-Assets flows/14-host-crates.md), on a real build, one test per
// branch of the diagrams, each step on the screen it names (C-12, C-13, C-14, G-05, G-08, T-10) with its copy,
// on a 390 phone and a 1280 laptop. Crates are the room's, kept by the server, so this is a real room, not a fixture
// moment; each action's request is asserted whole. The diagram's words predate the screen specs: the copy is en.ts's.
// H-10's sheet over /room went with C-01 (ENC-NGSET-003): the editor's Featured switch features a crate, and Room
// settings' Crates row opens C-12's starters on a first night. The diagram's "drag a handle" is ⋯ Move down here; the grip drag is C6's own (LineRow). Not built yet:
// T-10's "Sam's taking it" flip.
import type { Page, Request } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { toast, toastSaying } from '../../world/toast';
import { roomPageNamed } from '../../world/room-page';
import { en } from '$lib/copy/en';
import { t as tvEn } from '$lib/copy/en-tv-screens';

const SIZES = [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'laptop', width: 1280, height: 800 }
];
const SONGS = ['caroline', 'prayer', 'bohemian'];
const k = en.room.crateEdit;
const a = en.room.addSongs;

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
/** C-13's Name row (ENC-NGSET-006): the crate's name is its pill, the page's title is "Crate". */
const crateName = (page: Page) => editor(page).locator('[data-region="crate-name"]');
const crateTile = (page: Page, name: string) =>
	page.locator('[data-region="crate-tiles"]').getByRole('link', { name: new RegExp(`^${name}`) });

for (const size of SIZES)
	test.describe(`at ${size.width}`, () => {
		test(`flow 14 · no crates yet → the four starters; Belters → the editor; Add songs, ＋ 3 → live on Discover (${size.name})`, async ({
			world
		}) => {
			test.setTimeout(240_000);
			const { alex, sam, songs } = await hostRoom(world, size);
			await alex.goto('/room/crates');
			await expectScreen(alex, 'C-12');
			await expect(roomPageNamed(alex, en.host.control.crates.label)).toBeVisible();
			await expect(alex.getByText(en.room.crates.startTitle)).toBeVisible();
			const starters = alex.locator('[data-region="crate-starters"]').getByRole('button');
			await expect(starters).toHaveText(['Belters', 'Duets', 'Warm-up', 'Last call']);

			// Pick a starter: the crate is made, and its editor opens empty, hidden from guests until 3 ready songs.
			expect(
				await sent(alex, 'POST', '/api/room/crates', () => starters.filter({ hasText: 'Belters' }).click())
			).toEqual({ name: 'Belters' });
			await expectScreen(alex, 'C-13');
			await expect(crateName(alex)).toContainText('Belters');
			await expect(editor(alex)).toContainText(k.fewTitle + k.fewBody(0));

			// Add songs (ENC-NGSET-006): a pushed page; search, and each ＋ adds that song at once; Back to the crate.
			await editor(alex).getByRole('link', { name: a.add }).click();
			await expectScreen(alex, 'C-14');
			await expect(roomPageNamed(alex, a.title('Belters'))).toBeVisible();
			const field = picker(alex).getByRole('textbox', { name: a.searchLabel });
			for (const s of songs) {
				await field.fill(s.title);
				const plus = picker(alex).locator(`[data-region="crate-picks"] [data-song="${s.id}"] button`);
				expect(await sent(alex, 'PUT', /\/api\/room\/crates\/[^/]+\/items$/, () => plus.click())).toEqual({
					op: 'add-many',
					songIds: [s.id]
				});
				await expect(picker(alex).locator(`[data-song="${s.id}"]`)).toHaveAttribute('data-added', 'true');
			}
			await expect(toastSaying(alex, a.added(1, 'Belters')).first()).toBeVisible();
			await alex.goBack();
			await expectScreen(alex, 'C-13');
			await expect(rows(alex)).toHaveCount(3);
			await expect(editor(alex)).not.toContainText(k.fewTitle);

			// Live: Sam's Discover has it, and its tile is G-08 with the three songs.
			await sam.goto('/');
			await expectScreen(sam, 'G-05');
			await crateTile(sam, 'Belters').click();
			await expectScreen(sam, 'G-08');
			await expect(sam.getByRole('heading', { level: 1 })).toHaveText('Belters');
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
			await expect(editor(alex).getByRole('link', { name: a.add })).toBeVisible();
			await sam.goto('/');
			await expectScreen(sam, 'G-05');
			await expect(crateTile(sam, 'Duets')).toBeVisible({ timeout: 10_000 });
			await expect(crateTile(sam, 'Belters')).toHaveCount(0);
		});

		test(`flow 14 · crates already → New crate is made in its row; tap one opens it; ⋯ Move down, ⋯ Remove with Undo (${size.name})`, async ({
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
			// AT-SET-18: New crate opens in its row; a name and Make list it in place.
			const region = alex.locator('[data-region="new-crate"]');
			await region.getByRole('button', { name: en.room.crates.newCrate }).click();
			await region.getByRole('textbox', { name: en.playlist.name.label }).fill('Power ballads');
			expect(
				await sent(alex, 'POST', '/api/room/crates', () =>
					region.getByRole('button', { name: en.room.crates.make }).click()
				)
			).toEqual({ name: 'Power ballads' });
			await expectScreen(alex, 'C-12');
			await expect(
				alex.locator('[data-region="crate-rows"] [data-crate]').filter({ hasText: 'Power ballads' })
			).toHaveCount(1);
			await alex.locator(`[data-region="crate-rows"] [data-crate="${id}"] a`).click();
			await expectScreen(alex, 'C-13');
			await expect(crateName(alex)).toContainText('Belters');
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
			await expect(toastSaying(alex, k.moved(first.title))).toBeVisible();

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
			await expect(toastSaying(alex, k.removed(second.title, 'Belters'))).toBeVisible();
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

			// Confirmed in its row (NG-069), no dialog.
			await editor(alex).getByRole('button', { name: en.confirm.delCrate.yes }).click();
			const ask = editor(alex).getByRole('group', { name: en.confirm.delCrate.titleGeneric });
			await expect(ask).toBeVisible();
			await expect(alex.getByRole('alertdialog')).toHaveCount(0);
			const del = alex.waitForRequest((r) => r.method() === 'DELETE' && r.url().endsWith(`/api/room/crates/${id}`));
			await ask.getByRole('button', { name: en.confirm.delCrate.yes }).click();
			await del;
			await expectScreen(alex, 'C-12');
			await expect(alex).toHaveURL(/\/room\/crates$/);
			await expect(toastSaying(alex, k.deleted('Last call'))).toBeVisible();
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
			const feature = editor(alex).getByRole('switch', { name: new RegExp(`^${en.room.crates.featured}`) });
			expect(await sent(alex, 'PUT', '/api/room/featured-crate', () => feature.click())).toEqual({ crateId: id });
			await expect(toast(alex).getByText(en.toast.crateFeatured('Belters'), { exact: true })).toBeVisible();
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

		// ENC-NGSET-003: Feature a crate's sheet went with C-01; the editor's Featured switch (above) and Discover's
		// shelf menu (probe/shelf-menu.spec.ts) feature a crate. A first night's Crates row reads Pick some.
		test(`flow 14 · mid-party with no crates → Room settings' Crates reads Pick some → a starter in the editor (${size.name})`, async ({
			world
		}) => {
			test.setTimeout(120_000);
			const alex = await world.openPhone('Alex');
			await world.becomeHost(alex);
			await alex.setViewportSize(size);
			await alex.goto('/room');
			const crates = alex
				.locator('[data-region="room-group"]')
				.getByRole('link', { name: new RegExp(`^${en.host.control.crates.label}`) });
			await expect(crates).toContainText(en.room.hub.pickSome);

			// Crates → C-12's starters → one tap makes it and opens the editor.
			await crates.click();
			await expectScreen(alex, 'C-12');
			const starter = alex.locator('[data-region="crate-starters"]').getByRole('button').filter({ hasText: 'Warm-up' });
			expect(await sent(alex, 'POST', '/api/room/crates', () => starter.click())).toEqual({ name: 'Warm-up' });
			await expectScreen(alex, 'C-13');
			await expect(crateName(alex)).toContainText('Warm-up');
		});
	});
