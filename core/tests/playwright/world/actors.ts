// The phone's post-join steps, in ONE place, so a move of the phone's information architecture costs this
// file and nothing else. Selectors come from the contract — see docs/E2E.md#shared-helpers.
//
// A locator waits for itself and returns immediately when the thing is already present, so no helper needs an
// "already there?" probe, and every step names the selector it is waiting on in its own failure. The ordering
// and the geometry are deliberate: those encode how the phone actually behaves.
import { expect, type Page } from '@playwright/test';
import { SEL } from './selectors';
import type { World } from './fixtures';
import { sendPlayerCommand, serverPlayback } from './playback';
import { en } from '$lib/copy/en';

/** The suite's own `expect.timeout` (playwright.config.ts), so a helper's ceiling and an assertion's agree. */
const DEFAULT_TIMEOUT = 15_000;

/** ENC-NGSH-003's You're up banner, over whatever page the phone is on while its turn starts. */
export const UP_BANNER = '[data-region="up-banner"]';

/** Now's block for your turn (ENC-NGNOW-004): its heading carries the state, `data-now-turn`. */
export const NOW_TURN = '[data-region="now-turn"]';
/** Now while you sing: your song's own card leads (now-b-sing). */
export const NOW_SINGING = '[data-region="now-page"] [data-now-card="mine"]';

/**
 * Your turn starting moves no phone (ENC-NGSH-003): the You're up banner shows over the page for 5 s, and its tap
 * opens Now on your turn (rules.md NG-037 rule 6, #5906). For a spec that goes on from there.
 */
export async function openNowFromBanner(phone: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	await phone.locator(UP_BANNER).click({ timeout });
	await phone.waitForURL((u) => u.pathname === '/now', { timeout });
}

/** Now's Start now, on your You're up. */
export async function startFromNow(phone: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	await phone.locator(NOW_TURN).getByRole('button', { name: en.wide.turn.startNow }).click({ timeout });
}

/**
 * While you sing, Now has no lyrics yet (#6264): Back off it, and the mini-player's row opens the Singing sheet with
 * them, as it does from any page.
 */
export async function openLyrics(phone: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	if (new URL(phone.url()).pathname === '/now') await phone.goBack();
	// Search puts focus in its field as it arrives, and the bar hides while a keyboard could be up (C-NOW-03): Enter
	// puts the keyboard down (G-06 §6).
	if (new URL(phone.url()).pathname === '/search') {
		const field = phone.locator(SEL.search);
		await expect(field).toBeFocused({ timeout });
		await field.press('Enter');
	}
	await phone.locator('[data-region="nowbar"] .open').click({ timeout });
	await expect(phone.locator('[data-turn-screen="singing"]')).toBeVisible({ timeout });
}

export interface StepOptions {
	timeout?: number;
}

/**
 * From the JOINED phone, reach G-06's song search at `/search`, as a guest does from Discover's field. Idempotent:
 * called on `/search` it returns as soon as the field resolves.
 */
export async function openBrowseFromHome(page: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	const path = () => new URL(page.url()).pathname;
	// The turn moment holds the phone (G-24's after-song screen): its own way on goes to Discover.
	if (path() === '/turn') {
		const next = page.locator('a, button').filter({ hasText: 'Find a song' }).first();
		// Mid-song, Singing is a sheet over the app (#5495): its ✕ goes back to the page under it.
		const close = page.locator('[data-turn-screen="singing"] [data-region="turn-close"]');
		if (await next.isVisible()) {
			await next.click({ timeout });
			await page.waitForURL((url) => url.pathname === '/', { timeout });
		} else if (await close.isVisible()) {
			await close.click({ timeout });
			await page.waitForURL((url) => url.pathname !== '/turn', { timeout });
		}
	}
	if (path() !== '/search') {
		// From Room, the Search tab (the canvas's top-band field). From any other page, the same trip by URL.
		if (path() === '/') await page.locator(SEL.searchDoor).first().click({ timeout });
		else await page.goto('/search');
		await page.waitForURL((url) => url.pathname === '/search', { timeout });
	}
	await page.locator(SEL.search).first().waitFor({ state: 'attached', timeout });
}

/**
 * Reach the drawer's line (G-20 at `/line`, AR-33): the room's turns, in order. Cold, so a spec reads the page the
 * room serves. The old Queue tab and its sheet went with the old dock.
 */
export async function openLine(page: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	if (new URL(page.url()).pathname !== '/line') await page.goto('/line');
	await page.locator('[data-region="line"]').first().waitFor({ state: 'attached', timeout });
}

/**
 * Skip, restart or play/pause the room's song, as this phone, over the D-05 playback ops. The old dock's keys are
 * gone; the drawer's own transport is H-05's (`room-controls.spec.ts` drives its buttons, toasts and locks), so a
 * spec that only needs the room's song moved sends what those buttons send. Play/pause reads the room first.
 */
export async function transportTap(page: Page, key: 'skip' | 'restart' | 'playPause'): Promise<void> {
	if (key !== 'playPause') return sendPlayerCommand(page, { cmd: key });
	const { state } = await serverPlayback(new URL(page.url()).origin);
	await sendPlayerCommand(page, { cmd: state.isPlaying ? 'pause' : 'play' });
}

/**
 * From `/search` (or any page) back HOME, Room at `/`. From `/search` by the Room tab (ENC-NGSH-001), once the field
 * lets go so the tab bar is back; from anywhere else, or where there is no tab bar (the canvas), by URL.
 */
export async function returnHomeFromBrowse(page: Page, { timeout = DEFAULT_TIMEOUT }: StepOptions = {}): Promise<void> {
	const path = new URL(page.url()).pathname;
	// The Room tab when a tap reaches it; else by URL (this singer's turn screen covers the page while their song
	// starts, with the URL unchanged).
	const tab = page.locator(SEL.roomTab).first();
	const tapped =
		path === '/search' &&
		(await tab.count()) > 0 &&
		(await page
			.locator(SEL.search)
			.first()
			.blur({ timeout: 3_000 })
			.then(() => tab.click({ timeout: 3_000 }))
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
 * song this phone already queued reads `mine`, so a try after a press that landed acknowledges and adds nothing; one
 * that started at once is on stage and reads `add`, so a try that finds the phone at `/turn` after a press is done.
 */
export async function queueReady(phone: Page, query: string, songId?: string): Promise<void> {
	// `songId` when the query matches more than one song (two copies of one song: Same song?).
	// A phone's results are flat rows (ENC-NGSR-002): Add is the row's own button, and a row in the line says so in
	// `data-status`. The canvas's are cards, whose Add says it in `data-kind`.
	const where = '[data-region="search-results"]';
	const card = songId
		? phone.locator(`${where} :is(${SEL.songCard}[data-song-id="${songId}"], [data-song-row="${songId}"])`)
		: phone.locator(`${where} :is(${SEL.songCard}, ${SEL.flatRow})`, { hasText: new RegExp(query, 'i') });
	const add = card.locator('> button[data-kind], button.sra').first();
	// Bounded too: unbounded, a read on a card the phone just left for /turn waits out every retry.
	const acknowledged = async () => {
		const row = await card.first().getAttribute('data-status', { timeout: 5_000 });
		if (row !== null) return row === 'inline';
		return ['done', 'mine'].includes((await add.getAttribute('data-kind', { timeout: 5_000 })) ?? '');
	};
	let pressed = false;
	await expect(async () => {
		// A press that started the song (the phone at /turn, or the You're up banner over the page) put it on stage, where
		// its card reads `add` again, so a second press would queue it twice.
		if (pressed && (new URL(phone.url()).pathname === '/turn' || (await phone.locator(UP_BANNER).isVisible()))) return;
		// Bounded: a song starting under this try takes the phone to /turn, and an unbounded fill would wait out the retries.
		const field = phone.locator(SEL.search);
		if (new URL(phone.url()).pathname !== '/search') {
			await openBrowseFromHome(phone);
			await field.fill(query, { timeout: 5_000 });
		} else if ((await field.inputValue({ timeout: 5_000 })) !== query) await field.fill(query, { timeout: 5_000 });
		// A press that took focus but never clicked (#1697) is pressed again; one that landed reads Added.
		if (!(await acknowledged())) {
			// A flat row's Add shows only under the keyboard (a swipe is the pointer's way), so it is pressed from there.
			if ((await card.first().getAttribute('data-status', { timeout: 5_000 })) !== null)
				await add.press('Enter', { timeout: 5_000 });
			else await add.click({ timeout: 5_000 });
			pressed = true;
		}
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

/** One D-05 line op (`line.add`, `line.remove`, ...) on a new socket from this phone's page, so it rides the phone's
 *  session. Throws on the server's `reject`, naming its code. */
export async function lineOp(phone: Page, op: { op: `line.${string}` } & Record<string, unknown>): Promise<void> {
	const answer = await phone.evaluate(
		(op) =>
			new Promise<{ t: string; code?: string }>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onmessage = (m) => {
					const f = JSON.parse(String(m.data));
					if (f.t === 'snapshot') ws.send(JSON.stringify({ t: 'cmd', opId: crypto.randomUUID(), op }));
					if (f.t === 'ack' || f.t === 'reject') {
						ws.close();
						resolve({ t: f.t, code: f.code });
					}
				};
				ws.onerror = () => reject(new Error(`${op.op}: the socket failed`));
			}),
		op
	);
	expect(answer.t, `${op.op} was refused: ${answer.code}`).toBe('ack');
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
