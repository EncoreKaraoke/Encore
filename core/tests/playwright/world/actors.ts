// The phone's post-join steps, in ONE place, so a move of the phone's information architecture costs this
// file and nothing else. Selectors come from the contract — see docs/E2E.md#shared-helpers.
//
// A locator waits for itself and returns immediately when the thing is already present, so no helper needs an
// "already there?" probe, and every step names the selector it is waiting on in its own failure. The ordering
// and the geometry are deliberate: those encode how the phone actually behaves.
import { expect, type Page } from '@playwright/test';
import { SEL } from './selectors';
import type { World } from './fixtures';

/** The suite's own `expect.timeout` (playwright.config.ts), so a helper's ceiling and an assertion's agree. */
const DEFAULT_TIMEOUT = 15_000;

export interface StepOptions {
	timeout?: number;
}

// Pages a helper took to /queue, the one place `openBrowseFromHome` may bring a phone back from.
const leftForQueue = new WeakSet<Page>();

/**
 * From the JOINED phone, reach G-06's song search at `/search`, as a guest does from Discover's field. Idempotent:
 * called on `/search` it returns as soon as the field resolves. A phone a helper left on the old `/queue` goes home
 * first, by its header's arrow.
 */
export async function openBrowseFromHome(page: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	const path = () => new URL(page.url()).pathname;
	if (path() === '/queue' && leftForQueue.has(page)) {
		leftForQueue.delete(page);
		await backToSongs(page, { timeout });
	}
	// The turn moment holds the phone (G-24's after-song screen): its own way on goes to Discover.
	if (path() === '/turn') {
		const next = page.locator('a, button').filter({ hasText: 'Pick your next song' }).first();
		// Mid-song, Singing's own Search (#2966).
		const find = page.locator('[data-turn-screen="singing"] [data-region="turn-search"]');
		if (await next.isVisible()) {
			await next.click({ timeout });
			await page.waitForURL((url) => url.pathname === '/', { timeout });
		} else if (await find.isVisible()) {
			await find.click({ timeout });
			await page.waitForURL((url) => url.pathname === '/search', { timeout });
		}
	}
	if (path() !== '/search') {
		// Discover's field is a door, a link to `/search`. From any other page, the same trip by URL.
		if (path() === '/') await page.locator(SEL.searchDoor).first().click({ timeout });
		else await page.goto('/search');
		await page.waitForURL((url) => url.pathname === '/search', { timeout });
	}
	await page.locator(SEL.search).first().waitFor({ state: 'attached', timeout });
}

/**
 * Reach the LIVE CONTROLS — the guiding track, the vocal range, the key row, the clock. This replaces
 * `openNowPlaying`, which pulled a multi-snap sheet to its raised point and then measured its resting height
 * against `--dock-h` to decide whether it had got there. All of that is gone: the controls are a card at the
 * top of /queue, so "open" is a ROUTE and the question is answered by a locator rather than by geometry.
 *
 * IDEMPOTENT, like its predecessor — called from /queue it returns as soon as the card resolves.
 *
 * THE STRIP'S LINK IS PREFERRED over a bare navigation, because that is the trip a guest actually makes and it
 * exercises the one affordance the strip offers besides the transport. But the strip renders only when
 * `hasSong || canStart`, so on a drained room there is nothing to click and the fallback is the real path too:
 * the Queue tab in the dock. Either way the wait is on the card, not on the URL.
 */
export async function openQueue(page: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	// From the new screens (Discover, Search) too, where there is no dock: the link below is the same trip.
	// The Queue sheet (#1475) left open by `transportTap` covers the page: close it, so the page is what is reached.
	if ((await page.locator(SEL.queueSheet).count()) > 0) {
		await page.keyboard.press('Escape');
		await page.locator(SEL.queueSheet).waitFor({ state: 'detached', timeout });
	}
	if (new URL(page.url()).pathname !== '/queue') {
		// A tap on the now-line opens the Queue sheet now (#1558), not the /queue page it still links to. So a link of
		// our own, which the app's router takes as a client-side navigation: no reload, so a spec's in-page state lives.
		await page.evaluate(() => {
			const a = Object.assign(document.createElement('a'), { href: '/queue' });
			document.body.append(a);
			a.click();
			a.remove();
		});
		await page.waitForURL((url) => url.pathname === '/queue', { timeout });
	}
	leftForQueue.add(page);
	// THE ROUTE'S OWN HEADING, not `SEL.queueNowCard`. The card is what most callers came for, but its absence
	// is LEGITIMATE — it renders only with a current entry — so waiting on it would make a drained room burn the
	// whole timeout before agreeing. The heading is unconditional, which makes it the "this route has painted"
	// signal; a caller whose subject is the card asserts on it with a locator that auto-waits anyway.
	await page.locator(SEL.pageHeading).first().waitFor({ state: 'attached', timeout });
}

/** From /queue back to Songs by the header's arrow (no tab bar since #1475), closing the sheet first. */
export async function backToSongs(page: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	if ((await page.locator(SEL.queueSheet).count()) > 0) {
		await page.keyboard.press('Escape');
		await page.locator(SEL.queueSheet).waitFor({ state: 'detached', timeout });
	}
	await page.locator(SEL.backToSongs).first().click({ timeout });
	await page.waitForURL((url) => url.pathname === '/', { timeout });
}

/** Open the Queue sheet from the dock's grab handle (#1475), going to the Queue tab first: the switched pages have the
 *  Now bar instead, and the old dock is left on /queue only (#2821). */
export async function openSheet(page: Page): Promise<void> {
	const key = page.locator(SEL.sheetKey);
	if (!(await key.count())) await openQueue(page);
	if ((await key.getAttribute('aria-expanded')) !== 'true') await key.click();
	await page.locator(SEL.queueSheet).waitFor({ state: 'visible' });
}

/** Skip, restart or play/pause, from /queue, so a spec that needs the phone back on another tab navigates there
 *  itself. ON YOUR OWN SONG the keys are in your card there (#1558), Restart with them, and the sheet stays shut.
 *  Otherwise they are the Queue sheet's head (Pause and Skip; Restart is the singer's), so the sheet opens over it. */
export async function transportTap(page: Page, key: 'skip' | 'restart' | 'playPause'): Promise<void> {
	await openQueue(page);
	const card = page.locator(`main ${SEL.queueMyCard}.up [aria-label="Playback"]`);
	const inCard = (await card.count()) > 0;
	// A sheet left open over /queue covers your card: shut it (its head has no Restart, and the card has every key).
	if (inCard && (await page.locator(SEL.queueSheet).count()) > 0) {
		await page.keyboard.press('Escape');
		await page.locator(SEL.queueSheet).waitFor({ state: 'detached' });
	}
	if (!inCard && (key !== 'playPause' || (await page.locator(SEL.npStripPlay).count()) === 0)) await openSheet(page);
	const scope = inCard ? card : page.locator(SEL.queueSheet);
	const button =
		key === 'playPause'
			? inCard
				? card.getByRole('button', { name: /^(Pause|Play)$/ })
				: page.locator(SEL.npPlayPause)
			: scope.getByRole(SEL[key].role, { name: SEL[key].name, exact: false });
	await button.first().click();
}

/**
 * From `/search` (or any page) back HOME, Discover at `/`. From `/search` by its own Back, which goes back when the
 * phone came from Discover and replaces the entry with home otherwise (G-06 §6); from anywhere else, by URL.
 */
export async function returnHomeFromBrowse(page: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	const path = new URL(page.url()).pathname;
	// Search's own Back when a tap reaches it; else by URL (this singer's turn screen covers the page while their
	// song starts, with the URL unchanged).
	const tapped =
		path === '/search' &&
		(await page
			.locator(SEL.searchBack)
			.first()
			.click({ timeout: 3_000 })
			.then(() => true)
			.catch(() => false));
	if (!tapped && path !== '/') await page.goto('/');
	await page.waitForURL((url) => url.pathname === '/', { timeout });
	// …then Discover itself, so a spec that continues reads the page rather than racing the paint.
	await page.locator(SEL.discover).first().waitFor({ state: 'attached', timeout });
}

/**
 * "Am I joined yet?" — a PREDICATE over a locator. A predicate rather than an assertion because the callers that need it are
 * watching a condition COME BACK (a reconnect, a reload) and want to poll it themselves:
 *
 *     await expect.poll(() => isJoined(phone), { timeout: 20_000 }).toBe(true);
 *
 * Use this rather than the search box, which only says which screen the guest is on.
 *
 * Never throws: a reload in flight destroys the execution context, and an exception there would end the poll
 * that was waiting for exactly that reload to finish.
 */
export async function isJoined(page: Page): Promise<boolean> {
	try {
		// Home is Discover, which only a joined phone is served (AR-31 sends anyone else to `/join`).
		if (new URL(page.url()).pathname !== '/') return false;
		return (await page.locator(SEL.discover).count()) > 0;
	} catch {
		return false;
	}
}

/** Process a demo track through the (fake) worker and wait until the library calls it ready. Returns its title. */
export async function readySong(world: Pick<World, 'awaitDemoTrack'>, phone: Page, query: string): Promise<string> {
	const track = await world.awaitDemoTrack(query);
	const res = await phone.request.post('/api/process', { data: { mediaId: track.id } });
	if (!res.ok()) throw new Error(`/api/process refused "${track.title}": ${res.status()}`);
	await expect
		.poll(
			async () => {
				const body = (await phone.request.get('/api/library').then((r) => r.json())) as {
					library: { id: string; instrumentalRef?: string | null }[];
				};
				return body.library.some((m) => m.id === track.id && !!m.instrumentalRef);
			},
			{ timeout: 60_000, message: `"${track.title}" never reached ready` }
		)
		.toBe(true);
	return track.title;
}

/**
 * From the joined phone, take a turn on a song through G-06's search and the card's Add (C2): a ready song, or one
 * still to be made, which the same Add queues and starts making (D-04). Then wait for
 * the phone's own acknowledgement rather than returning on the click: the Add turns to its "Added" pill (`done`,
 * then `mine` once the song is in your songs).
 *
 * THE CARD IS THE ONE MATCHING THE QUERY, never `.first()` of the results: on a second call the previous answer is
 * still on screen when the box is filled, so the first card was the LAST song again — and its "Added" pill then
 * passed the acknowledgement below for a turn nobody asked for.
 *
 * THE PHONE CAN BE TAKEN AWAY MID-STEP: this singer's song starting sends it to `/turn` (You're up, then the
 * after-song screen), so each try reopens the search when it isn't on it. Only an `add` or `prep` Add is pressed: a
 * song this phone already queued reads `mine`, so a try after a press that landed acknowledges and adds nothing.
 */
export async function queueReady(phone: Page, query: string, songId?: string): Promise<void> {
	// `songId` when the query matches more than one song (two copies of one song: Same song?).
	const card = songId
		? phone.locator(`[data-region="search-results"] ${SEL.songCard}[data-song-id="${songId}"]`)
		: phone.locator(`[data-region="search-results"] ${SEL.songCard}`, { hasText: new RegExp(query, 'i') });
	const add = card.locator('> button[data-kind]').first();
	const acknowledged = async () => ['done', 'mine'].includes((await add.getAttribute('data-kind')) ?? '');
	await expect(async () => {
		// Bounded: a song starting under this try takes the phone to /turn, and an unbounded fill would wait out the retries.
		const field = phone.locator(SEL.search);
		if (new URL(phone.url()).pathname !== '/search') {
			await openBrowseFromHome(phone);
			await field.fill(query, { timeout: 5_000 });
		} else if ((await field.inputValue({ timeout: 5_000 })) !== query) await field.fill(query, { timeout: 5_000 });
		// A press that took focus but never clicked (#1697) is pressed again; one that landed reads Added.
		if (!(await acknowledged())) await add.click({ timeout: 5_000 });
		await expect.poll(acknowledged, { timeout: 2_000 }).toBe(true);
	}, `the phone never acknowledged the turn on "${query}": its card's Add never said Added`).toPass({
		timeout: 30_000
	});
}

/** Queue a READY song and wait until it has started, so the server counts this singer as having sung (Keep me
 *  needs that). Another turn ahead of it ends on its own; the fake worker's songs are 8 s. */
export async function singOnce(phone: Page, query: string): Promise<void> {
	await queueReady(phone, query);
	await expect
		.poll(
			async () =>
				((await phone.request.get('/api/me').then((r) => r.json())) as { singer?: { lastSungAt?: number | null } })
					.singer?.lastSungAt ?? null,
			{
				timeout: 60_000,
				message: `"${query}" never started for this singer`
			}
		)
		.not.toBeNull();
}

/** Take a phone offline. A Chromium that already reports offline fires no `offline` event, so the app's drop cue
 *  waits out its heartbeat instead: fail on the environment, not on the cue. See docs/E2E.md#running-in-docker. */
export async function goOffline(page: Page): Promise<void> {
	expect(
		await page.evaluate(() => navigator.onLine),
		'Chromium already reports offline; docker --network none? Use --network encore-hermetic'
	).toBe(true);
	await page.context().setOffline(true);
}
