// ENC-QA-010, flow 03 (flows/03-search.md, 05 §4.3 QA-10): search for a known song, on a real build, one test per
// branch of the flow's diagram, each step on the screen it names (G-05, G-06, G-10) with that screen's copy, on a 390
// phone. The diagram's words predate the screen specs; the copy asserted is the screens' (en.ts).
// shortcut: the diagram's "Pick a version" step has no screen yet (one copy per song; the host's Same song? merges
// copies), so a row's tap is always the Song page (ENC-NGSR-003; G-10's sheet on the canvas); and the add toast has no "See the line", so the sheet's own
// "See it in the line" is the way to the line. Add both branches here when their screens land.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';

const PHONE = { width: 390, height: 844 };
const s = en.search;
const READY = '[data-group="ready"]';
const SHEET = '[data-region="song-sheet"]';
const field = (page: Page) => page.getByRole('searchbox', { name: s.placeholder });
// ENC-NGRM-001: the Room tab has no search door; the Search tab is the way in.
const door = (page: Page) => page.locator('[data-region="nav"]').getByRole('link', { name: en.nav.search });
/** A ready result, on a phone a flat row (ENC-NGSR-002). */
const readyRow = (page: Page, title: string) => page.locator(READY).locator('[data-song-row]', { hasText: title });
/** A flat row's Add shows only under the keyboard (a swipe is the pointer's), so it is pressed from there. */
const addFrom = (row: ReturnType<Page['locator']>) => row.getByRole('button', { name: /^Add / }).press('Enter');
const placed = (title: string) => new RegExp(`^Added ${title}\\. You're \\d+(st|nd|rd|th), about \\d+ min\\.$`);

/** Sam joined, three songs made, Zed and Yan singing first (so an Add waits in the line with a place), and Sam on
 *  Discover; `open` taps Search's door. */
async function room(world: World): Promise<{ worker: FakeWorker; sam: Page; open: () => Promise<void> }> {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	for (const [who, q] of [
		['Zed', 'bohemian'],
		['Yan', 'bohemian']
	] as const)
		await queueReady(await world.openPhone(who), q);
	await sam.setViewportSize(PHONE);
	await sam.goto('/');
	await expectScreen(sam, 'G-05');
	const open = async () => {
		await door(sam).click();
		await expectScreen(sam, 'G-06');
		// Focus on arrival is G-06-AT-11's (search.spec.ts); here the field is only seen to be there.
		await expect(field(sam)).toBeEditable();
	};
	return { worker, sam, open };
}

/** A settled search, as the field logs it (D-36): feeds the person's recent searches and the room's tonight. */
const logSearch = async (page: Page, q: string) =>
	expect((await page.request.get(`/api/songs/search?q=${q}&part=library&log=1`)).ok()).toBe(true);

test('flow 03, before typing: never empty, your recent searches and tonight’s; a chip runs its search', async ({
	world,
	browser
}) => {
	test.setTimeout(180_000);
	const { worker, sam, open } = await room(world);
	await logSearch(sam, 'caroline');
	// Tonight's chips are what two people or more searched.
	await logSearch(sam, 'prayer');
	const zoe = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await world.joinAs(zoe, 'Zoe');
	await logSearch(zoe, 'prayer');
	await open();
	const suggest = sam.locator('[data-region="search-suggest"]');
	const recent = suggest.locator('section', { has: sam.getByRole('heading', { name: s.recent }) });
	const tonight = suggest.locator('section', { has: sam.getByRole('heading', { name: s.tonight }) });
	await expect(recent.getByRole('button', { name: 'caroline' })).toBeVisible({ timeout: 10_000 });
	await expect(tonight.getByRole('button', { name: 'prayer' })).toBeVisible();
	await tonight.getByRole('button', { name: 'prayer' }).click();
	await expect(field(sam)).toHaveValue('prayer');
	await expect(readyRow(sam, 'livin-on-a-prayer')).toBeVisible({ timeout: 10_000 });
	await zoe.context().close();
	await worker.stop();
});

test('flow 03, results as you type: Ready tonight, the row’s state, and its big Add says your place', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam, open } = await room(world);
	await open();
	await field(sam).pressSequentially('car', { delay: 250 });
	const row = readyRow(sam, 'sweet-caroline');
	await expect(row).toBeVisible({ timeout: 10_000 });
	// ENC-NGSR-002: on a phone the group's head is the library's count.
	await expect(sam.locator(`${READY} h2`)).toHaveText(s.library(1));
	await addFrom(row);
	await expect(toast(sam).getByText(placed('sweet-caroline'))).toBeVisible({ timeout: 10_000 });
	await worker.stop();
});

test('flow 03, tap the row: the pushed Song page; Add from it; then See it in the line opens the line', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam, open } = await room(world);
	await open();
	await field(sam).pressSequentially('prayer', { delay: 250 });
	const row = readyRow(sam, 'livin-on-a-prayer');
	await row.locator('button.open').click();
	// ENC-NGSR-003: on a phone the row pushes the Song page in Search, which takes G-10's sheet's place.
	const songPage = sam.locator('[data-region="push-page"]');
	await expect(songPage.getByRole('heading', { level: 1, name: 'livin-on-a-prayer' })).toBeVisible();
	await expect(sam.locator(SHEET)).toHaveCount(0);
	await songPage.getByRole('button', { name: s.row.add }).click();
	await expect(toast(sam).getByText(placed('livin-on-a-prayer'))).toBeVisible({ timeout: 10_000 });
	await expect(songPage.getByRole('button', { name: en.song.seeLine })).toBeVisible({ timeout: 10_000 });
	await songPage.getByRole('button', { name: en.song.seeLine }).click();
	// On a phone The line is Now's (ENC-NGBE-090).
	await expect(sam).toHaveURL(/\/now$/);
	await worker.stop();
});

test('flow 03, no match: it says so, suggests the artist and the crates; editing the text finds it', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam, open } = await room(world);
	const made = await sam.request.post('/api/room/crates', { data: { name: 'Belters' } });
	const { id } = ((await made.json()) as { data: { id: string } }).data;
	const songIds = await Promise.all(
		['caroline', 'prayer', 'bohemian'].map(async (q) => (await world.awaitDemoTrack(q)).id)
	);
	expect((await sam.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } })).ok()).toBe(
		true
	);
	await open();
	await field(sam).pressSequentially('zzpop', { delay: 250 });
	const empty = sam.locator('[data-region="search-empty"]');
	await expect(empty).toContainText(s.empty.title('zzpop'), { timeout: 10_000 });
	await expect(empty).toContainText(s.empty.body);
	await expect(empty.getByRole('link', { name: 'Belters' })).toHaveAttribute('href', `/crates/${id}`);
	await field(sam).fill('');
	await field(sam).pressSequentially('boh', { delay: 250 });
	await expect(readyRow(sam, 'bohemian-rhapsody')).toBeVisible({ timeout: 10_000 });
	await expect(empty).toHaveCount(0);
	await worker.stop();
});

test('flow 03, online search fails: one line says so, and the songs here still show and add', async ({ world }) => {
	test.setTimeout(180_000);
	const { worker, sam, open } = await room(world);
	await sam.route('**/api/songs/search?*part=online*', (r) => r.fulfill({ status: 500, body: '{"ok":false}' }));
	await open();
	await field(sam).pressSequentially('car', { delay: 250 });
	await expect(sam.locator('[data-group="online"]')).toContainText(s.onlineError, { timeout: 10_000 });
	await addFrom(readyRow(sam, 'sweet-caroline'));
	await expect(toast(sam).getByText(placed('sweet-caroline'))).toBeVisible({ timeout: 10_000 });
	await worker.stop();
});

test('flow 03, a song the box can’t make: it is listed apart, Can’t make tonight, never hidden', async ({ world }) => {
	test.setTimeout(240_000);
	const { worker, sam, open } = await room(world);
	await worker.stop();
	const failing = await startFakeWorker(world, { fail: 'stems' });
	const bad = await world.awaitDemoTrack('believin');
	expect((await sam.request.post('/api/process', { data: { mediaId: bad.id } })).ok()).toBe(true);
	await open();
	const cant = sam.locator('[data-group="cant"]');
	await expect(async () => {
		await field(sam).fill('');
		await field(sam).pressSequentially('believin', { delay: 200 });
		await expect(cant.locator('li', { hasText: bad.title })).toBeVisible({ timeout: 3_000 });
	}).toPass({ timeout: 60_000 });
	// #4652: the head says it once; its rows carry no Can't make tag.
	await expect(cant.locator('h2')).toHaveText(en.song.tag.cant);
	await expect(cant.locator('li', { hasText: bad.title })).not.toContainText(en.song.tag.cant);
	await failing.stop();
});
