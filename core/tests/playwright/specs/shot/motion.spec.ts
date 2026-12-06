// THE MOTION TABLE — the `shot` project's sibling for things that MOVE. A frame table (frames.spec.ts) proves a
// state at rest; this proves the trip between two states, as a GIF for a human and a ms-labelled filmstrip for
// an agent reviewer. Evidence, not assertions: like every `shot` spec it cannot fail a build on taste, only on
// the capture itself breaking (no motion caught where motion is expected, motion caught where a cut is, or a frame
// after the trigger that does not show the row's `subject`, a `realtime` run that never saw its `each`), and
// on a moving element whose duration, delay or colour is a literal instead of a token (`literalsAllowed` waives
// exactly one named literal, with a reason).
//
// `bun run ui:review` runs it; `-- -g <name>` runs one row. Output: tests/playwright/.artifacts/motion/<name>/,
// or MOTION_OUT/<name>/. What a reviewer checks against it is docs/UI-CHECKLIST.md.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, singOnce, transportTap } from '../../world/actors';
import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { captureMotion, type MotionScenario } from '../../world/motion';
import { startGallery, type Gallery } from '../../world/gallery';
import type { RealtimeReport } from '../../world/motion-realtime';
import { burst, putRoom, stage } from '../../world/reactions';
import { DEMO_LIBRARY } from '../../world/seed';
import { sendPlayerCommand, serverPlayback, stageClear } from '../probe/audio-probe-support';
import { join } from 'node:path';
import { MAX_LYRICS_SCALE_PCT } from '$lib/contract';
import { en } from '$lib/copy/en';
import { screenAct, screenRows } from '../../world/screens';
import { saveWords } from '../../world/lyrics';
import { t as tAdmin } from '$lib/copy/en-admin';

/** `cleanup` runs after the capture, pass or fail: a row that starts a fake worker stops it there. */
type Make = (browser: Browser, world: World, cleanup: (fn: () => Promise<unknown>) => void) => MotionScenario;

/** Rows whose honest record today is a CUT: the capture must catch NO animation. Flip a row out of here in the
 *  PR that gives it motion, so the strip it makes is the before/after of that change. */
const CUTS = new Set([
	'spotlight-guide-390',
	'spotlight-guide-320',
	'spotlight-guide-tv',
	'tv-copy-claim',
	'tv-copy-offline',
	'tv-copy-offline-390',
	'tv-copy-offline-320',
	'phone-tab-left-390',
	'phone-tab-left-320',
	'phone-tab-adopted-390',
	'phone-tab-adopted-320'
]);

/** A track longer than the 30 s heads-up window, so the on-deck row can cross it. The fixture's own are 8 s. */
const LONG_TRACK = { file: 'long-take.wav', seconds: 36, hz: [196, 246.94, 293.66] };
/** Five runs that each wait out a copy chip's 20 s, inside one song. */
const ROOM_SCREEN_TRACK = { file: 'room-screen-take.wav', seconds: 240, hz: [174.61, 220, 261.63] };
/** Rows that boot their core with more than the demo library. */
const LIBRARY: Record<string, typeof DEMO_LIBRARY> = {
	'tv-copy-claim': [...DEMO_LIBRARY, LONG_TRACK],
	'tv-words-only': [...DEMO_LIBRARY, ROOM_SCREEN_TRACK],
	'tv-up-next': [...DEMO_LIBRARY, ROOM_SCREEN_TRACK],
	'tv-copy-chip-wake': [...DEMO_LIBRARY, ROOM_SCREEN_TRACK],
	'tv-copy-chip-sleep': [...DEMO_LIBRARY, ROOM_SCREEN_TRACK],
	'tv-copy-offline': [...DEMO_LIBRARY, LONG_TRACK],
	'tv-copy-offline-390': [...DEMO_LIBRARY, LONG_TRACK],
	'tv-copy-offline-320': [...DEMO_LIBRARY, LONG_TRACK],
	'tv-lyrics-fix': [...DEMO_LIBRARY, LONG_TRACK],
	'tv-chorus-cue': [...DEMO_LIBRARY, ROOM_SCREEN_TRACK]
};

/** Rows on the new TV (`/tv?ui=next`, preview on until the TV switch). */
const NEW_TV = new Set(['tv-song-failed']);

/** How long a fan's reaction bucket takes to refill after a burst (the reaction probe's wait), so every run's burst
 *  sends as many as the first one did. */
const BUCKET_REFILL_MS = 3_200;

let joins = 0;

/** A fresh context that is already this phone's singer, so each of the three runs gets its own page. */
async function asSinger(
	browser: Browser,
	world: World,
	opts: BrowserContextOptions,
	state: Page,
	width = 390
): Promise<Page> {
	const ctx = await browser.newContext({
		...opts,
		viewport: { width, height: 844 },
		baseURL: world.baseURL,
		storageState: await state.context().storageState()
	});
	return ctx.newPage();
}

/** A joined phone at `width` whose first song has started and ended, the state Keep me is offered in. Starts this
 *  row's worker and makes the song on the first call. */
const madeSong = new WeakSet<World>();
async function sungPhone(
	browser: Browser,
	world: World,
	cleanup: (fn: () => Promise<unknown>) => void,
	width: number,
	opts: BrowserContextOptions = {}
): Promise<Page> {
	const ctx = await browser.newContext({
		...opts,
		viewport: { width, height: width === 320 ? 568 : 844 },
		baseURL: world.baseURL
	});
	const page = await ctx.newPage();
	await world.joinAs(page, `Keep${++joins}`);
	if (!madeSong.has(world)) {
		madeSong.add(world);
		const worker = await startFakeWorker(world);
		cleanup(() => worker.stop());
		// The TV is what ends a song, so the next run's guest gets their turn.
		await world.openTv();
		await readySong(world, page, 'caroline');
		await page.goto('/');
	}
	await singOnce(page, 'caroline');
	// The server is the witness: the guest's own turn may take this phone to `/turn`, with no strip.
	await stageClear(world.baseURL);
	return page;
}

async function keptPhone(browser: Browser, world: World, cleanup: (fn: () => Promise<unknown>) => void, width: number) {
	const page = await sungPhone(browser, world, cleanup, width);
	// As G-31's Keep sets it (ENC-YOU-090 deleted the old You page's switch and its recordings).
	expect((await page.request.post('/api/me/keep')).ok()).toBe(true);
	return page;
}

/** A-18's Sign out phones confirm opening over the kept person's account (the sign-out itself never runs). */
function hostResetDialog(width: number): Make {
	let host: Page | undefined;
	let kept: { personId: string; name: string } | undefined;
	return (browser, world, cleanup) => ({
		name: `phone-host-reset-dialog-${width}`,
		what: `Phone ${width}: A-18's "Sign out phones" confirm, a sheet rising over a dim backdrop`,
		stepMs: 12,
		scale: 1,
		columns: 6,
		open: async (opts) => {
			if (!host) {
				await keptPhone(browser, world, cleanup, width);
				host = await world.openPhone(`Host${++joins}`);
				await world.becomeHost(host);
				const list = (await (await host.request.get('/api/admin/accounts')).json()) as {
					data: { items: { personId: string; name: string }[] };
				};
				kept = list.data.items[0];
			}
			const page = await asSinger(browser, world, opts, host, width);
			await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
			await page.goto(`/admin/accounts/${kept!.personId}`);
			await expect(page.locator('.setr', { hasText: tAdmin.admin.account.signIn.phones(kept!.name) })).toBeVisible();
			await page.evaluate(() => document.fonts.ready.then(() => true));
			return page;
		},
		trigger: async (page) => {
			await page.locator('.setr', { hasText: tAdmin.admin.account.signIn.phones(kept!.name) }).click();
			await page.locator('[role="alertdialog"]').waitFor({ state: 'visible', timeout: 5_000 });
		},
		// The sheet rises from below the screen (enc-rise), so its 0 ms frame shows none of it; the scrim is there from 0.
		subject: '.enc-scrim',
		observe: (page) => page.evaluate(() => ({ dialogOpen: !!document.querySelector('[role="alertdialog"]') }))
	});
}

/** A kept phone back on the scanned join: G-03's Welcome back, then "I'm someone else" opens G-01's guest form, whose
 *  party sign flickers on (G-01 §9, since ENC-JOIN-090). */
function welcomeBack(width: number): Make {
	let left: Page | undefined;
	return (browser, world, cleanup) => ({
		name: `phone-welcome-back-${width}`,
		what: `Phone ${width}: a kept phone's Welcome back join, then "I'm someone else": the name form, its sign flickering on`,
		stepMs: 33,
		scale: 1,
		columns: 5,
		open: async (opts) => {
			if (!left) {
				left = await keptPhone(browser, world, cleanup, width);
				// Leave, as G-37's confirm sends it (its own probes drive the screen).
				expect((await left.request.post('/api/room/leave')).ok()).toBe(true);
			}
			const page = await asSinger(browser, world, opts, left, width);
			await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
			// G-03 at the QR's `/join/CODE` (D-33; ENC-JOIN-090).
			await page.goto(`/join/${encodeURIComponent(world.code)}`);
			await expect(page.locator(SEL.welcomeBack)).toBeVisible();
			await page.evaluate(() => document.fonts.ready.then(() => true));
			return page;
		},
		trigger: (page) => page.getByRole('button', { name: "I'm someone else" }).click(),
		subject: SEL.nameInput,
		observe: (page) => page.evaluate(() => ({ welcome: !!document.querySelector('[data-screen="G-03"]') }))
	});
}

/** Skip whatever is on until the room is empty, over the playback ops (`transportTap`; the old dock's Skip went with
 *  it). Each skip waits until the server has moved on AND this page's probe socket names the song now on, so the next
 *  skip is not dropped as stale. Leaves the phone on Discover, under the Now bar. */
async function drain(phone: Page): Promise<void> {
	const base = new URL(phone.url()).origin;
	const current = async () => (await serverPlayback(base)).state.currentEntryId as string | null;
	for (let i = 0, was = await current(); i < 5 && was; i++) {
		await transportTap(phone, 'skip');
		await expect.poll(current, { timeout: 10_000, message: 'the skip never moved the room on' }).not.toBe(was);
		was = await current();
		if (was)
			await phone.waitForFunction(
				(now) => (window as unknown as { probeCurrent?: string | null }).probeCurrent === now,
				was,
				{ timeout: 10_000 }
			);
	}
	await stageClear(base, 10_000);
	if (new URL(phone.url()).pathname !== '/') await phone.goto('/');
}

/** Drain the room, then Maya singing caroline past her intro card, with Theo next. */
async function mayaThenTheo(phones: { maya: Page; theo: Page; ana: Page }): Promise<void> {
	const { maya, theo, ana } = phones;
	await drain(ana);
	await queueReady(maya, 'caroline');
	await queueReady(theo, 'believin');
	await expect(ana.locator(SEL.npStripTitle)).toContainText(/caroline/i, { timeout: 30_000 });
	// Past the playhead's first second, so the sheet is for Theo's song starting, and past the settle window.
	await ana.waitForTimeout(3_000);
}

/** The drawer's line (H-02 at /line), where /queue's rows went. */
const LINE = '[data-region="line"]';
/** A line row's ⋯ › Remove: "Remove" on a failed row, "Remove from the line" in Everyone (LineRow's menu). */
const REMOVE_ITEM = new RegExp(`^(${en.line.menuRemove}|${en.line.menuRemoveFromLine})$`);

/** Theo's dead turn off with his line row's ⋯ › Remove: after a skip onto his dead file he keeps his spot (proposal
 *  11), so the next run can queue the song again. `dead` waits for the row first, because the drawer paints before
 *  the line's rows: a bare count raced the render and left the turn in, and the next add read as already queued. */
async function dropDeadTurn(theo: Page, dead: boolean): Promise<void> {
	await theo.goto('/line');
	await theo.locator(LINE).first().waitFor({ state: 'attached' });
	const more = theo.locator(`${LINE} [data-line-row].mine button[aria-haspopup="menu"]`);
	if (dead) await more.first().waitFor({ state: 'visible', timeout: 10_000 });
	for (let i = 0; i < 5 && (await more.count()) > 0; i++) {
		await more.first().click();
		await theo.getByRole('menuitem', { name: REMOVE_ITEM }).click();
		await theo.waitForTimeout(300);
	}
	await theo.goto('/');
}

// `phone-dock-your-song-*` and `phone-queue-your-song-*` went with the switch (#2007): Theo's own song starting takes
// his phone to `/turn` (flow/youre-up, G-24), where no Cheer key is offered (cheer G-27-AT-05).

/** The server's first `tv:seat` answer to `page`, on whichever socket brings it: the first socket a TV opens can close
 *  and redial before the seat is answered (a loaded host), and waiting on that one socket alone failed "Socket closed".
 *  Armed before the page loads. */
function firstSeat(page: Page): Promise<boolean> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('no tv:seat within 30 s')), 30_000);
		page.on('websocket', (ws) =>
			ws.on('framereceived', (f) => {
				const s = String(f.payload);
				if (!s.includes('"tv:seat"')) return;
				clearTimeout(timer);
				resolve((JSON.parse(s) as { mine: boolean }).mine);
			})
		);
	});
}

/** A copy's chip mid-song (proposal 34): `wake`, a tap on a copy whose chip has gone to sleep fades it in where "Up
 *  next" stands (which yields at once, a cut); `sleep`, 10 s after that tap it fades out and "Up next" is back.
 *  The tap lands mid-stage, away from the chip, so it wakes and never claims. */
function tvCopyChip(kind: 'wake' | 'sleep'): Make {
	return (browser, world, cleanup) => {
		let phone: Page | undefined;
		return {
			name: `tv-copy-chip-${kind}`,
			what:
				kind === 'wake'
					? 'TV 1920x1080, a copy mid-song with its chip asleep: a tap fades "This screen is quiet / Make this the TV" in, top-right, in place of "Up next"'
					: 'TV 1920x1080, a copy mid-song 10 s after a tap: the chip fades out and "Up next" is back in its place',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: kind === 'wake' ? 1_500 : 12_000,
			open: async (opts) => {
				if (!phone) {
					const worker = await startFakeWorker(world, { seconds: ROOM_SCREEN_TRACK.seconds });
					cleanup(() => worker.stop());
					phone = await world.openPhone('Ana');
					await readySong(world, phone, 'room-screen');
					await readySong(world, phone, 'caroline');
					await queueReady(phone, 'room-screen');
					// The turn waiting behind hers is Bo's: once Ana's song starts, her phone is held on `/turn` (G-24).
					await queueReady(await world.openPhone('Bo'), 'caroline');
				}
				const seat = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
				cleanup(() => seat.close());
				await seat.addCookies([world.tvCookie]);
				const real = await seat.newPage();
				await real.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				await expect(real.locator('.lower-third')).toContainText(/Ana/, { timeout: 30_000 });
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				const page = await ctx.newPage();
				await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				// "Up next" shows while a turn waits behind this one; the later runs of five can outlast that turn.
				await expect(page.locator('.lower-third')).toContainText(/Ana/, { timeout: 30_000 });
				await expect(page.locator(SEL.stateNext)).toHaveCount(0, { timeout: 15_000 });
				// `wake` waits out the 20 s the chip shows after the screen opens; `sleep` taps, which starts its 10 s over.
				if (kind === 'wake') await expect(page.locator('.copy-slot.asleep')).toBeAttached({ timeout: 30_000 });
				else {
					await page.mouse.click(960, 540);
					await expect(page.locator('.copy-slot:not(.asleep)')).toBeAttached();
				}
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				if (kind === 'wake') await page.mouse.click(960, 540);
				// Every frame, so the timer hold below is in place well before "Up next"'s 250 ms is up.
				else
					await page.waitForFunction(() => !!document.querySelector('.copy-slot.asleep'), null, {
						polling: 'raf',
						timeout: 12_000
					});
			},
			// "Up next" returns on a timer once the fade is over; the seek run's frozen frames would see it early.
			holdTimers: kind === 'sleep',
			// Leaving, the chip is gone in the settled frame, so the subject is the join card the room keeps throughout.
			subject: kind === 'wake' ? '.copy-chip' : '.corner',
			only: '.copy-slot'
		};
	};
}

/** A copy mid-song as the room's TV drops (proposal 19): its chip's line turns from "This screen is quiet" to
 *  "The TV is reconnecting...", as a CUT, in the same chip and place. Each run seats a fresh real TV (its cookie, so it
 *  is the holder again inside the grace) and opens a fresh copy at this size; the trigger closes the real TV's tab. */
function tvCopyOffline(width: number, height: number): Make {
	return (browser, world, cleanup) => {
		let phone: Page | undefined;
		let tv: BrowserContext | undefined;
		return {
			name: width === 1920 ? 'tv-copy-offline' : `tv-copy-offline-${width}`,
			what: `${width === 1920 ? 'TV' : 'Phone'} ${width}x${height}, a copy mid-song: the room's TV tab closes and the chip's line turns to "The TV is reconnecting...", as a CUT. Same chip, same button`,
			stepMs: 33,
			scale: width === 1920 ? 0.5 : 1,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!phone) {
					const worker = await startFakeWorker(world, { seconds: LONG_TRACK.seconds });
					cleanup(() => worker.stop());
					phone = await world.openPhone('Ana');
					await readySong(world, phone, 'long');
					// Once: the Now bar's line is always there, so it can't say whether her song was queued.
					await queueReady(phone, 'long');
				}
				await expect(phone.locator(SEL.npStripTitle)).toContainText(/long/i, { timeout: 30_000 });
				const seat = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
				cleanup(() => seat.close());
				tv = seat;
				await tv.addCookies([world.tvCookie]);
				const real = await tv.newPage();
				await real.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				await expect(real.locator('.lower-third')).toContainText(/Ana/, { timeout: 30_000 });
				const ctx = await browser.newContext({ ...opts, viewport: { width, height }, baseURL: world.baseURL });
				cleanup(() => ctx.close());
				const page = await ctx.newPage();
				await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				await expect(page.locator('.copy-chip')).toContainText('This screen is quiet', { timeout: 15_000 });
				await expect(page.locator(SEL.stateNext)).toHaveCount(0, { timeout: 15_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				await tv!.close();
				await expect(page.locator('.copy-chip')).toContainText('The TV is reconnecting...');
			},
			subject: '.copy-chip',
			only: '.copy-chip, .copy-chip *',
			observe: (page) =>
				page.evaluate(() => ({ line: document.querySelector('.copy-line')?.textContent?.trim() ?? null }))
		};
	};
}

/** A song that won't play (proposal 11): Maya skips, Theo's file is dead on this TV, and the "wouldn't play" takeover names
 *  whose song it was and who replaces it, then hands to Ana's "Now singing" card. It moves as #1018's handoff layer
 *  does: the layer fades in with the notice, and at the hand-off the scrim stays up while only the lines rise. Each run
 *  drains the room, and Theo takes his held turn off with the queue's ✕ so he can queue the song again. */
function songFailed(toCard: boolean): Make {
	return (browser, world, cleanup) => {
		let ph: { maya: Page; theo: Page; ana: Page } | undefined;
		let theoMedia = '';
		let dead = false;
		const skipToNotice = async (page: Page) => {
			dead = true;
			await transportTap(ph!.maya, 'skip');
			await expect(page.locator(SEL.stateError)).toBeVisible({ timeout: 5_000 });
		};
		return {
			name: toCard ? 'tv-song-failed-to-card' : 'tv-song-failed',
			what: toCard
				? 'TV 1920x1080: the hand-off as the notice clears to Ana’s "Now singing" card: one band in her colour throughout, and only the new lines rise (--motion-slow)'
				: 'TV 1920x1080: "Theo’s song wouldn’t play - Up next" over Ana in her band, the moment a dead file comes up: the layer fades in and the lines rise (--motion-slow)',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!ph) {
					const worker = await startFakeWorker(world);
					cleanup(() => worker.stop());
					ph = {
						maya: await world.openPhone('Maya'),
						theo: await world.openPhone('Theo'),
						ana: await world.openPhone('Ana')
					};
					for (const q of ['caroline', 'believin', 'prayer']) await readySong(world, ph.maya, q);
					theoMedia = (await world.awaitDemoTrack('believin')).id;
				}
				await dropDeadTurn(ph.theo, dead);
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				// The room's screen (#990's seat): a cookieless TV is a copy, and its `failed` frame moves nothing.
				await ctx.addCookies([world.tvCookie]);
				const page = await ctx.newPage();
				await page.route(`**/*${theoMedia}*`, (r) => r.fulfill({ status: 404, body: '' }));
				await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				await mayaThenTheo(ph);
				await queueReady(ph.ana, 'prayer');
				await expect(page.locator(SEL.stateNext)).toBeHidden({ timeout: 10_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				if (toCard) await skipToNotice(page);
				return page;
			},
			// The notice row fires the skip; the hand-off row is already on the notice and its trigger is the card arriving.
			trigger: async (page) => {
				if (!toCard) return skipToNotice(page);
				await expect(page.locator(SEL.stateNext, { hasText: 'Ana' })).toBeVisible({ timeout: 6_000 });
				// Stop the page's wall clock with its timers: #1018's early exit is also checked against `Date.now()` when the
				// slot reports ready (`leadExitIfDue`), which `holdTimers` cannot hold, and the seek run's slow real time made
				// it due under the card's rise. In real time the card stands its whole hold.
				await page.evaluate(() => {
					const frozen = Date.now();
					Date.now = () => frozen;
				});
			},
			only: toCard ? '.takeover-layer, .state-next, .state-next *' : '.takeover-layer, .state-error, .state-error *',
			subject: toCard ? '.state-next' : '.state-error',
			// Both takeovers clear on a wall-clock timer (the notice's 4 s, the card's hold), which must not fire between
			// seeked frames and take the subject away.
			holdTimers: true,
			observe: (page) =>
				page.evaluate(() => ({
					notice: document.querySelector('.state-error')?.textContent?.trim() ?? null,
					card: document.querySelector('.state-next')?.textContent?.trim() ?? null
				}))
		};
	};
}

/** `songFailed(false)` on the new TV (T-06): Maya skips onto Theo's dead file, and the notice band "Theo's song
 *  couldn't play" comes down from the top edge (band-in, --enc-motion-duration-ui). */
function tvFailedBand(): Make {
	return (browser, world, cleanup) => {
		let ph: { maya: Page; theo: Page; ana: Page } | undefined;
		let theoMedia = '';
		let dead = false;
		return {
			name: 'tv-song-failed',
			what: 'New TV 1920x1080: Maya skips onto Theo’s dead file, and the "Theo’s song couldn’t play" band comes down from the top edge (band-in, --enc-motion-duration-ui)',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!ph) {
					const worker = await startFakeWorker(world);
					cleanup(() => worker.stop());
					ph = {
						maya: await world.openPhone('Maya'),
						theo: await world.openPhone('Theo'),
						ana: await world.openPhone('Ana')
					};
					for (const q of ['caroline', 'believin']) await readySong(world, ph.maya, q);
					theoMedia = (await world.awaitDemoTrack('believin')).id;
				}
				await dropDeadTurn(ph.theo, dead);
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				// The room's screen: a copy's failure moves nothing.
				await ctx.addCookies([world.tvCookie]);
				const page = await ctx.newPage();
				await page.route(`**/*${theoMedia}*`, (r) => r.fulfill({ status: 404, body: '' }));
				await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
				// T-07, when headless Chromium leaves the context suspended (the world's openTv does the same press).
				const t07 = page.locator('[data-screen="T-07"] button');
				if (
					await t07.waitFor({ timeout: 1_500 }).then(
						() => true,
						() => false
					)
				)
					await t07.click();
				await mayaThenTheo(ph);
				await expect(page.locator('main.scene[data-screen="T-04"]')).toBeVisible({ timeout: 30_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				dead = true;
				await transportTap(ph!.maya, 'skip');
				await expect(page.locator(SEL.tvBandFailed)).toBeVisible({ timeout: 30_000 });
			},
			subject: SEL.tvBandFailed,
			only: '[data-region="band"], [data-region="band"] *',
			// The band ends at its own `expiresAt`, which must not fire between seeked frames.
			holdTimers: true,
			observe: (page) =>
				page.evaluate(() => ({ band: document.querySelector('[data-region="band"]')?.textContent?.trim() ?? null }))
		};
	};
}

/** The one `vite dev` every story row shares; the rows run serially in one worker (see their describe below). */
let storyGallery: Promise<Gallery> | undefined;

/** The Spotlight story (`/components/spotlight`, dev-only, so on `vite dev`): its entrance, the On deck to You're up
 *  handoff, and a Guide segment tap, which is a cut. Only transform and opacity may move (tenet 3). */
function spotlightStory(kind: 'enter' | 'handoff' | 'guide', viewport: { width: number; height: number }): Make {
	const tv = viewport.width > 1000;
	const at = tv ? 'tv' : String(viewport.width);
	const ROW = {
		enter: {
			what: 'the four Spotlight states mount: each card fades in from scale(.98) over --motion-base (--ease-out)',
			button: 'replay',
			only: '.spotlight',
			subject: '[data-testid="spot-on-deck"] .spotlight'
		},
		handoff: {
			what: 'On deck becomes You’re up: the fill stays lit and the headline pops (opacity, scale .92), --motion-slow',
			button: 'handoff-toggle',
			only: '[data-testid="spot-handoff"] .spotlight, [data-testid="spot-handoff"] .spotlight *',
			subject: '[data-testid="spot-handoff"] .spotlight'
		},
		guide: {
			what: 'tapping Low on the Guide segments: the press lands in the next frame, a cut with no animation',
			button: null,
			only: '.segments, .segments *',
			subject: '[data-testid="guide-plain"] .segments'
		}
	}[kind];
	return (browser) => {
		return {
			name: `spotlight-${kind}-${at}`,
			what: `${tv ? 'TV 1920x1080' : `Phone ${viewport.width}x${viewport.height}`}: ${ROW.what}`,
			stepMs: kind === 'guide' ? 16 : 33,
			scale: tv ? 0.5 : 1,
			columns: 6,
			open: async (opts) => {
				storyGallery ??= startGallery();
				const ctx = await browser.newContext({ ...opts, viewport });
				const page = await ctx.newPage();
				await (await storyGallery).open(page, '/components/spotlight', ROW.subject);
				await page.evaluate(() => document.fonts.ready.then(() => true));
				// Past the cards' own mount entrance, so the trigger's motion is the only one caught.
				await page.waitForTimeout(600);
				return page;
			},
			trigger: async (page) => {
				if (ROW.button) await page.getByTestId(ROW.button).click();
				else await page.getByTestId('guide-plain').getByRole('radio', { name: 'Low' }).click();
			},
			only: ROW.only,
			subject: ROW.subject,
			observe: (page) =>
				page.evaluate(() => ({
					handoff: document.querySelector('[data-testid="spot-handoff"] .spotlight')?.getAttribute('data-moment'),
					guide: [...document.querySelectorAll('[data-testid="guide-plain"] [role="radio"]')].map(
						(b) => `${b.textContent}:${b.getAttribute('aria-checked')}`
					)
				}))
		};
	};
}

/** A copy mid-song set to a layout from the host's Screens page (proposal 34). The chrome cuts away and the background
 *  fades out on its own crossfade; Words only grows the words, Up next puts the board up. A fresh copy per run, so
 *  each opens showing everything. */
function tvLayout(show: 'words' | 'board'): Make {
	return (browser, world, cleanup) => {
		let host: Page | undefined;
		let phone: Page | undefined;
		let copyId: string | undefined;
		return {
			name: show === 'words' ? 'tv-words-only' : 'tv-up-next',
			what:
				show === 'words'
					? 'TV 1920x1080, a copy mid-song on real-length lines: the host picks Words only on the Screens page. The lower-third and the join corner cut away, the background fades out over --motion-base (its own crossfade), and the sung line and the next one grow, two rows each, landing at once'
					: 'TV 1920x1080, a copy mid-song with three turns queued: the host picks Up next on the Screens page. The stage and the words cut away for the board (who sings, the next turns, the QR), and the background fades out over --motion-base (its own crossfade)',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!host) {
					const worker = await startFakeWorker(world, {
						seconds: ROOM_SCREEN_TRACK.seconds,
						longLyricLines: show === 'words'
					});
					cleanup(() => worker.stop());
					phone = await world.openPhone('Ana');
					await readySong(world, phone, 'room-screen');
					await queueReady(phone, 'room-screen');
					// The board's list is the point of its clip: three turns after Ana's, so the next turns show.
					if (show === 'board') {
						for (const [name, song] of [
							['Theo', 'caroline'],
							['Bo', 'bohemian'],
							['Mia', 'believin']
						] as const) {
							const p = await world.openPhone(name);
							await readySong(world, p, song);
							await queueReady(p, song);
						}
					}
					const seat = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
					cleanup(() => seat.close());
					await seat.addCookies([world.tvCookie]);
					const real = await seat.newPage();
					await real.goto(`/tv?room=${encodeURIComponent(world.code)}`);
					await expect(real.locator('.lower-third')).toContainText(/Ana/, { timeout: 30_000 });
					host = await world.openPhone('Host');
					await world.becomeHost(host);
				}
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				const page = await ctx.newPage();
				await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				await expect(page.locator('.lower-third')).toContainText(/Ana/, { timeout: 30_000 });
				await expect(page.locator('.copy-slot.asleep')).toBeAttached({ timeout: 30_000 });
				const rows = await screenRows(host);
				// The copy that joined last.
				copyId = rows.filter((r) => !r.isTv).at(-1)?.id;
				await page.evaluate(() => document.fonts.ready.then(() => true));
				if (show === 'words') {
					// The fixture's lines run 7 s, so start the song over: the switch lands while a line and the next are up.
					await sendPlayerCommand(phone!, { cmd: 'restart' });
					await expect(page.locator('.lyrics .row.current')).toContainText(/tonight/, { timeout: 5_000 });
					await page.waitForTimeout(900);
				}
				return page;
			},
			trigger: async (page) => {
				await screenAct(host!, 'show', copyId!, { shows: show });
				await expect(page.locator('.lower-third')).toHaveCount(0);
			},
			// What stays on screen through the change: the words, or the board that replaces them.
			subject: show === 'words' ? '.lyrics' : '.board',
			only: '.lower-third, .lower-third *, .stage-join, .stage-join *, .stage-bg, .words-next, .board, .board *'
		};
	};
}

const SCENARIOS: Record<string, Make> = {
	'spotlight-enter-390': spotlightStory('enter', { width: 390, height: 844 }),
	'spotlight-enter-320': spotlightStory('enter', { width: 320, height: 568 }),
	'spotlight-enter-tv': spotlightStory('enter', { width: 1920, height: 1080 }),
	'spotlight-handoff-390': spotlightStory('handoff', { width: 390, height: 844 }),
	'spotlight-handoff-320': spotlightStory('handoff', { width: 320, height: 568 }),
	'spotlight-handoff-tv': spotlightStory('handoff', { width: 1920, height: 1080 }),
	'spotlight-guide-390': spotlightStory('guide', { width: 390, height: 844 }),
	'spotlight-guide-320': spotlightStory('guide', { width: 320, height: 568 }),
	'spotlight-guide-tv': spotlightStory('guide', { width: 1920, height: 1080 }),
	'tv-copy-chip-wake': tvCopyChip('wake'),
	'tv-copy-chip-sleep': tvCopyChip('sleep'),
	'tv-copy-offline': tvCopyOffline(1920, 1080),
	'tv-copy-offline-390': tvCopyOffline(390, 844),
	'tv-copy-offline-320': tvCopyOffline(320, 568),
	'tv-song-failed': tvFailedBand(),
	'tv-song-failed-to-card': songFailed(true),
	/** The attract phrase swap: `{#key attractPhrase}` remounts the line and `phrase-fade` plays, every 8 s. */
	'tv-attract-phrase': (browser, world) => ({
		name: 'tv-attract-phrase',
		what: 'TV attract screen: the headline phrase rotating every 8 s: a cut, then phrase-fade (600 ms ease-out, a declared exception to the tokens)',
		stepMs: 33,
		scale: 0.5,
		columns: 5,
		// The clock is 8 s from mount, so the first change can be most of that away.
		startTimeoutMs: 9_500,
		open: async (opts) => {
			const ctx = await browser.newContext({
				...opts,
				viewport: { width: 1920, height: 1080 },
				baseURL: world.baseURL
			});
			await ctx.addCookies([world.tvCookie]);
			const page = await ctx.newPage();
			await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
			await expect(page.locator(SEL.attract)).toBeVisible();
			await expect(page.locator(SEL.stageHeadline)).toBeVisible();
			await page.evaluate(() => document.fonts.ready.then(() => true));
			// Let the mount's own phrase-fade finish, so the caught animation is the NEXT swap.
			await page.waitForTimeout(700);
			await page.evaluate(
				() =>
					((window as unknown as { __phrase0: string }).__phrase0 =
						document.querySelector('.phrase-line')!.textContent!)
			);
			return page;
		},
		// Nothing to press — the TV's own clock is the trigger. Waiting for the text to move is what lets the
		// reduced run PROVE the clock is off: there, this times out and the phrase is still the first one.
		trigger: async (page) => {
			await page
				.waitForFunction(
					() =>
						document.querySelector('.phrase-line')?.textContent !==
						(window as unknown as { __phrase0: string }).__phrase0,
					null,
					{ timeout: 9_000, polling: 'raf' }
				)
				.catch(() => {});
		},
		only: '.phrase-line',
		subject: '.phrase-line',
		literalsAllowed: {
			match: 'phrase-fade on div.phrase-line: literal timing 0.6s',
			reason: 'a slower swap for a screen nobody is acting on (tv/TvAttract.svelte)'
		},
		observe: (page) =>
			page.evaluate(() => ({
				phraseBefore: (window as unknown as { __phrase0: string }).__phrase0,
				phraseAfter: document.querySelector('.phrase-line')?.textContent,
				changed:
					document.querySelector('.phrase-line')?.textContent !==
					(window as unknown as { __phrase0: string }).__phrase0,
				lineNodes: document.querySelectorAll('.phrase-line').length
			})),
		stripClip: async (page) => {
			const box = await page.locator('.attract .phrase-box').boundingBox();
			return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined;
		}
	}),

	// The old dock's and /queue's rows went with them (the old dock's removal): `phone-stalled-retry` (/queue's dead
	// card), `phone-on-deck-heads-up` and `phone-queue-on-deck-to-up-*` (/queue's On deck card), `phone-processing-bar`
	// (/queue's processing card), `phone-reorder-held-*` (/queue's rows), and the dock's `phone-cheers-*`,
	// `phone-dock-idle` and `phone-dock-offline`. The new screens' own probes film their successors.

	'phone-welcome-back-390': welcomeBack(390),
	'phone-welcome-back-320': welcomeBack(320),
	'phone-host-reset-dialog-390': hostResetDialog(390),
	'phone-host-reset-dialog-320': hostResetDialog(320),

	// `phone-tab-left-*` and `phone-tab-adopted-*` went with the switch (#2007): both are cuts, and
	// probe/one-phone-one-singer shoots them on the new screens (`phone-tab-left-*`, `phone-tab-adopted-*`).

	/** "Make this the TV", seen from the OLD TV mid-song: a second /tv claims the seat and the old TV's chip appears, as
	 *  a CUT. Each run seats a fresh old TV (claiming from it when the last run left the seat elsewhere) and opens a
	 *  fresh copy to tap from, with the long track playing (re-queued when it has ended). */
	'tv-copy-claim': (browser, world, cleanup) => {
		let phone: Page | undefined;
		let copy: Page | undefined;
		const tvAt = async (opts: BrowserContextOptions) => {
			const ctx = await browser.newContext({
				...opts,
				viewport: { width: 1920, height: 1080 },
				baseURL: world.baseURL
			});
			cleanup(() => ctx.close());
			const page = await ctx.newPage();
			// The server's first `tv:seat` answer, so "is this a copy?" is read after it is known, not raced.
			const seat = firstSeat(page);
			await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
			return { page, mine: await seat };
		};
		return {
			name: 'tv-copy-claim',
			what: 'TV 1920x1080 mid-song, the screen that IS the TV: a second /tv taps "Make this the TV", and this screen turns into the copy. Its chip appears as a CUT',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!phone) {
					const worker = await startFakeWorker(world, { seconds: LONG_TRACK.seconds });
					cleanup(() => worker.stop());
					phone = await world.openPhone('Ana');
					await readySong(world, phone, 'long');
					// Once: the Now bar's line is always there, so it can't say whether her song was queued.
					await queueReady(phone, 'long');
				}
				await expect(phone.locator(SEL.npStripTitle)).toContainText(/long/i, { timeout: 30_000 });
				const old = await tvAt(opts);
				if (!old.mine) await old.page.getByRole('button', { name: 'Make this the TV' }).click();
				await expect(old.page.locator('.copy-chip')).toHaveCount(0);
				await expect(old.page.locator('.lower-third')).toContainText(/Ana/, { timeout: 30_000 });
				// Past the song-intro card, so the strip shows the chip and nothing else changing.
				await expect(old.page.locator(SEL.stateNext)).toHaveCount(0, { timeout: 15_000 });
				copy = (await tvAt(opts)).page;
				await expect(copy.locator('.copy-chip')).toBeVisible();
				return old.page;
			},
			trigger: async (page) => {
				await copy!.getByRole('button', { name: 'Make this the TV' }).click();
				await expect(page.locator('.copy-chip')).toBeVisible();
			},
			// The chip the old TV gains: on screen in every frame after the tap.
			subject: '.copy-chip',
			only: '.copy-chip, .copy-chip *'
		};
	},
	'tv-words-only': tvLayout('words'),
	'tv-up-next': tvLayout('board'),
	'tv-lyrics-fix': (browser, world, cleanup) => {
		let phone: Page | undefined;
		let tv: BrowserContext | undefined;
		cleanup(async () => tv?.close());
		let mediaId = '';
		let run = 0;
		const base = (i: number) => `line ${i} of the song`;
		const save = async (text: (i: number) => string) => {
			const audit = await (await phone!.request.get(`/api/audit/${mediaId}`)).json();
			const rev = (audit.media?.lyricsEditRev ?? 0) as number;
			const lines = Array.from({ length: 40 }, (_, i) => ({ text: text(i) }));
			const res = await saveWords(phone!.request, mediaId, lines, rev);
			expect(res.status(), await res.text()).toBe(200);
		};
		return {
			name: 'tv-lyrics-fix',
			what: 'TV 1920x1080, song paused mid-way: the host fixes two upcoming lines on their phone; those two rows fade in with the new words (lyrics-arrive, --motion-base, opacity only) and nothing else moves',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 12_000,
			open: async (opts) => {
				if (!phone) {
					const worker = await startFakeWorker(world, { seconds: LONG_TRACK.seconds });
					cleanup(() => worker.stop());
					phone = await world.openPhone('Ana');
					await world.becomeHost(phone);
					await readySong(world, phone, 'long');
					mediaId = (await world.awaitDemoTrack('long')).id;
					// Once: the Now bar's line is always there, so it can't say whether her song was queued.
					await queueReady(phone, 'long');
				}
				// One TV at a time, so each run's screen is the TV and not a copy.
				await tv?.close();
				tv = await browser.newContext({ ...opts, viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
				const page = await tv.newPage();
				const seat = firstSeat(page);
				await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				// The last run's screen may still hold the seat for its grace; this one takes it.
				if (!(await seat)) await page.getByRole('button', { name: 'Make this the TV' }).click();
				await expect(page.locator('.copy-chip')).toHaveCount(0);
				await page.mouse.click(960, 540);
				await expect(page.locator(SEL.stateNext)).toHaveCount(0, { timeout: 30_000 });
				// The last run paused on its fix.
				await sendPlayerCommand(phone, { cmd: 'play' });
				await save(base);
				await expect(page.locator(SEL.lyricsRowCurrent)).toContainText('of the song', { timeout: 20_000 });
				// The last take's rows go back to `base` as a fix of their own: landed here, it cannot pass for this run's.
				await expect(page.locator(SEL.lyricsRow, { hasText: 'fixed words' })).toHaveCount(0, { timeout: 20_000 });
				return page;
			},
			trigger: async (page) => {
				run++;
				// Paused first (#1545): the fix takes a re-time and, while playing, a gap between lines to land, seconds
				// on a busy host, and a playing song had by then scrolled the two rows it fixed off the top. Paused, the
				// fix lands as it arrives (no gap to wait for) on rows that are still where they were picked.
				await sendPlayerCommand(phone!, { cmd: 'pause' });
				const rows = page.locator(SEL.lyricsRow);
				const now = await rows.evaluateAll((els) => els.findIndex((el) => el.classList.contains('current')));
				// The two lines after next, so neither becomes the sung row inside the fade.
				await save((i) => (i === now + 2 || i === now + 3 ? `fixed words, take ${run}` : base(i)));
				// THIS take on screen, not any fresh row. Delivered means on screen: the re-time comes first, which Reduce
				// Motion cannot see.
				await expect(page.locator('.lyrics .row.fresh', { hasText: `take ${run}` }).first()).toBeInViewport({
					timeout: 12_000
				});
			},
			subject: '.lyrics .row.fresh',
			only: '.lyrics .row.fresh'
		};
	},
	'tv-chorus-cue': (browser, world, cleanup) => {
		let phone: Page | undefined;
		let tv: BrowserContext | undefined;
		cleanup(async () => tv?.close());
		const chorus = ['Sing it out loud', 'Everybody now', 'This one is ours'];
		return {
			name: 'tv-chorus-cue',
			what: 'TV 1920x1080 mid-song (proposal 38): the chorus switch on, on the line before the chorus "Chorus" fades in over the row that opens it (opacity, --motion-base: 0.25 s), and the chorus rows are the room gold while the singer leads the wipe',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 12_000,
			open: async (opts) => {
				if (!phone) {
					const worker = await startFakeWorker(world, { seconds: ROOM_SCREEN_TRACK.seconds });
					cleanup(() => worker.stop());
					phone = await world.openPhone('Ana');
					await world.becomeHost(phone);
					await readySong(world, phone, 'room-screen');
					const mediaId = (await world.awaitDemoTrack('room-screen')).id;
					// Three verse lines then the chorus, on the fake worker's 0.8 s grid, for as long as the runs need.
					const lines = Array.from({ length: 200 }, (_, i) => ({
						text: i % 6 < 3 ? `Verse ${Math.floor(i / 6) + 1} line ${(i % 6) + 1}` : chorus[(i % 6) - 3]!
					}));
					const audit = await (await phone.request.get(`/api/audit/${mediaId}`)).json();
					const rev = (audit.media?.lyricsEditRev ?? 0) as number;
					const res = await saveWords(phone.request, mediaId, lines, rev);
					expect(res.status(), await res.text()).toBe(200);
					// Off by default (#1513): the host turns it on.
					expect((await phone.request.put('/api/room/settings', { data: { patch: { tvChorus: true } } })).ok()).toBe(
						true
					);
					// Once: the Now bar's line is always there, so it can't say whether her song was queued.
					await queueReady(phone, 'room-screen');
				}
				await tv?.close();
				tv = await browser.newContext({ ...opts, viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
				const page = await tv.newPage();
				const seat = firstSeat(page);
				await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				// The last run's screen may still hold the seat for its grace; this one takes it.
				if (!(await seat)) await page.getByRole('button', { name: 'Make this the TV' }).click();
				await expect(page.locator('.copy-chip')).toHaveCount(0);
				await page.mouse.click(960, 540);
				// The last run paused on its cue.
				await sendPlayerCommand(phone, { cmd: 'play' });
				await expect(page.locator('.lyrics .row.chorus').first()).toBeAttached({ timeout: 30_000 });
				return page;
			},
			trigger: async (page) => {
				// The cue turns on as the line before a chorus starts; that edge is the trigger. The song pauses there, so
				// the line, and its cue, are still up while the frames are taken.
				await expect(page.locator('.lyrics .chorus-cue.on')).toHaveCount(0, { timeout: 12_000 });
				await expect(page.locator('.lyrics .chorus-cue.on')).toBeAttached({ timeout: 12_000 });
				await sendPlayerCommand(phone!, { cmd: 'pause' });
			},
			subject: '.lyrics .chorus-cue.on',
			only: '.lyrics .chorus-cue'
		};
	},
	'tv-song-intro': tvHandoff('in'),
	'tv-song-outro': tvHandoff('out'),
	'tv-lyrics-arrive': tvHandoff('arrive'),
	'tv-song-singer-change': tvHandoff('change'),

	/** The TV's cheers while two fans burst at the largest lyric scale: discs released 800 ms apart, each rising from
	 *  the bottom at a random x and swaying, behind the lyrics (#1467). A row about TIMING, so it also records in real
	 *  time: once at 6× CPU, and once with the first disc's first frame held 400 ms, which the seek run cannot show
	 *  (its timers are held, so it seeks one disc). Each run opens its own TV on the same paused song. */
	'tv-reaction-lane': (browser, world, cleanup) => {
		let fans: Page[] | undefined;
		let lastBurst = 0;
		return {
			name: 'tv-reaction-lane',
			what: 'TV 1920x1080 @300% lyrics: two fans’ cheers floating up from the bottom at random x, swaying, 800 ms apart from each disc’s first frame, under the lyrics and the corner (rise, --rise-ms; sway, --sway-ms)',
			stepMs: 80,
			// The whole stage at 0.22: with no frames lost to the lyrics fade (#1068), the real-time GIF holds ~45% more
			// frames, and at 0.4 it ran past the 1.5 MB cap. At 0.28 it sat on the cap even with every other frame dropped:
			// 365-381 frames by the box's load, so some runs crossed it (#1717). 0.24 still came within 10% of it.
			scale: 0.22,
			columns: 12,
			open: async (opts) => {
				if (!fans) {
					const room = await stage(world, 2);
					cleanup(() => room.worker.stop());
					await putRoom(room.star, { lyricsScalePct: MAX_LYRICS_SCALE_PCT });
					// Each run opens its own TV; this one would draw every disc a second time in the same browser.
					await room.tv.context().close();
					fans = room.fans;
				}
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				await ctx.addCookies([world.tvCookie]);
				// Each disc's x, rise and sway come from Math.random (Reactions.svelte), so the GIF's size did too, and it
				// crossed the cap on some runs (#1717). A fixed seed (mulberry32) draws the same discs every run.
				await ctx.addInitScript(() => {
					let s = 0x1717;
					Math.random = () => {
						s = (s + 0x6d2b79f5) | 0;
						let t = Math.imul(s ^ (s >>> 15), 1 | s);
						t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
						return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
					};
				});
				const page = await ctx.newPage();
				await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				await page.locator(SEL.tvConnected).waitFor({ state: 'attached' });
				await expect(page.locator(SEL.lyricsRow).first()).toBeAttached({ timeout: 25_000 });
				await page.mouse.move(1, 1);
				await page.evaluate(() => document.fonts.ready.then(() => true));
				await page.waitForTimeout(Math.max(0, lastBurst + BUCKET_REFILL_MS - Date.now()));
				return page;
			},
			trigger: async (page) => {
				lastBurst = Date.now();
				await burst(fans!);
				await page.locator(SEL.tvReaction).first().waitFor({ state: 'attached', timeout: 5_000 });
			},
			only: SEL.tvReaction,
			// The lane, not a disc: each disc fades out and is removed by design, the lane stays.
			subject: SEL.tvReactionLane,
			// The release timer would put more discs into a paused seek; held, it seeks one disc's rise.
			holdTimers: true,
			// The whole stage: the discs rise anywhere across it.
			gifClip: async () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
			// The rise and the sway, one exact line each (the keyframe names before them carry Svelte's per-file hash).
			literalsAllowed: {
				match: [
					'-rise var(--rise-ms) linear forwards is not a var(--motion-*) token',
					'-sway var(--sway-ms) ease-in-out var(--phase-ms) infinite alternate is not a var(--motion-*) token'
				],
				reason: 'the rise and the sway are randomised per disc in script (tv/Reactions.svelte)'
			},
			// No `avoid`: discs cross the lyrics and the corner by design, on a tier below them.
			realtime: {
				each: SEL.tvReaction,
				lateFirstFrameMs: 400,
				windowMs: 7_000
			}
		};
	}
};

/** The TV's "Now singing" card at a change of singer, which since #974 is every change, not only the first song.
 *  Ana sings caroline on this TV with Maya next (and Theo after, for `change`); Ana's skip hands the room to Maya
 *  and the card takes over the screen for the intro hold. Each run drains the room and starts Ana's song again, past
 *  her own card.
 *  - `in`: the card fading in as Ana skips, its lines rising into place.
 *  - `out`: the hold ending: the card fades out, starting --motion-base + --motion-fast before the hold ends.
 *  - `arrive`: the same moment, for the reel: once the card has gone the lyrics fade in, up when the song starts.
 *  - `change`: the room moves on to Theo while Maya's card is still coming up: only the lines rise again, and the
 *    layer (the scrim) never dips. */
function tvHandoff(phase: 'in' | 'out' | 'arrive' | 'change'): Make {
	return (browser, world, cleanup) => {
		let ana: Page | undefined;
		let maya: Page | undefined;
		let theo: Page | undefined;
		/** `change`: the entry Ana's probe socket named before her skip, so the trigger can wait for it to move on. */
		let anaEntry: string | null = null;
		const name = {
			in: 'tv-song-intro',
			out: 'tv-song-outro',
			arrive: 'tv-lyrics-arrive',
			change: 'tv-song-singer-change'
		}[phase];
		// `out` and `arrive` open the same way: Maya's card up at full.
		const exit = phase === 'out' || phase === 'arrive';
		const what = {
			in: 'TV 1920x1080: the "Now singing" card for Maya as Ana skips to her, the handoff on every change of singer: the layer fades in and the lines rise one --tv-space-4xl into place (--motion-slow, ease-out)',
			out: 'TV 1920x1080: the hold ending: Maya’s card fades out (--motion-base, ease, the player slots’ crossfade), starting --motion-base + --motion-fast before the hold ends so it has gone when her song starts; the words do not move. The edge progress line, hidden under the card, fades back in on the same curve (--motion-base, ease); the lower third cuts back in',
			arrive:
				'TV 1920x1080: once Maya’s card has gone, her lyrics fade in (lyrics-arrive, --motion-fast, ease-out, opacity only) in the hold’s last moment, so card text never draws over lyric text and the first line is readable when the song starts, as on main',
			change:
				'TV 1920x1080: the room moves on to Theo while Maya’s card is coming up: only the new lines rise in (--motion-slow); the layer’s opacity never drops (observed.layerOpacity)'
		}[phase];
		const layerOpacity = (page: Page) =>
			page.evaluate(() => {
				const el = document.querySelector('.takeover-layer');
				return el ? Number(getComputedStyle(el).opacity) : null;
			});
		return {
			name,
			what,
			stepMs: exit ? 16 : 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!ana || !maya || !theo) {
					// 36 s stems, so Ana's song is still on at the trigger however slowly the TV page opens. Real-length
					// lyric lines: with one word a line nothing can meet the card, so overlap 0 would mean nothing.
					const worker = await startFakeWorker(world, { seconds: LONG_TRACK.seconds, longLyricLines: true });
					cleanup(() => worker.stop());
					ana = await world.openPhone('Ana');
					maya = await world.openPhone('Maya');
					theo = await world.openPhone('Theo');
					await readySong(world, ana, 'caroline');
					await readySong(world, ana, 'believin');
				}
				// These rows are the suite's critical path (~45 s each, `liveMs` ~25 s): each of their 5 opens drains the
				// room (a skip per song, each waited out) and then waits out Ana's own "Now singing" card. The 36 s stems are not the cost;
				// shortening them lets Ana's song end before the trigger under load.
				await drain(ana);
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				await ctx.addCookies([world.tvCookie]);
				const page = await ctx.newPage();
				await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
				await expect(page.locator(SEL.lobby)).toBeVisible();
				await queueReady(ana, 'caroline');
				await queueReady(maya, 'believin');
				if (phase === 'change') await queueReady(theo, 'caroline');
				// Ana's own card comes and goes: the run opens on her song, with Maya next.
				await expect(page.locator(SEL.takeoverShown)).toHaveCount(1, { timeout: 30_000 });
				await expect(page.locator(SEL.stateNext)).toHaveCount(0, { timeout: 15_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				if (phase === 'in') return page;
				// The skip's socket opens now, so the `change` skip lands inside Maya's fade-in rather than after it.
				if (phase === 'change') {
					await sendPlayerCommand(ana, { cmd: 'play' });
					anaEntry = await ana.evaluate(() => (window as unknown as { probeCurrent?: string }).probeCurrent ?? null);
				}
				await transportTap(ana, 'skip');
				await expect(page.locator(SEL.stateNext)).toContainText('Maya', { timeout: 30_000 });
				// The exit's `before` frame is the card at full, not one still fading in: the name is in the page from the
				// card's first frame.
				if (exit) await expect.poll(() => layerOpacity(page)).toBe(1);
				return page;
			},
			trigger: async (page) => {
				if (phase === 'in') {
					await transportTap(ana!, 'skip');
					await expect(page.locator(SEL.takeoverShown)).toHaveCount(1, { timeout: 30_000 });
				} else if (phase === 'out') {
					// The hold's own clock is the trigger, as on a night: its exit lead drops the layer's `shown`.
					await expect(page.locator(SEL.takeoverShown)).toHaveCount(0, { timeout: 15_000 });
				} else if (phase === 'arrive') {
					// The same clock, then the reel mounting once the card has gone.
					await expect(page.locator(SEL.takeoverShown)).toHaveCount(0, { timeout: 15_000 });
					await page.locator(SEL.lyrics).waitFor({ state: 'attached', timeout: 10_000 });
				} else {
					// Names Maya's entry, the one the server says is current: no phone strip and no settle window. The probe
					// socket follows the server's `playback:state`, so under load it can still name Ana's song for a moment:
					// wait until it has moved on, or the skip is dropped as stale.
					await ana!.waitForFunction(
						(was) => {
							const now = (window as unknown as { probeCurrent?: string | null }).probeCurrent;
							return !!now && now !== was;
						},
						anaEntry,
						{ polling: 'raf', timeout: 10_000 }
					);
					await sendPlayerCommand(ana!, { cmd: 'skip' });
					await expect(page.locator(SEL.stateNext)).toContainText('Theo', { timeout: 30_000 });
				}
			},
			// `arrive` catches only the reel, so the card's exit runs live and the reel can mount: a caught (paused) exit
			// fade never ends, and the reel waits for it. One seek row cannot hold both: its caught set is fixed when
			// the trigger resolves.
			// The exit also catches the edge progress line the card hid, which fades back in with it (proposal 23); the
			// lower third cuts back, so it is not caught.
			only:
				phase === 'arrive'
					? SEL.lyrics
					: phase === 'out'
						? '.takeover-layer, .state-next, .state-next *, .edgebar'
						: '.takeover-layer, .state-next, .state-next *',
			// The exit's subject is the stage: the card ends at opacity 0 by design, and the lyrics come in only after it.
			subject: phase === 'out' ? SEL.tvRoot : phase === 'arrive' ? SEL.lyrics : '.state-next',
			// The card's intro hold is a wall-clock timeout (`interstitialTimer`, tv/+page.svelte): it would take the
			// card away between seeked frames. The exit's trigger is the hold's exit LEAD, --motion-base + --motion-fast
			// before the hold ends, so `out` holds it too. `arrive` catches the reel alone: the card's exit
			// runs live there, and the reel comes up once it has finished.
			holdTimers: phase !== 'arrive',
			// The card's lines against the corner card and the current line's words: they must never meet, nor two
			// cards' lines (a doubled card). Words, not `.row`: a row is a full-width block whose text is centred, so its
			// box meets the left-aligned card on every exit frame though no glyph does. shortcut: the other rows have
			// no text-tight box, so only the sung line is checked; give rows an inline wrapper if that ever matters.
			// The late run blocks the card's first frame, which the seek run cannot show. The probe
			// (tv-handoff-motion) checks every lyric row's text per frame; this pass checks the sung line's words.
			// EXCEPTION to UI checklist item 11 (blank 0), this row only, ruled in #1018's review by its CAUSE, not a
			// count: on `tv-song-singer-change`, blank frames are accepted only while the scrim is up and before Theo's
			// re-rise starts, with that delay (`firstFrameMs`) ≤ 200 ms at 6×. In the late run, blank frames inside the
			// tool's injected 400 ms stall are accepted if the scrim is up and Theo's rise starts within 100 ms of the
			// stall ending (`firstFrameMs` ≤ 500). Anything else blank is a fail. That is the
			// swap: Maya's lines unmount and Theo's mount at `card-rise`'s from-opacity 0, with the scrim up the whole time
			// (the probe pins that the layer never dips). Getting it to 0 would mean a doubled card or a rise that does
			// not start from 0. If a real TV shows it as a blink, give the rise a non-zero from-opacity.
			// `arrive` has none: the outro row's real-time window already runs through the reel's arrival.
			realtime:
				phase === 'arrive'
					? undefined
					: {
							each: '.state-next .up-label, .state-next .up-name, .state-next .up-song',
							avoid: '.corner, .lyrics .word',
							lateFirstFrameMs: 400,
							// The exit's trigger waits out the rest of the hold, which a 6× throttle stretches past a second.
							...(phase === 'out' ? { windowMs: 3_000 } : {})
						},
			observe: async (page) => ({
				cardText: await page.evaluate(() => document.querySelector('.state-next')?.textContent?.trim() ?? null),
				layerShown: (await page.locator(SEL.takeoverShown).count()) > 0,
				layerOpacity: await layerOpacity(page),
				lyrics: (await page.locator(SEL.lyrics).count()) > 0
			})
		};
	};
}

function register(name: string, make: Make) {
	// An anonymous describe per row, so a row's `test.use` reaches its own test and no other.
	test.describe(() => {
		// The tuple form: Playwright reads any array whose second item is an object as `[value, options]`.
		if (LIBRARY[name]) test.use({ demoLibrary: [LIBRARY[name], { scope: 'test' }] });
		if (NEW_TV.has(name)) test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });
		test(`motion ${name}`, async ({ browser, world }, testInfo) => {
			test.setTimeout(180_000);
			const cleanups: (() => Promise<unknown>)[] = [];
			const t = Date.now();
			try {
				const result = await captureMotion(
					browser,
					make(browser, world, (fn) => cleanups.push(fn)),
					// One fixed folder per row rather than Playwright's per-test dirs. Still under outputDir, so the next
					// Playwright run empties it: copy it out or set MOTION_OUT.
					process.env.MOTION_OUT ?? join(testInfo.project.outputDir, 'motion')
				);
				const declared = (result.metrics.declared as unknown[]).length;
				const tokens = result.metrics.tokens as { problems: string[] };
				testInfo.annotations.push({ type: 'motion', description: `${result.dir} in ${Date.now() - t} ms` });
				for (const [file, { path }] of Object.entries(result.files)) await testInfo.attach(file, { path });
				// The one thing this spec asserts: the capture saw what this row says is there.
				if (CUTS.has(name)) expect(declared, `${name}: motion appeared; take it out of CUTS`).toBe(0);
				else expect(declared, `${name}: no animation was caught after the trigger`).toBeGreaterThan(0);
				// Check 3 and the colour half of check 8: what the CSS authored, not what it measured.
				expect(tokens.problems, `${name}: literal durations, delays or colours`).toEqual([]);
				// Every frame after the trigger shows what the row is about; one that does not captured something else.
				expect(result.metrics.subject, `${name}: frames without the subject, in ms after the trigger`).toMatchObject({
					missingMs: { seek: [], reduced: [] }
				});
				// A real-time run that never saw what it measures, or a late run whose stall never ran, proves nothing.
				const realtime = (result.metrics.realtime ?? {}) as Record<string, RealtimeReport>;
				for (const [run, r] of Object.entries(realtime)) {
					expect(r.travelPx.each.length, `${name} ${run}: no \`each\` element was on screen`).toBeGreaterThan(0);
					// A throttled run whose busy loop did not slow down ran at full speed: it proves nothing about load.
					if (r.throttle > 1)
						expect(
							r.throttleRatio,
							`${name} ${run}: the ${r.throttle}× CPU throttle did not take`
						).toBeGreaterThanOrEqual(r.throttle / 3);
					if (run !== 'realtime-late') continue;
					expect(r.stall, `${name} ${run}: the stall never ran`).not.toBeNull();
					// A stall at the mount that did not make a first frame late did not hold the thread.
					if (r.stall!.at === 'mount')
						expect(r.firstFrameMs.worst, `${name} ${run}: no first frame was late`).toBeGreaterThanOrEqual(r.stall!.ms);
				}
			} finally {
				for (const fn of cleanups) await fn();
			}
		});
	});
}

const isStory = (name: string) => name.startsWith('spotlight-');
// shortcut: one `vite dev` at a time keeps the story rows from reloading each other's pages (they share
// `.svelte-kit/`). Running the `spotlight` probe in the same invocation still starts a second one.
test.describe('spotlight story', () => {
	test.describe.configure({ mode: 'serial' });
	test.afterAll(async () => (await storyGallery)?.stop());
	for (const [name, make] of Object.entries(SCENARIOS)) if (isStory(name)) register(name, make);
});
for (const [name, make] of Object.entries(SCENARIOS)) if (!isStory(name)) register(name, make);
