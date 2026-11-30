// P17 — SONGS' READY SHELF (once /library, the browse page; a chip on Songs since #1475).
//
// THE ONE CLAIM THAT NEEDS A BROWSER. `browseLibrary` and its facets are pure and covered exhaustively by
// tests/unit/lib/library-browse.test.ts — filtering, folding, facet ranking, the stranding rule, every sort.
// None of that is re-asserted here. What a unit test CANNOT see is whether the shelf renders at all (a Svelte 5
// template error is invisible to svelte-check and to `bun run build`), whether Songs' chips and box reach it, and
// whether its failure arm is the one that shows. That is this spec's whole subject.
//
// ONE READY SONG: a ready song means a stem separation, ~60s of worker, and one is enough to see the rows.
//
// THE DEMO FIXTURE CARRIES NO ARTIST AND NO TAGS, so the facet chip rows do not render against it: they are asserted
// ABSENT here, and their logic lives in the unit suite where a fixture can carry an artist.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { pickShelf } from '../../world/actors';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import type { World } from '../../world/fixtures';
import type { Page } from '@playwright/test';
import type { Media } from '$lib/contract';

interface SearchBody {
	ready: Media[];
	processing: Media[];
	results: Media[];
}

/** Process one seeded local song all the way to ready, and hand back the row with the worker that made it. */
async function oneReadySong(world: World, phone: Page): Promise<{ row: Media; worker: FakeWorker }> {
	const worker = await startFakeWorker(world);
	const track = await world.awaitDemoTrack();
	const search = async () =>
		(await phone.request.get(`/api/search?q=${encodeURIComponent(track.title)}`).then((r) => r.json())) as SearchBody;

	const found = await search();
	const row = [...found.ready, ...found.processing, ...found.results].find((x) => x.source === 'local');
	if (!row) throw new Error(`no local song matching "${track.title}" — the demo fixture did not index`);

	if (!found.ready.some((r) => r.id === row.id)) {
		const res = await phone.request.post('/api/process', { data: { mediaId: row.id } });
		if (!res.ok()) throw new Error(`/api/process refused "${track.title}": ${res.status()} ${await res.text()}`);
		await expect
			.poll(async () => (await search()).ready.some((r) => r.id === row.id && !!r.instrumentalRef), {
				timeout: 90_000,
				message: `"${row.title}" never reached ready with an instrumental ref — the shelf has no subject`
			})
			.toBe(true);
	}
	return { row, worker };
}

test('Songs opens on its Ready shelf; typing searches instead, and clearing brings the shelf back', async ({
	world
}) => {
	const phone = await world.openPhone('Libby');
	const { row, worker } = await oneReadySong(world, phone);
	try {
		await phone.goto(world.baseURL);

		// The shelf RENDERS under the pressed Ready chip — the assertion a unit test cannot make.
		await expect(phone.locator(SEL.shelfChip).filter({ hasText: 'Ready' })).toHaveAttribute('aria-pressed', 'true');
		await expect(phone.locator(`.shelf ${SEL.songRow}`)).toHaveCount(1);
		await expect(phone.locator(`.shelf ${SEL.songTitle}`).first()).toContainText(row.title);
		await expect(phone.locator(SEL.libraryCount)).toHaveText(/1 song/);

		// A ROW BORN READY MOUNTS NO LIVE REGION: the pill is there, and no polite region beside it says it again.
		await expect(phone.locator(`.shelf ${SEL.songRow}`).getByText('Ready', { exact: true })).toHaveCount(1);
		expect(await phone.locator('[role="status"]').allTextContents()).not.toContain('Ready');

		// Typing searches everything: the chips and the shelf step aside for the result groups.
		await phone.locator(SEL.search).fill(row.title.split(/\s+/)[0]!);
		await expect(phone.locator(SEL.shelfChip)).toHaveCount(0);
		await expect(phone.locator('.shelf')).toHaveCount(0);
		await expect(phone.getByRole('heading', { name: 'Ready', exact: true })).toBeVisible();

		// The field's own X lands back on the shelf, Ready still pressed.
		await phone.locator(SEL.clearSearch).click();
		await expect(phone.locator(`.shelf ${SEL.songRow}`)).toHaveCount(1);

		// The demo fixture carries no artist and no tags, so neither chip row has anything to offer. See the header.
		await expect.soft(phone.getByRole('heading', { name: 'Artists' })).toHaveCount(0);
		await expect.soft(phone.getByRole('heading', { name: 'Tags' })).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

test('a song added from the shelf lands in the rotation, and an old /library link lands on Songs', async ({
	world
}) => {
	const phone = await world.openPhone('Libby');
	const { row, worker } = await oneReadySong(world, phone);
	try {
		// From another chip back to Ready: the chips are the way between Songs' lists.
		await phone.goto(world.baseURL);
		await pickShelf(phone, 'Your songs');
		await expect(phone.locator('.shelf')).toHaveCount(0);
		await pickShelf(phone, 'Ready');

		// Adding queues the song and does NOT navigate: picking two in a row is the normal case.
		await phone.locator(`.shelf ${SEL.addTurn}`).first().click();
		await expect(phone).toHaveURL(/\/$/);

		// QUEUED **OR** NOW PLAYING, read after a full load so the claim is the SERVER's queue: the room was idle, so
		// the only entry can go straight to the stage.
		await phone.goto(`${world.baseURL}/queue`);
		await expect
			.poll(
				async () =>
					(await phone.locator(SEL.queueTitle).allTextContents())
						.concat(await phone.locator(SEL.npStripTitle).allTextContents())
						.some((t) => t.includes(row.title)),
				{ message: `"${row.title}" reached neither the queue nor the now-playing strip` }
			)
			.toBe(true);

		// The Library tab is Songs' Ready chip now: an old link or bookmark lands there.
		await phone.goto(`${world.baseURL}/library`);
		await expect(phone).toHaveURL(/\/$/);
		await expect(phone.locator(`.shelf ${SEL.songRow}`)).toHaveCount(1);
	} finally {
		await worker.stop();
	}
});

/*
 * A DROPPED /api/library REQUEST MUST NOT READ AS AN EMPTY LIBRARY: one aborted request used to render "No karaoke
 * tracks yet" over a 135-song library, and nothing re-asked. NO READY SONG NEEDED: the claim is which ARM renders.
 * The abort is installed after the join, then Songs is entered by a fresh document load — `connect()` runs again
 * there and that attempt is the one that fails.
 */
test('a failed library fetch says so, with a retry — never "No karaoke tracks yet"', async ({ world }) => {
	const phone = await world.openPhone('Libby');

	// ONE handler with a flag rather than route-then-unroute, so the counter keeps counting after the block is lifted.
	let attempts = 0;
	let block = true;
	await phone.route('**/api/library*', (r) => {
		attempts++;
		return block ? r.abort('failed') : r.continue();
	});
	await phone.goto(world.baseURL);

	// THE FAILURE ARM, and the empty-library copy absent — the two are mutually exclusive arms.
	await expect(phone.locator('.shelf [data-slot="empty-description"]')).toHaveText(
		"Couldn't reach the server — your library didn't load."
	);
	await expect(phone.locator('.shelf [data-slot="empty-title"]')).toHaveCount(0);
	await expect(phone.getByRole('button', { name: 'Try again' })).toBeVisible();
	expect(attempts, 'the route under test is the one being aborted').toBeGreaterThan(0);

	// THE RETRY REALLY RE-ASKS, and this core has nothing processed, so the shelf settles on the genuinely-empty arm.
	const before = attempts;
	block = false;
	await phone.getByRole('button', { name: 'Try again' }).click();
	await expect(phone.locator('.shelf [data-slot="empty-title"]')).toHaveText('No karaoke tracks yet');
	expect(attempts, 'Try again must issue a request, not just clear the flag').toBeGreaterThan(before);
});
