// A SING THAT CANNOT REACH THE SERVER IS NEVER A DEAD END (#1077). Sing on an unmade song sends /api/process first
// and books the turn only if it started (src/lib/process-and-queue.ts), so a failed POST must leave the guest
// exactly where they were, told why, with Sing still there as the Try again. Three ways the POST fails:
//   1. the phone is offline before the tap;
//   2. the phone drops off the network while the POST is out (held, then the network goes and it is aborted);
//   3. the server answers 500 with no reason of its own.
// At each step this reads what Maya sees (the toast, her row, the dock's "Reconnecting…") and what Theo sees on
// /queue (no turn nothing is making), then recovers and taps Sing again, which must book a turn being made.
import { test, expect } from '../../world/fixtures';
import type { World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { goOffline, openBrowseFromHome, openQueue } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Locator, Page } from '@playwright/test';

const CAPS = ['fetch:ytdlp', 'stems', 'align'];
const OFFLINE_SAYS = "Couldn't reach the server — that song didn't start.";
const SERVER_ERROR_SAYS = "Couldn't start that song.";
const SONG = /caroline/i;

/** Maya's Caroline row, whatever state it is in. */
const songRow = (maya: Page): Locator => maya.locator(SEL.songRow).filter({ hasText: SONG }).first();
const toast = (p: Page, text: string): Locator => p.locator('[data-sonner-toast]', { hasText: text });

/** Theo on /queue, Maya on the Sing tab with Caroline's Sing row up. Searched ONLINE: offline, the search fails too. */
async function setUp(world: World): Promise<{ theo: Page; maya: Page; sing: Locator }> {
	await world.awaitDemoTrack('caroline');
	const theo = await world.openPhone('Theo');
	await theo.goto('/queue');
	await openQueue(theo);
	const maya = await world.openPhone('Maya');
	/* A PHONE THAT HAS THE APP: the service worker installed, then a second load it controls. The toaster is a lazy
	   chunk (#1394), so on a first visit before the precache lands an offline phone cannot fetch it and the failure
	   toast waits until it is back online. That is #1394's own case (toast-lazy.spec.ts); this file asks what a guest
	   who has opened Encore before sees. The reload is what makes it deterministic: `clients.claim()` alone missed
	   the first page in about one run in six, leaving it uncontrolled with the worker active. */
	await maya.goto('/');
	await maya.evaluate(() => navigator.serviceWorker.ready.then(() => true));
	await maya.reload();
	await expect
		.poll(() => maya.evaluate(() => !!navigator.serviceWorker?.controller), {
			timeout: 10_000,
			message: 'the service worker did not control the phone after a reload'
		})
		.toBe(true);
	await openBrowseFromHome(maya);
	await maya.locator(SEL.search).fill('sweet caroline');
	const sing = songRow(maya).locator(SEL.singAction);
	await expect(sing, 'no Sing on an unmade Caroline before the failure').toBeVisible({ timeout: 20_000 });
	return { theo, maya, sing };
}

/** What a failed Sing must leave: the reason said, Sing back on the row (not a bar cooking forever), no turn on
 *  any phone. */
async function expectNoDeadEnd(theo: Page, maya: Page, says: string): Promise<void> {
	await expect(toast(maya, says), `the failed Sing never said "${says}"`).toBeVisible({ timeout: 10_000 });
	await expect(
		songRow(maya).locator(SEL.singAction),
		'Sing did not come back after the failure: the guest has no Try again'
	).toBeVisible();
	await expect(songRow(maya), 'the row still reads as being made after a Sing that never started').not.toContainText(
		'Making karaoke'
	);
	// Long enough for an add to have reached Theo, which takes tens of ms here.
	await theo.waitForTimeout(1_500);
	await expect(
		theo.locator(SEL.queueRow).filter({ hasText: SONG }),
		'a failed Sing booked a turn nothing is making'
	).toHaveCount(0);
}

/** The Try again: Sing once more, which must start the making and book the turn on every phone. */
async function expectTryAgainWorks(theo: Page, maya: Page, sing: Locator): Promise<void> {
	await sing.click();
	await expect(songRow(maya), 'Try again did not start the making on the tapping phone').toContainText(
		'Making karaoke',
		{ timeout: 10_000 }
	);
	await expect(
		theo.locator(SEL.processing).filter({ hasText: SONG }),
		'Try again never booked a turn being made on the other phone'
	).toContainText('Making karaoke', { timeout: 10_000 });
	await expect(maya.locator('[data-sonner-toast]', { hasText: "Couldn't" }), 'Try again raised a failure').toHaveCount(
		0,
		{ timeout: 10_000 }
	);
}

/** Back online, and the dock has stopped saying "Reconnecting…": the socket is up again. */
async function comeBack(maya: Page): Promise<void> {
	await maya.context().setOffline(false);
	await expect(maya.locator(SEL.npStripOffline), 'the phone never reconnected').toHaveCount(0, { timeout: 30_000 });
}

test.describe(() => {
	let worker: Awaited<ReturnType<typeof startFakeWorker>> | undefined;
	test.beforeEach(async ({ world }) => {
		// Slow, so the retried song is still "Making karaoke" when it is read.
		worker = await startFakeWorker(world, { slowMs: 20_000, capabilities: CAPS });
	});
	test.afterEach(async () => {
		await worker?.stop();
	});

	test('offline before the tap: told it was the connection, no turn, and Sing works once back', async ({ world }) => {
		test.setTimeout(120_000);
		const { theo, maya, sing } = await setUp(world);
		await goOffline(maya);
		await expect(maya.locator(SEL.npStripOffline), 'the dock never said it lost the room').toBeVisible({
			timeout: 10_000
		});
		await sing.click();
		await expectNoDeadEnd(theo, maya, OFFLINE_SAYS);
		await comeBack(maya);
		await expectTryAgainWorks(theo, maya, sing);
	});

	test('the network drops while the Sing is out: same truth, no turn, and Sing works once back', async ({ world }) => {
		test.setTimeout(120_000);
		const { theo, maya, sing } = await setUp(world);
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		let asked = 0;
		await maya.route('**/api/process', async (r) => {
			asked++;
			await held;
			await r.abort('internetdisconnected');
		});
		await sing.click();
		// MID-SING: the row is cooking on the optimistic mark while the POST is out.
		await expect(songRow(maya), 'the tap never marked the row as being made').toContainText('Making karaoke', {
			timeout: 5_000
		});
		expect(asked, 'the Sing tap never sent /api/process').toBe(1);
		await goOffline(maya);
		release();
		await expectNoDeadEnd(theo, maya, OFFLINE_SAYS);
		await maya.unroute('**/api/process');
		await comeBack(maya);
		await expectTryAgainWorks(theo, maya, sing);
	});

	test('the server fails the Sing: said in plain words, no turn, and Sing works once it answers', async ({ world }) => {
		test.setTimeout(120_000);
		const { theo, maya, sing } = await setUp(world);
		await maya.route('**/api/process', (r) => r.fulfill({ status: 500, body: 'Internal Error' }));
		await sing.click();
		await expectNoDeadEnd(theo, maya, SERVER_ERROR_SAYS);
		await maya.unroute('**/api/process');
		await expectTryAgainWorks(theo, maya, sing);
	});
});
