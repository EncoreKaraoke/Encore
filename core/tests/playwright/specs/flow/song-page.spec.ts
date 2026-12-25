// ENC-NGSR-003 (search.md `song`): on a phone a Search result pushes the Song page in Search, with the tab bar and
// mini-player still there. Sam has two songs made and Zed and Yan in the line, so an Add would be 3rd. The fake
// worker's profile measures G3–G4 (p05 55, p95 67), so the page has its Range row (NEW-02, #5935).
import type { Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';

const PAGE = '[data-region="push-page"]';
const READY = '[data-group="ready"]';
const TITLE = 'livin-on-a-prayer';
// Zed's turn may have started by then, so the place is 2nd or 3rd.
const YOUD_BE = /^You'd be (2nd|3rd)/;

async function room(world: World, w = 390, h = 844): Promise<{ worker: FakeWorker; sam: Page }> {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer']) await readySong(world, sam, q);
	for (const who of ['Zed', 'Yan']) await queueReady(await world.openPhone(who), 'caroline');
	await sam.emulateMedia({ reducedMotion: 'reduce' });
	await sam.setViewportSize({ width: w, height: h });
	await sam.goto('/search?q=prayer');
	await expectScreen(sam, 'G-06');
	// The results are ENC-NGSR-002's song rows, the canvas's below too.
	await sam
		.locator(READY)
		.locator('[data-song-row]', { hasText: TITLE })
		.locator('button.open')
		.click({ timeout: 15_000 });
	await expect(sam).toHaveURL(/\/search\/song\/[^/?]+$/);
	await expect(sam.locator(PAGE).getByRole('heading', { level: 1 })).toHaveText(TITLE);
	return { worker, sam };
}

test('AT-SR-07: a result pushes the Song page in Search: Add to the line, its place, Range and the rows', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam } = await room(world);
	const p = sam.locator(PAGE);
	await expect(p.getByText(YOUD_BE)).toBeVisible({ timeout: 10_000 });
	await expect(p.getByRole('button', { name: en.search.row.add })).toBeVisible();
	await expect(p.getByRole('button', { name: en.turn.sound.rangeAria('G3', 'G4') })).toBeVisible();
	// Go to the artist is there for a song with one; the seeded demo tracks may have none.
	const artist = (await p.locator('.head p').count()) ? await p.locator('.head p').innerText() : '';
	await expect(p.locator('[data-region="song-page-actions"] button')).toHaveText([
		en.turn.yours.save,
		en.duet.who.label,
		...(artist ? [en.song.page.artist(artist)] : []),
		en.song.page.report
	]);
	// The tab bar stays, Search lit (ENC-NGSH-001's own tab), and no sheet is open.
	await expect(sam.locator('[data-region="nav"] a[aria-current="page"]')).toHaveText(en.nav.search);
	await expect(sam.locator('[data-region="song-sheet"]')).toHaveCount(0);
	await p.getByRole('button', { name: en.search.row.add }).click();
	await expect(toast(sam).getByText(new RegExp(`^Added ${TITLE}\\.`))).toBeVisible({ timeout: 10_000 });
	await expect(p.getByRole('button', { name: en.song.seeLine })).toBeVisible({ timeout: 10_000 });
	await sam.getByRole('button', { name: en.nav.back }).click();
	await expect(sam).toHaveURL(/\/search\?q=prayer$/);
	await worker.stop();
});

test('AT-SR-08: Report a problem posts the report and comes back to the Song page', async ({ world }) => {
	test.setTimeout(180_000);
	const { worker, sam } = await room(world);
	const url = sam.url();
	await sam.locator(PAGE).getByRole('button', { name: en.song.page.report }).click();
	const sheet = sam.locator('[data-region="report-sheet"]');
	await expect(sheet).toBeVisible();
	await sheet.getByRole('radio', { name: en.song.report.reason.words }).click();
	const posted = sam.waitForRequest(
		(r) => r.method() === 'POST' && /\/api\/songs\/[^/]+\/lyrics-report$/.test(r.url())
	);
	await sheet.getByRole('button', { name: en.song.report.send }).click();
	await posted;
	await sheet.getByRole('button', { name: en.room.addScreen.done }).click();
	await expect(sheet).toHaveCount(0);
	expect(sam.url()).toBe(url);
	await expect(sam.locator(PAGE).getByRole('heading', { level: 1 })).toHaveText(TITLE);
	await worker.stop();
});

test('AT-SR-09: Save to a playlist and Sing it with someone push their pages, and Back returns to the Song page', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam } = await room(world);
	const url = sam.url();
	const back = async () => {
		await sam.getByRole('button', { name: en.nav.back }).click();
		await expect(sam).toHaveURL(url);
		await expect(sam.locator(PAGE).getByRole('heading', { level: 1 })).toHaveText(TITLE);
	};
	await sam.locator(PAGE).getByRole('button', { name: en.turn.yours.save }).click();
	await expect(sam).toHaveURL(`${url}/save`);
	await expect(sam.locator('[data-region="save-page"]')).toBeVisible();
	await expect(sam.getByRole('dialog')).toHaveCount(0);
	await back();
	await sam.locator(PAGE).getByRole('button', { name: en.duet.who.label }).click();
	await expect(sam).toHaveURL(`${url}/duet`);
	await expect(sam.locator('[data-region="duet-page"]')).toBeVisible();
	await expect(sam.locator('[data-region="duet-sheet"]')).toHaveCount(0);
	await back();
	// A cold load has no history, so Back goes up to the song's page.
	for (const leaf of ['save', 'duet']) {
		await sam.goto(`${url}/${leaf}`);
		await expect(sam.locator(`[data-region="${leaf}-page"]`)).toBeVisible();
		await back();
	}
	await worker.stop();
});

test('ENC-NGSR-003: the canvas keeps the Song sheet from Search', async ({ world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	await readySong(world, sam, 'prayer');
	await sam.setViewportSize({ width: 1280, height: 800 });
	await sam.goto('/search?q=prayer');
	await sam
		.locator(READY)
		.locator('[data-song-row]', { hasText: TITLE })
		.locator('button.open')
		.click({ timeout: 15_000 });
	await expect(sam.locator('[data-region="song-sheet"]')).toBeVisible();
	await expect(sam.locator(PAGE)).toHaveCount(0);
	await worker.stop();
});

// Committed baselines, checked against search.md's `song` shots (390 and 360) in the PR that adds them.
for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`ENC-NGSR-003: the Song page at ${w}`, async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, sam } = await room(world, w, h);
		await expect(sam.locator(PAGE).getByText(YOUD_BE)).toBeVisible({ timeout: 10_000 });
		// The Now bar's handle moves with the room; the page under it is what is shot.
		await sam.addStyleTag({ content: '[data-region="nowbar"]{visibility:hidden!important}' });
		// The place line's minutes follow the room's clock, and the art's colour the song's id, new each run.
		await expect(sam).toHaveScreenshot(`song-page-${w}.png`, {
			fullPage: true,
			animations: 'disabled',
			mask: [sam.locator(`${PAGE} .when`), sam.locator(`${PAGE} .art`)]
		});
		await worker.stop();
	});
