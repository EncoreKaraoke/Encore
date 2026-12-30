// ENC-QA-010, flow 02 (flows/02-discover.md, 05 §4.3 QA-10): find a song with no idea in mind, on a real build, one test
// per branch of the flow's diagram, each step on the screen it names (G-05, G-07 to G-11) with that screen's copy, on a
// 390 phone. The diagram's words predate the screen specs; the copy asserted is the screens' (en.ts).
// Flows 03 (search), 08 (duet) and 13 (playlists) are their own specs; here the sheet's doors to 08 and 13 are only seen.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';

const PHONE = { width: 390, height: 844 };
const READY = ['caroline', 'prayer', 'bohemian'];
const SHELF = '[data-shelf="ready-tonight"]';
const SHEET = '[data-region="song-sheet"]';
const d = en.discover;

/** Sam joined and three songs made, then Discover open. `busy`: Zed and Yan queue first, so the room is singing and an
 *  Add waits in the line with a place (an idle room starts it at once). */
async function discover(
	world: World,
	{ busy = false } = {}
): Promise<{ worker: FakeWorker; sam: Page; titles: string[] }> {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	const titles: string[] = [];
	for (const q of READY) titles.push(await readySong(world, sam, q));
	if (busy)
		for (const [who, q] of [
			['Zed', 'caroline'],
			['Yan', 'bohemian']
		] as const)
			await queueReady(await world.openPhone(who), q);
	await sam.setViewportSize(PHONE);
	await sam.goto('/');
	await expectScreen(sam, 'G-05');
	await expect(sam.locator(SHELF)).toBeVisible({ timeout: 15_000 });
	return { worker, sam, titles };
}

/** A crate of these demo tracks, made from Sam's phone (crates are the room's, D-01); returns its id. */
async function makeCrate(world: World, page: Page, name: string, queries: string[]): Promise<string> {
	const made = await page.request.post('/api/room/crates', { data: { name } });
	expect(made.ok(), `POST /api/room/crates -> ${made.status()}`).toBe(true);
	const { id } = ((await made.json()) as { data: { id: string } }).data;
	const songIds = await Promise.all(queries.map(async (q) => (await world.awaitDemoTrack(q)).id));
	const items = await page.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } });
	expect(items.ok(), `PUT items -> ${items.status()}`).toBe(true);
	return id;
}

// A card's row, or on the phone's list pages a flat row (ENC-NGRM-002).
const row = (page: Page, title: string) =>
	page.locator(':is([data-song-card="row"], [data-song-row])', { hasText: title });
const placed = (title: string) => new RegExp(`^Added ${title}\\. You're \\d+(st|nd|rd|th), about \\d+ min\\.$`);
const added = (title: string) => new RegExp(`^Added ${title}\\b`);

test('flow 02, Discover is home: songs before anyone types, the featured crate first, a first-timer’s rails hidden', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam } = await discover(world);
	// Discover's title is its h1 since #4558.
	await expect(sam.getByRole('heading', { level: 1 })).toHaveText(`${d.titleLead}, Sam?`);
	await expect(sam.locator(SHELF).getByRole('heading', { name: en.shelf['ready-tonight'].title })).toBeVisible();
	await expect(sam.locator(`${SHELF} [data-song-card="tile"]`)).toHaveCount(3);
	await expect(sam.getByRole('button', { name: d.surpriseLabel })).toBeVisible();
	// First time here: no playlists, no last time, and no hint in their place (#5195).
	await expect(sam.locator('[data-region="discover-hint"]')).toHaveCount(0);
	await expect(sam.locator('[data-shelf="you-sang-last-time"], [data-shelf="your-playlists"]')).toHaveCount(0);
	// The host features a crate: it leads, saying who picked it.
	const id = await makeCrate(world, sam, 'Bangers', READY);
	expect((await sam.request.put('/api/room/featured-crate', { data: { crateId: id } })).ok()).toBe(true);
	const lead = sam.locator('[data-shelf="featured-crate"]');
	await expect(lead.getByRole('heading', { name: 'Bangers' })).toBeVisible({ timeout: 10_000 });
	await expect(lead).toContainText(en.chips.tag.pickedBy('Sam'));
	await expect(sam.locator('[data-shelf]').first()).toHaveAttribute('data-shelf', 'featured-crate');
	await worker.stop();
});

test('flow 02, a song on a shelf: Add says your place and time; Add again says it is already yours', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam, titles } = await discover(world, { busy: true });
	const title = titles[1]!;
	const card = sam.locator(`${SHELF} [data-song-card="tile"]`, { hasText: title });
	await card.getByRole('button', { name: /^Add / }).click();
	await expect(toast(sam).getByText(placed(title))).toBeVisible({ timeout: 10_000 });
	const mine = card.getByRole('button', { name: /is in your songs$/ });
	await expect(mine).toBeVisible({ timeout: 10_000 });
	await mine.click();
	await expect(toast(sam).getByText(en.errors.duplicate)).toBeVisible();
	// G-05-AT-13 (#4910): its See the line opens The line at Mine: on a phone Now's (ENC-NGBE-090).
	await toast(sam).getByRole('button', { name: en.toast.seeLine }).click();
	await expect(sam).toHaveURL(/\/now$/);
	const view = sam.locator('[data-region="line"] [role="group"]');
	await expect(view.getByRole('button', { name: en.line.mineN(1) })).toHaveAttribute('aria-pressed', 'true');
	await worker.stop();
});

test('flow 02, tap the card: G-10 Song sheet with Add, Save to playlist and Sing together; Back is home; Add from it', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam, titles } = await discover(world, { busy: true });
	const title = titles[0]!;
	const open = sam.locator(`${SHELF} [data-song-card="tile"]`, { hasText: title }).locator('.open');
	await open.click();
	await expectScreen(sam, 'G-10');
	await expect(sam.getByRole('heading', { name: title })).toBeVisible();
	const foot = sam.locator(`${SHEET} [data-region="sheet-foot"]`);
	await expect(foot.getByRole('button', { name: en.song.addLabel })).toBeEnabled();
	await expect(sam.locator(SHEET).getByRole('button', { name: en.song.saveTo })).toBeVisible();
	await expect(sam.locator(SHEET).getByRole('button', { name: en.song.singTogether })).toBeVisible();
	await sam.goBack();
	await expect(sam.locator(SHEET)).toHaveCount(0);
	await expectScreen(sam, 'G-05');
	await open.click();
	await expectScreen(sam, 'G-10');
	await foot.getByRole('button', { name: en.song.addLabel }).click();
	await expect(sam.locator(SHEET)).toHaveCount(0);
	await expect(toast(sam).getByText(placed(title))).toBeVisible({ timeout: 10_000 });
	await worker.stop();
});

test('flow 02, a crate: its tile is G-08 with who made it, and Add on a row; See all is G-09 All crates', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam, titles } = await discover(world, { busy: true });
	await makeCrate(world, sam, 'Belters', READY);
	await makeCrate(world, sam, 'Duets', READY);
	await sam.reload();
	const tiles = sam.locator('[data-region="crate-tiles"]');
	await tiles.getByRole('link', { name: /Belters/ }).click();
	await expectScreen(sam, 'G-08');
	await expect(sam.getByRole('heading', { level: 1 })).toHaveText('Belters');
	await expect(sam.locator('[data-region="crate-head"]')).toContainText(en.crate.from('Sam'));
	// A flat row's Add is the keyboard's (a tap swipes or taps +).
	await row(sam, titles[2]!).getByRole('button', { name: /^Add / }).press('Enter');
	await expect(toast(sam).getByText(added(titles[2]!))).toBeVisible({ timeout: 10_000 });
	await sam.goBack();
	await expectScreen(sam, 'G-05');
	await tiles.getByRole('link', { name: d.seeAll }).click();
	await expectScreen(sam, 'G-09');
	await expect(sam.getByRole('heading', { level: 1, name: en.crates.title })).toBeVisible();
	await expect(sam.locator('[data-region="crates-grid"] li')).toHaveCount(2);
	await worker.stop();
});

test('flow 02, See all on a shelf: G-07 lists the whole shelf, and a row adds', async ({ world }) => {
	test.setTimeout(180_000);
	const { worker, sam, titles } = await discover(world, { busy: true });
	await sam.locator(SHELF).getByRole('link', { name: d.seeAll }).click();
	await expectScreen(sam, 'G-07');
	await expect(sam.getByRole('heading', { level: 1, name: en.shelf['ready-tonight'].title })).toBeVisible();
	await expect(sam.locator('[data-region="browse-list"] [data-song-row]')).toHaveCount(3);
	await row(sam, titles[0]!).getByRole('button', { name: /^Add / }).press('Enter');
	await expect(toast(sam).getByText(added(titles[0]!))).toBeVisible({ timeout: 10_000 });
	await worker.stop();
});

test.describe('the party not started', () => {
	// So the added song waits in the line: started, Sam alone is up at once and You're up opens over the sheet.
	test.use({ startParty: false });
	test('flow 02, Surprise me: G-11 one big card; Another changes it; Add, then Added', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, sam } = await discover(world);
		// A fourth ready song, so Another has one to change to (with exactly 3 the card stays).
		await readySong(world, sam, 'believin');
		await sam.reload();
		await sam.getByRole('button', { name: d.surpriseLabel }).click();
		await expectScreen(sam, 'G-11');
		const card = sam.locator('[data-region="surprise-card"] b');
		const first = (await card.innerText()).trim();
		await expect(async () => {
			await sam.locator('[data-region="surprise"]').getByRole('button', { name: en.surprise.another }).click();
			expect((await card.innerText()).trim()).not.toBe(first);
		}).toPass({ timeout: 10_000 });
		const pick = (await card.innerText()).trim();
		await sam.locator('[data-region="surprise"]').getByRole('button', { name: en.song.addLabel }).click();
		await expect(sam.getByRole('button', { name: en.surprise.added })).toBeVisible({ timeout: 10_000 });
		await expect(toast(sam).getByText(added(pick))).toBeVisible();
		await worker.stop();
	});
});

test('flow 02, a song that needs prep with a worker on: it says so, and Add puts it in the line getting ready', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam } = await discover(world, { busy: true });
	const id = await makeCrate(world, sam, 'Belters', [...READY, 'believin']);
	const title = (await world.awaitDemoTrack('believin')).title;
	await sam.goto(`/crates/${id}`);
	await expectScreen(sam, 'G-08');
	// #5160: the clock tag, with the box's make time where its history has one.
	await expect(row(sam, title)).toContainText(/\d+ min|To make/);
	// The PR's frames (#5160): SEARCH_SHOTS=<dir> writes Search's clock tag at 390 and 320; any other run skips them.
	const dir = process.env.SEARCH_SHOTS;
	if (dir) {
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 700 });
			await sam.goto(`/search?q=${encodeURIComponent(title)}`);
			await expect(row(sam, title)).toContainText(/\d+ min|To make/, { timeout: 10_000 });
			await sam.locator('[data-region="search-bar"] input').blur();
			await sam.waitForTimeout(300);
			await sam.screenshot({ path: `${dir}/prep-${width}.png` });
		}
		await sam.setViewportSize(PHONE);
		await sam.goto(`/crates/${id}`);
	}
	await row(sam, title).getByRole('button', { name: /^Add / }).press('Enter');
	// #5160: with or without the box's figure, whichever its history gives.
	await expect(toast(sam).getByText(`Added. Getting ${title} ready`, { exact: false })).toBeVisible({
		timeout: 10_000
	});
	await worker.stop();
});

test('flow 02, a song that can’t be made tonight: its sheet says so and offers ready songs from the same crate', async ({
	world
}) => {
	test.setTimeout(240_000);
	const { worker, sam, titles } = await discover(world, { busy: true });
	await worker.stop();
	// The box can't make it: its job fails, with nothing queued again (D-11).
	const failing = await startFakeWorker(world, { fail: 'stems' });
	const bad = await world.awaitDemoTrack('believin');
	expect((await sam.request.post('/api/process', { data: { mediaId: bad.id } })).ok()).toBe(true);
	await makeCrate(world, sam, 'Belters', [...READY, 'believin']);
	const cantAdd = sam.locator(SHEET).getByRole('button', { name: en.song.cantAdd });
	await expect(async () => {
		await sam.goto(`/song/${bad.id}`);
		await expect(cantAdd).toBeVisible({ timeout: 2_000 });
	}).toPass({ timeout: 60_000 });
	await expectScreen(sam, 'G-10');
	await expect(cantAdd).toBeDisabled();
	// DL-OWN-20: the plate says why, and the disabled button is described by its title.
	const plate = sam.locator(`${SHEET} [data-plate="cant"]`);
	await expect(plate).toContainText(en.song.cant.title);
	await expect(plate).toContainText(en.song.cant.body);
	await expect(cantAdd).toHaveAccessibleDescription(en.song.cant.title);
	// Three ready songs in its place, each with its own Add.
	const alts = sam.locator(`${SHEET} .rows [data-song-card]`);
	await expect(alts).toHaveCount(3);
	for (const t of titles) await expect(sam.locator(`${SHEET} .rows`)).toContainText(t);
	await alts.filter({ hasText: titles[0]! }).getByRole('button', { name: /^Add / }).click();
	await expect(toast(sam).getByText(added(titles[0]!))).toBeVisible({ timeout: 10_000 });
	await failing.stop();
});

test('flow 02, offline: the shelves stay, and Add waits on the phone until the connection is back', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam, titles } = await discover(world, { busy: true });
	// The room first: dropped before its snapshot, the phone can't keep an Add, and says Reconnecting instead.
	await expect(sam.locator('[data-region="nowbar"] .nbwait')).toHaveCount(0, { timeout: 15_000 });
	await sam.context().setOffline(true);
	await expect(sam.locator('[data-region="conn-banner"]')).toContainText('Reconnecting…', { timeout: 6_000 });
	await expect(sam.locator(`${SHELF} [data-song-card="tile"]`)).toHaveCount(3);
	const card = sam.locator(`${SHELF} [data-song-card="tile"]`, { hasText: titles[0]! });
	await card.getByRole('button', { name: /^Add / }).click();
	await expect(toast(sam).getByText(en.line.offlineMine)).toBeVisible();
	await sam.context().setOffline(false);
	await expect(card.getByRole('button', { name: /is in your songs$/ })).toBeVisible({ timeout: 15_000 });
	await worker.stop();
});
