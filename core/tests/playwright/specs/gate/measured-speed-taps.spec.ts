// CLAIM 10 tap to first change <= 100 ms, 11 CLS 0 on the phone session, 12 no flash on a Sing search, 14 phone
// motion <= 400 ms. Method: docs/E2E.md#speed-gate.
import type { Locator, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { NOW_SINGING, openLyrics, openNowFromBanner, queueReady, readySong, UP_BANNER } from '../../world/actors';
import { BUDGETS_ON } from '../../world/budgets';
import { en } from '$lib/copy/en';
import {
	best,
	flashes,
	instrument,
	MOTION_MAX_MS,
	readState,
	report,
	tapToChange,
	throttle,
	tooLong,
	type Anim
} from './speed-measure';

const BUDGET_MS = 100;
const REPS = 5;
/** G-23 On deck, on `/turn` (the old /queue's On deck card went with the old dock). */
const ON_DECK = '[data-turn-screen="deck"]';
const LINE = '[data-region="line"]';

/** G-23's key stepper: down on an even step, up on an odd one, so the key alternates −1, 0. */
const keyName = (i: number) => (i % 2 ? en.turn.key.up : en.turn.key.down);
const keyShows = (deck: Locator, i: number) =>
	i % 2 ? expect(deck).not.toContainText('−1') : expect(deck).toContainText('−1');

/** Ben's own On deck screen, while the song ahead plays. */
async function openOnDeck(page: Page) {
	await page.goto('/turn');
	const deck = page.locator(ON_DECK);
	await expect(deck).toBeVisible({ timeout: 10_000 });
	return deck;
}

const SECS = 120;
test.use({
	demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }]
});

/** 1x best-of-N is gated; 4x is reported. */
async function measure(
	page: Page,
	lines: string[],
	name: string,
	root: string,
	tap: (i: number) => Promise<void>,
	settle: (i: number) => Promise<void>
) {
	// One count across both passes, so an alternating control (key down, up) keeps alternating.
	let n = 0;
	for (const cpu of [1, 4]) {
		if (cpu === 4) await throttle(page, 4);
		const ms: number[] = [];
		for (let i = 0; i < (cpu === 1 ? REPS : 3); i++, n++) {
			const k = n;
			ms.push(await tapToChange(page, root, () => tap(k)));
			await settle(k);
		}
		if (cpu === 4) await throttle(page, 1);
		if (cpu === 1 && BUDGETS_ON) {
			lines.push(report(`CLAIM 10 ${name}`, ms, BUDGET_MS));
			expect
				.soft(best(ms), `CLAIM 10 ${name}: best of ${ms.map(Math.round).join(', ')} ms`)
				.toBeLessThanOrEqual(BUDGET_MS);
		} else lines.push(report(`CLAIM 10 REPORTED ONLY ${name}, CPU ${cpu}x`, ms, BUDGET_MS));
	}
}

/** The Now card's `arrive` is gated in its own known-break test. */
const notNowCard = (a: Anim) => !/arrive/.test(a.name);

async function still(page: Page, phase: string, { shifts = true } = {}) {
	const s = await readState(page);
	if (shifts) expect.soft(s.cls, `CLAIM 11 layout shifts on the phone ${phase}: ${JSON.stringify(s.shifts)}`).toBe(0);
	const long = tooLong(s.anims).filter(notNowCard);
	expect.soft(long, `CLAIM 14 animations past ${MOTION_MAX_MS} ms on the phone ${phase}`).toEqual([]);
}

test('CLAIM 10 / 11 / 14 Add (+) and On deck answer in the next frame, shift nothing, move briefly', async ({
	world
}) => {
	test.setTimeout(300_000);
	const worker = await startFakeWorker(world, { seconds: SECS });
	const lines: string[] = [];
	try {
		const maya = await world.openPhone('Maya');
		const ben = await world.openPhone('Ben');
		for (const q of ['caroline', 'believin', 'prayer']) await readySong(world, maya, q);
		const tv = await world.openTv();
		await queueReady(maya, 'caroline');
		await expect(tv.locator(SEL.tvStage)).toBeVisible({ timeout: 30_000 });
		await ben.goto('/search');
		await instrument(ben);

		// Each add is taken back on Ben's own line in a second tab (its row's ⋯ › Remove), so every rep starts clean.
		const benQ = await ben.context().newPage();
		await benQ.goto('/line');
		await benQ.locator(LINE).first().waitFor({ state: 'attached' });
		await ben.locator(SEL.search).fill('believin');
		// The phone's flat row (NGF-005): its one Add shows only under the keyboard, so it is pressed, not tapped.
		const row = ben.locator(SEL.flatRow, { hasText: /believin/i }).first();
		await row.evaluate((el) => el.setAttribute('data-sg', 'row'));
		const add = row.locator('button.sra');
		await expect(row).toHaveAttribute('data-status', 'ready');
		await measure(
			ben,
			lines,
			'Add (+) on a ready song',
			'[data-sg=row]',
			() => add.press('Enter'),
			async () => {
				await expect(row).toHaveAttribute('data-status', 'inline');
				await benQ
					.locator(`${LINE} [data-line-row]`, { hasText: /believin/i })
					.locator('button[aria-haspopup="menu"]')
					.first()
					.click();
				await benQ.getByRole('menuitem', { name: en.line.menuRemoveFromLine }).click();
				await expect(row).toHaveAttribute('data-status', 'ready');
			}
		);
		await benQ.close();
		// Before the goto below: a new document starts a new record. (Songs' chips went with the old home, G-05's switch.)
		// An Add's own shifts are gated below; this record also holds the search's own settling.
		await still(ben, 'while adding', { shifts: false });

		await ben.goto('/');
		await queueReady(ben, 'prayer');
		const deck = await openOnDeck(ben);
		await still(ben, 'opening On deck on /turn');
		await measure(
			ben,
			lines,
			'an On deck key',
			ON_DECK,
			(i) => deck.getByRole('button', { name: keyName(i), exact: true }).click(),
			(i) => keyShows(deck, i)
		);

		await still(ben, 'stepping the On deck key');
	} finally {
		console.log(lines.join('\n'));
		await test.info().attach('speed-taps.txt', { body: lines.join('\n'), contentType: 'text/plain' });
		await worker.stop();
	}
});

/** The toast's bottom edge less the pill's top edge, in px, on every frame it shows from now until it has gone: none
 *  above 0, so it never crosses the pill on its way in or out (#3215's follow-up). */
const toastOverPill = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<number[]>((done) => {
				const out: number[] = [];
				const t0 = performance.now();
				const tick = () => {
					const toast = document.querySelector('[data-sonner-toast]');
					const pill = document.querySelector('[data-region="nowbar"] .pill');
					if (toast && pill && Number(getComputedStyle(toast).opacity) > 0)
						out.push(Math.round(toast.getBoundingClientRect().bottom - pill.getBoundingClientRect().top));
					if ((out.length && !toast) || performance.now() - t0 > 10_000) done(out);
					else requestAnimationFrame(tick);
				};
				requestAnimationFrame(tick);
			})
	);

test('CLAIM 11 an Add (+) shifts nothing, and its toast stays off the pill (#3215)', async ({ world }) => {
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const ben = await world.openPhone('Ben');
		for (const q of ['caroline', 'prayer', 'believin']) await readySong(world, maya, q);
		// Someone is singing, so Ben's Add queues his turn rather than starting it (which moves him to /turn), and
		// someone is next, so Ben is 2nd: the hint never shows on a "You're next" pill (R4A-06).
		await queueReady(maya, 'caroline');
		await queueReady(await world.openPhone('Sue'), 'prayer');
		await ben.goto('/search');
		await ben.locator(SEL.search).fill('believin');
		const row = ben.locator(SEL.flatRow, { hasText: /believin/i }).first();
		const add = row.locator('button.sra');
		await expect(row).toHaveAttribute('data-status', 'ready');
		await instrument(ben);
		// Only the tap's own consequence: the observer is buffered, so it also holds the search's own settling (its
		// online group leaves when the answer is empty), which this drops.
		await ben.evaluate(() => {
			const s = (window as unknown as { __sg: { cls: number; shifts: unknown[] } }).__sg;
			[s.cls, s.shifts] = [0, []];
		});
		const frames = toastOverPill(ben);
		await add.press('Enter');
		await expect(row).toHaveAttribute('data-status', 'inline');
		// Ben is 2nd in the line, so the bar's first-time hint comes up.
		await expect(ben.getByRole('button', { name: en.nowbar.hintLine })).toBeVisible();
		await ben.waitForTimeout(600);
		const s = await readState(ben);
		expect(s.cls, `CLAIM 11 layout shifts on an Add: ${JSON.stringify(s.shifts)}`).toBe(0);
		const over = await frames;
		expect(over.length, 'the Add toast showed').toBeGreaterThan(0);
		expect(Math.max(...over), `the Add toast over the pill, px per frame: ${over.join(',')}`).toBeLessThanOrEqual(0);
		// The row's "In the line" tag takes the Add's place in the same slot, so it settles with nothing moved.
		await expect(row.locator('.tag')).toBeVisible();
		const after = await readState(ben);
		expect(after.cls, `CLAIM 11 layout shifts once the ✓ goes: ${JSON.stringify(after.shifts)}`).toBe(0);
	} finally {
		await worker.stop();
	}
});

test('CLAIM 11 an Add (+) in an empty room shifts nothing on its way to your turn', async ({ world }) => {
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const ben = await world.openPhone('Ben');
		await readySong(world, maya, 'believin');
		await world.openTv();
		await ben.goto('/search');
		await ben.locator(SEL.search).fill('believin');
		const row = ben.locator(SEL.flatRow, { hasText: /believin/i }).first();
		const add = row.locator('button.sra');
		await expect(row).toHaveAttribute('data-status', 'ready');
		await instrument(ben);
		const reset = () =>
			ben.evaluate(() => {
				const s = (window as unknown as { __sg: { cls: number; shifts: unknown[] } }).__sg;
				[s.cls, s.shifts] = [0, []];
			});
		// The lyrics are held until the Singing screen is up and measured, so their arrival is always in the record.
		let release = () => {};
		const held = new Promise<void>((r) => (release = r));
		await ben.route('**/api/tv/turns/*/lyrics', async (route) => {
			await held;
			await route.continue();
		});
		await reset();
		// Nobody is on, so the Add starts Ben's song: the You're up banner comes down over Search, which stays put
		// (ENC-NGSH-003). Enter, as a flat row's Add shows only under the keyboard.
		await add.press('Enter');
		await expect(ben.locator(UP_BANNER)).toBeVisible({ timeout: 10_000 });
		await ben.waitForTimeout(600);
		const up = await readState(ben);
		expect(up.cls, `CLAIM 11 layout shifts from the Add to the banner: ${JSON.stringify(up.shifts)}`).toBe(0);
		// The banner's tap opens Now on the turn; the song starts by itself, and the Singing sheet's lyrics load into a
		// box that already holds their lines. (The moves and You're up's countdown are not measured: neither is this Add's.)
		await openNowFromBanner(ben);
		await expect(ben.locator(NOW_SINGING)).toBeVisible({ timeout: 15_000 });
		await openLyrics(ben);
		await ben.waitForTimeout(300);
		await reset();
		release();
		await expect(ben.locator('[data-region="turn-lyrics"] .next')).not.toBeEmpty({ timeout: 10_000 });
		await ben.waitForTimeout(600);
		const singing = await readState(ben);
		expect(singing.cls, `CLAIM 11 layout shifts as the lyrics load: ${JSON.stringify(singing.shifts)}`).toBe(0);
	} finally {
		await worker.stop();
	}
});

test('CLAIM 11 an On deck key step shifts nothing', async ({ world }) => {
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const ben = await world.openPhone('Ben');
		for (const q of ['caroline', 'prayer']) await readySong(world, maya, q);
		await queueReady(maya, 'caroline');
		await queueReady(ben, 'prayer');
		const deck = await openOnDeck(ben);
		await instrument(ben);
		for (let i = 0; i < 4; i++) {
			await deck.getByRole('button', { name: keyName(i), exact: true }).click();
			await keyShows(deck, i);
		}
		await ben.waitForTimeout(600);
		const s = await readState(ben);
		expect(s.cls, `CLAIM 11 layout shifts stepping the On deck key: ${JSON.stringify(s.shifts)}`).toBe(0);
	} finally {
		await worker.stop();
	}
});

test('CLAIM 10 Try again answers in the next frame', async ({ world }) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world, { fail: 'stems' });
	const lines: string[] = [];
	try {
		const maya = await world.openPhone('Maya');
		const track = await world.awaitDemoTrack('caroline');
		await maya.goto('/search');
		await maya.locator(SEL.search).fill(track.title);
		// C2's Add on a song still to be made queues it and starts its process.
		await maya.locator(SEL.cardAdd).first().press('Enter');
		// The line's own row for it (G-20), with Try again (cant-make-new-screens.spec.ts reads the same row).
		await maya.goto('/line');
		const retry = maya.locator('[data-region="row-fix"]').getByRole('button', { name: en.state.tryAgain });
		await expect(retry).toBeEnabled({ timeout: 30_000 });
		await instrument(maya);
		await measure(
			maya,
			lines,
			'Try again on a failed song',
			LINE,
			() => retry.click(),
			// Past the ruled 1.5 s hold and the worker's next failure.
			() => expect(retry).toBeEnabled({ timeout: 30_000 })
		);
	} finally {
		console.log(lines.join('\n'));
		await test.info().attach('speed-try-again.txt', { body: lines.join('\n'), contentType: 'text/plain' });
		await worker.stop();
	}
});

// One test per indicator that used to flash (#1091, #1126).
const SEARCH_FLASHES = [
	{ name: 'the "Searching…" skeleton rows', match: /^DIV\.skels / },
	{ name: 'the search field\'s "Searching" spinner', match: /^SPAN\.encore-spinner / }
];
async function searchFlashes(world: World) {
	const track = await world.awaitDemoTrack('caroline');
	const ben = await world.openPhone('Ben');
	await ben.goto('/search');
	await instrument(ben);
	// When result rows appear: a skeleton that real rows replace is not a flash (owner ruling on #1171).
	await ben.evaluate(() => {
		const w = window as unknown as { rowsAt: number[] };
		w.rowsAt = [];
		let had = false;
		new MutationObserver(() => {
			const has = !!document.querySelector('[data-song-card], [data-song-row]');
			if (has && !had) w.rowsAt.push(performance.timeOrigin + performance.now());
			had = has;
		}).observe(document, { subtree: true, childList: true });
	});
	for (let i = 0; i < 3; i++) {
		await ben.locator(SEL.search).fill('');
		await ben.locator(SEL.search).fill(track.title);
		await expect(ben.locator(SEL.songRow).first()).toBeVisible();
	}
	await ben.waitForTimeout(400);
	const rowsAt = await ben.evaluate(() => (window as unknown as { rowsAt: number[] }).rowsAt);
	const replaced = (end: number | null) => end !== null && rowsAt.some((t) => Math.abs(t - end) < 50);
	return flashes((await readState(ben)).indicators).filter(
		(i) => !(SEARCH_FLASHES[0]!.match.test(i.what) && replaced(i.end))
	);
}

for (const flash of SEARCH_FLASHES) {
	test(`CLAIM 12 a Sing search shows no flash of ${flash.name}`, async ({ world }) => {
		const f = (await searchFlashes(world)).filter((i) => flash.match.test(i.what));
		expect(f, `CLAIM 12 ${flash.name} flashed for under 300 ms while searching`).toEqual([]);
	});
}

test('CLAIM 12 a Sing search flashes no other indicator', async ({ world }) => {
	const other = (await searchFlashes(world)).filter((i) => !SEARCH_FLASHES.some((s) => s.match.test(i.what)));
	expect(other, 'CLAIM 12 an unexpected indicator flashed for under 300 ms while searching').toEqual([]);
});
