// ONE HANDOFF MOMENT (UI-02, BE-04), in a real room. Maya is singing on the TV, Theo is next, Ana after him. Ana
// taps Skip on the drawer's song card twice, a human double-tap apart. The TV must put up the same "Now singing Theo"
// card a natural end gets, within half a second, Theo's phone must open his turn on whatever page it is on, and only
// ONE song may go: Theo's turn must survive the second tap. The held-socket tests below cover the other half: a tap
// that was still in flight when the song changed, which the server refuses as `stale` and the tapping phone alone is
// told, in `staleNotice`'s words.
//
// Before this change the TV dropped Theo straight into his lyrics with no card (the sweep's `flow-03` frame), and the
// second skip — aimed at Maya's song — advanced past Theo to Ana.
//
// The old /queue card's key and guide drafts across two songs went with it: the singer's controls are G-26's sheet on
// `/turn`, which the song ending closes for good (sound-sheet.spec's G-26-AT-08/AT-09 and G-26-AT-03).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { NOW_TURN, queueReady, readySong, transportTap, UP_BANNER } from '../../world/actors';
import { serverPlayback } from './audio-probe-support';
import { staleNotice } from '$lib/phrasing/stale-phrasing';
import { toast } from '../../world/toast';

const CARD = '[data-region="song-card"]';
/** The card's words for a skip the server refused as stale (#3130): a new song is on, or the room went idle. */
const SKIP_STALE = staleNotice('skip', { ownTurn: false, idle: false })!;
const IDLE_STALE = staleNotice('skip', { ownTurn: false, idle: true })!;
/** The card's Skip, in its Playback group (H-05). */
const skipKey = (page: Page) =>
	page.locator(CARD).getByRole('group', { name: 'Playback' }).getByRole('button', { name: 'Skip' });

/** The drawer's song card, cold at `/now` (a phone in the line would land on the line from the pill). */
async function openCard(page: Page): Promise<void> {
	await page.goto('/now');
	await expect(page.locator(CARD)).toBeVisible({ timeout: 15_000 });
}

/** Holds this page's INCOMING socket frames while `hold.on`; `release()` lets the held ones through, in order. */
async function holdable(page: Page) {
	const state = { on: false };
	const held: (string | Buffer)[] = [];
	let toPage: ((m: string | Buffer) => void) | null = null;
	await page.routeWebSocket(/\/ws/, (ws) => {
		const server = ws.connectToServer();
		toPage = (m) => ws.send(m);
		server.onMessage((m) => (state.on ? held.push(m) : ws.send(m)));
		ws.onMessage((m) => server.send(m));
	});
	return {
		hold: () => {
			state.on = true;
		},
		release: () => {
			state.on = false;
			for (const m of held.splice(0)) toPage!(m);
		}
	};
}

// The new TV: its "Now singing" card is the intro (T-03), and Up next is T-04's pill.

test('a double skip shows the handoff card for the next singer, tells their phone, and takes only one song', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		for (const q of ['caroline', 'believin', 'prayer']) await readySong(world, maya, q);

		const tv = await world.openTv();
		await queueReady(maya, 'caroline');
		// A song waits in its intro (T-03) only while one of its singer's phones shows Start (D-37: a new-design page's
		// hello says so), and Maya's is not on `/turn`, so her song goes straight to the stage.
		const intro = tv.locator(SEL.tvIntro);
		await expect(tv.locator(SEL.tvStage)).toBeVisible({ timeout: 30_000 });
		await queueReady(theo, 'believin');
		await queueReady(ana, 'prayer');
		// Theo waits on `/turn`, which shows Start, so his song gets its card.
		await theo.goto('/turn');
		// Ana taps on the drawer's song card. Theo, who is up, is taken to G-24's `/turn` by the new phone itself, so
		// the second tap is Ana's own (ENC-TURN-090).
		await openCard(ana);
		await expect(ana.locator(CARD)).toContainText(/caroline/i);

		await expect(tv.locator(SEL.tvNextUp)).toContainText('Theo');
		const theoEntry = () => serverPlayback(world.baseURL).then(({ state }) => state.currentEntryId);
		// TWO REAL TAPS, the second 40-100 ms after the first and AFTER Ana's card has already redrawn to Theo's song:
		// the case the server's stale guard alone could not catch (review r2, 974-M2), because by then the tap names
		// Theo's song.
		await skipKey(ana).click();
		const t0 = Date.now();
		await expect(ana.locator(CARD)).toContainText(/believin/i, { timeout: 2_000 });
		const wait = 60 - (Date.now() - t0);
		if (wait > 0) await ana.waitForTimeout(wait);
		await skipKey(ana).click();
		const gapMs = Date.now() - t0;
		expect(gapMs, 'the two taps must be a human double-tap apart, not seconds').toBeLessThan(1_000);

		// Within half a second of the taps, the same card a natural end gets.
		await expect(intro).toBeVisible({ timeout: 500 });
		await expect(intro).toContainText('Now singing');
		await expect(intro).toContainText('Theo');
		const theoId = await theoEntry();
		// His phone says it: G-24's turn moment, from whatever page he was on.
		await theo.waitForURL((u) => u.pathname === '/turn', { timeout: 2_000 });
		// Nobody else is taken to a turn.
		expect(new URL(ana.url()).pathname).not.toBe('/turn');

		// One song went, not two: Theo is singing on every screen, and stays so past both round trips.
		await tv.waitForTimeout(1_000);
		await expect(theo.locator('[data-sonner-toast]')).toHaveCount(0);
		expect(await theoEntry()).toBe(theoId);
		await expect(ana.locator(CARD)).toContainText(/believin/i);
	} finally {
		await worker.stop();
	}
});

test('a stale skip from the card changes nothing and tells THAT phone the song moved on', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		for (const q of ['caroline', 'believin']) await readySong(world, maya, q);
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');

		// Ana's socket is HELD from the moment Maya skips, so her card still shows Maya's song when she taps.
		const sock = await holdable(ana);
		await openCard(ana);
		await expect(ana.locator(CARD)).toContainText(/caroline/i, { timeout: 15_000 });

		sock.hold();
		await transportTap(maya, 'skip');
		// Theo's turn has begun: his phone is told (the You're up banner, ENC-NGSH-003).
		await expect(theo.locator(UP_BANNER)).toBeVisible();
		const theoId = (await serverPlayback(world.baseURL)).state.currentEntryId;
		await skipKey(ana).click();
		await ana.waitForTimeout(300);
		sock.release();

		// The toast on screen: 50 ms on, its live region repeats the text (#4760).
		await expect(toast(ana).getByText(SKIP_STALE)).toBeVisible({ timeout: 3_000 });
		await expect(ana.locator(CARD)).toContainText(/believin/i);
		// Only the sender is told, and Theo keeps his song.
		await expect(theo.getByText(SKIP_STALE)).toHaveCount(0);
		await theo.waitForTimeout(1_000);
		expect((await serverPlayback(world.baseURL)).state.currentEntryId).toBe(theoId);
	} finally {
		await worker.stop();
	}
});

test('a natural end hands over with no failure flash over the Now singing card', async ({ world }) => {
	// Review r2, 974-2. The slot's play() for the song being left rejected with AbortError once the next song's src
	// landed, and "This song won't play" flashed over the card on EVERY natural end, filed against the new song. That
	// overlay is gone (proposal 11); on the new TV a song that fails says "<name>'s song couldn't play" in its notice
	// band, which a natural end must never raise.
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		for (const q of ['caroline', 'believin']) await readySong(world, maya, q);
		const tv = await world.openTv();
		await tv.evaluate(() => {
			const w = window as unknown as { flashes: string[] };
			w.flashes = [];
			new MutationObserver(() => {
				const root = document.querySelector<HTMLElement>('[data-tv-root]');
				const text = root?.innerText ?? '';
				if (/couldn.t play/i.test(text))
					w.flashes.push(document.querySelector('main.scene')?.getAttribute('data-screen') ?? '(no scene)');
			}).observe(document.body, { subtree: true, childList: true, characterData: true });
		});
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		await theo.goto('/turn'); // shows Start, so Theo's song gets its card
		const intro = tv.locator(SEL.tvIntro);
		// Maya's 8 s song runs out into Theo's: the natural-end card for Theo, then his song.
		await expect(intro).toContainText('Theo', { timeout: 30_000 });
		await expect(intro).toBeHidden({ timeout: 15_000 });
		expect(await tv.evaluate(() => (window as unknown as { flashes: string[] }).flashes)).toEqual([]);
	} finally {
		await worker.stop();
	}
});

test('a double skip onto your OWN turn takes you to it, with no notice', async ({ world }) => {
	// integration-1, IN-02. Theo taps Skip on Maya's song after Ana already has: his tap is refused as stale, but it
	// landed on his own new turn, so it got what it asked for. His turn moment says so; a notice beside it read as if
	// his skip had failed. His socket is held, so his tap names Maya's song whatever the timing.
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		for (const q of ['caroline', 'believin', 'prayer']) await readySong(world, maya, q);
		await queueReady(maya, 'caroline');
		await queueReady(theo, 'believin');
		await queueReady(ana, 'prayer');

		const sock = await holdable(theo);
		await openCard(theo);
		await expect(theo.locator(CARD)).toContainText(/caroline/i, { timeout: 15_000 });
		// Every toast that ever appears on Theo's phone, so a notice that comes and goes is caught too.
		await theo.evaluate(() => {
			const w = window as unknown as { toasts: string[] };
			w.toasts = [];
			new MutationObserver(() => {
				for (const n of document.querySelectorAll('[data-sonner-toast]')) w.toasts.push(n.textContent ?? '');
			}).observe(document.body, { subtree: true, childList: true });
		});

		const mayaId = (await serverPlayback(world.baseURL)).state.currentEntryId;
		sock.hold();
		await transportTap(ana, 'skip');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).not.toBe(mayaId);
		await skipKey(theo).click();
		await theo.waitForTimeout(300);
		sock.release();

		// Now, where he is, says it: his turn leads it, so no banner comes over it (ENC-NGNOW-004, ENC-NGSH-003).
		await expect(theo.locator(`${NOW_TURN} [data-now-turn]`)).toHaveAttribute('data-now-turn', 'up', {
			timeout: 2_000
		});
		await expect(theo.locator(UP_BANNER)).toHaveCount(0);
		await theo.waitForTimeout(1_500);
		expect(await theo.evaluate(() => (window as unknown as { toasts: string[] }).toasts)).toEqual([]);
		// One song went: Theo's turn survived his own refused tap, on his turn's own card.
		await expect(theo.locator(`${NOW_TURN} [data-region="your-song"]`)).toContainText(/believin/i);
	} finally {
		await worker.stop();
	}
});

test('a stale skip in a room gone idle changes nothing and says the song moved on', async ({ world }) => {
	// Review of #985, must-fix 1. Maya skips the only song while Ana's socket is held, so Ana's tap names a song in a
	// room where nothing plays now. "Tap again to skip this one" would name a song that is not there, so an idle room
	// gets "That song already ended." (`staleNotice`'s idle arm).
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		const ana = await world.openPhone('Ana');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');

		const sock = await holdable(ana);
		await openCard(ana);
		await expect(ana.locator(CARD)).toContainText(/caroline/i, { timeout: 15_000 });

		sock.hold();
		await transportTap(maya, 'skip');
		await expect.poll(() => serverPlayback(world.baseURL).then(({ state }) => state.currentEntryId)).toBeNull();
		await skipKey(ana).click();
		await ana.waitForTimeout(300);
		sock.release();

		// The toast on screen: 50 ms on, its live region repeats the text (#4760).
		await expect(toast(ana).getByText(IDLE_STALE)).toBeVisible({ timeout: 3_000 });
		expect((await serverPlayback(world.baseURL)).state.currentEntryId).toBeNull();
	} finally {
		await worker.stop();
	}
});
