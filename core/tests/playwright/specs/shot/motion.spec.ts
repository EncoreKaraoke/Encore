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
import { putRoom, rawReact } from '../../world/reactions';
import { DEMO_LIBRARY } from '../../world/seed';
import { sendPlayerCommand, serverPlayback, stageClear } from '../probe/audio-probe-support';
import { join } from 'node:path';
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
	// The new TV changes role and words at once, and T-06's band leaves with no exit: no transition (T-13, T-14, T-04).
	'tv-song-failed-to-card',
	'tv-words-only',
	'tv-up-next',
	'tv-lyrics-fix',
	'phone-tab-left-390',
	'phone-tab-left-320',
	'phone-tab-adopted-390',
	'phone-tab-adopted-320'
]);

/** A track longer than the 30 s heads-up window, so the on-deck row can cross it. The fixture's own are 8 s. */
const LONG_TRACK = { file: 'long-take.wav', seconds: 36, hz: [196, 246.94, 293.66] };
/** A song every run of a copy's layout rows fits inside. */
const ROOM_SCREEN_TRACK = { file: 'room-screen-take.wav', seconds: 240, hz: [174.61, 220, 261.63] };
/** Rows that boot their core with more than the demo library. */
const LIBRARY: Record<string, typeof DEMO_LIBRARY> = {
	'tv-words-only': [...DEMO_LIBRARY, ROOM_SCREEN_TRACK],
	'tv-up-next': [...DEMO_LIBRARY, ROOM_SCREEN_TRACK],
	'tv-lyrics-fix': [...DEMO_LIBRARY, LONG_TRACK]
};

/** Rows on the new TV (`/tv?ui=next`, preview on until the TV switch). */
const NEW_TV = new Set([
	'tv-song-failed',
	'tv-song-failed-to-card',
	'tv-words-only',
	'tv-up-next',
	'tv-lyrics-fix',
	'tv-reaction-lane'
]);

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

/** The new TV's scene root, which carries the screen (`data-screen`) and the connection. */
const SCENE = 'main.scene[data-ui="enc-tv"]';

/** The new TV in `ctx` (with the world's cookie it is the room's screen; without, a copy), online and past T-07 when
 *  headless Chromium leaves its sound context suspended (the world's openTv presses it the same way). */
async function openNewTv(ctx: BrowserContext, world: World): Promise<Page> {
	const page = await ctx.newPage();
	await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	await expect(page.locator(SCENE)).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	const t07 = page.locator('[data-screen="T-07"] button');
	if (
		await t07.waitFor({ timeout: 1_500 }).then(
			() => true,
			() => false
		)
	)
		await t07.click();
	return page;
}

/** A song that won't play (proposal 11) on the new TV (T-06): Maya skips onto Theo's dead file, and the notice band "Theo's song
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

/** A song that won't play on the new TV: Maya skips onto Theo's dead file and the "couldn't play" band (T-06) comes
 *  down over T-04. The band is the next song's wait (no T-03 after a failure, player.ts), so when it goes Ana's song is
 *  on: the band unmounts with no exit, a CUT. Each run drains the room, and Theo takes his held turn off with the
 *  queue's ✕ to queue it again. */
function tvFailedToNext(): Make {
	return (browser, world, cleanup) => {
		let ph: { maya: Page; theo: Page; ana: Page } | undefined;
		let theoMedia = '';
		let dead = false;
		// T-06 sits over the scene, beside it, not in it.
		const BAND = '[data-region="band"]';
		return {
			name: 'tv-song-failed-to-card',
			what: 'New TV 1920x1080: "Theo’s song couldn’t play" over the stage (T-06), then the band goes and Ana’s song is on, as a CUT (the band has no exit)',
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
				cleanup(() => ctx.close());
				// The room's screen: a copy's failure moves nothing.
				await ctx.addCookies([world.tvCookie]);
				await ctx.route(`**/*${theoMedia}*`, (r) => r.fulfill({ status: 404, body: '' }));
				const page = await openNewTv(ctx, world);
				await mayaThenTheo(ph);
				await queueReady(ph.ana, 'prayer');
				await expect(page.locator(`${SCENE}[data-screen="T-04"]`)).toBeVisible({ timeout: 30_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				dead = true;
				await transportTap(ph.maya, 'skip');
				await expect(page.locator(SEL.tvBandFailed)).toBeVisible({ timeout: 30_000 });
				return page;
			},
			// The band's own hold ends it; Ana's song is the one on stage once it has gone.
			trigger: async (page) => {
				await expect(page.locator(BAND)).toHaveCount(0, { timeout: 15_000 });
				await expect(page.locator(`${SCENE}[data-screen="T-04"]`)).toContainText(/prayer/i);
			},
			subject: `${SCENE}[data-screen="T-04"]`,
			only: `${BAND}, ${BAND} *`
		};
	};
}

/** A copy mid-song set to a layout from the host's Screens page (proposal 34), on the new TV: the copy's T-04 gives way
 *  to T-14 (Words only) or T-13 (Up next), as a CUT. A fresh copy per run, so each opens showing everything. */
function tvLayout(show: 'words' | 'board'): Make {
	return (browser, world, cleanup) => {
		let host: Page | undefined;
		let copyId: string | undefined;
		const screen = show === 'words' ? 'T-14' : 'T-13';
		const shown = `${SCENE}[data-screen="${screen}"] ${show === 'words' ? '[data-words] .body' : '.board'}`;
		return {
			name: show === 'words' ? 'tv-words-only' : 'tv-up-next',
			what:
				show === 'words'
					? 'New TV 1920x1080, a copy mid-song: the host picks Words only on the Screens page, and T-04 gives way to the words (T-14) as a CUT'
					: 'New TV 1920x1080, a copy mid-song with three turns queued: the host picks Up next on the Screens page, and T-04 gives way to the board (T-13) as a CUT',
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
					const phone = await world.openPhone('Ana');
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
					const real = await openNewTv(seat, world);
					await expect(real.locator(`${SCENE}[data-screen="T-04"]`)).toBeVisible({ timeout: 30_000 });
					host = await world.openPhone('Host');
					await world.becomeHost(host);
				}
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				const page = await openNewTv(ctx, world);
				await expect(page.locator(`${SCENE}[data-screen="T-04"]`)).toBeVisible({ timeout: 30_000 });
				// The copy that joined last.
				await expect.poll(async () => (await screenRows(host!)).filter((r) => !r.isTv).length).toBeGreaterThan(0);
				copyId = (await screenRows(host)).filter((r) => !r.isTv).at(-1)?.id;
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				await screenAct(host!, 'show', copyId!, { shows: show });
				await expect(page.locator(shown)).toBeVisible();
			},
			subject: shown,
			// Not what follows the playhead, which runs for the whole song (T-14's line wipe, T-13's song bar), nor
			// T-14's "catching up" spinner, which turns while a copy's clock settles.
			only: `${shown}, ${shown} :not(.ly-wipe, .ly-fill, .bar .fill)`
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
	'tv-song-failed': tvFailedBand(),
	'tv-song-failed-to-card': tvFailedToNext(),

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
		const LY = `${SCENE}[data-screen="T-04"] p.ly`;
		return {
			name: 'tv-lyrics-fix',
			what: 'New TV 1920x1080, song paused mid-way: the host fixes the two lines after the current one on their phone; T-04 swaps those rows to the new words in place, as a CUT, and nothing else moves',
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
				// One TV at a time, so each run's screen is the room's TV.
				await tv?.close();
				tv = await browser.newContext({ ...opts, viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
				await tv.addCookies([world.tvCookie]);
				const page = await openNewTv(tv, world);
				// The last run paused on its fix.
				await sendPlayerCommand(phone, { cmd: 'play' });
				await save(base);
				await expect(page.locator(`${LY}[data-role="cur"]`)).toContainText('of the song', { timeout: 30_000 });
				// The last take's rows go back to `base` as a fix of their own: landed here, it cannot pass for this run's.
				await expect(page.locator(LY, { hasText: 'fixed words' })).toHaveCount(0, { timeout: 20_000 });
				return page;
			},
			trigger: async (page) => {
				run++;
				// Paused first (#1545), so the two rows fixed are still the two after the current one when the fix lands.
				await sendPlayerCommand(phone!, { cmd: 'pause' });
				const cur = (await page.locator(`${LY}[data-role="cur"]`).textContent()) ?? '';
				const now = Number(/line (\d+) of the song/.exec(cur)?.[1]);
				expect(Number.isInteger(now), `the current line reads "${cur}"`).toBe(true);
				await save((i) => (i === now + 1 || i === now + 2 ? `fixed words, take ${run}` : base(i)));
				await expect(page.locator(LY, { hasText: `take ${run}` }).first()).toBeVisible({ timeout: 12_000 });
			},
			// The lyrics block, on screen in every frame. A CUT: nothing in it animates.
			subject: `${SCENE}[data-screen="T-04"] .lyrics`,
			only: `${LY}, ${LY} *`
		};
	},
	'tv-song-intro': tvHandoff('in'),
	'tv-song-outro': tvHandoff('out'),
	'tv-lyrics-arrive': tvHandoff('arrive'),
	'tv-song-singer-change': tvHandoff('change'),

	/** The new TV's cheer lane (T-04's CheerLayer) while two fans clap at once: one chip in flight up the lane, with
	 *  the other clap on it as "+1" (TVS-24). A row about TIMING, so it also records
	 *  at 6× CPU. No late-first-frame run: the flight is WAAPI (`node.animate`), which fires no `animationstart` for the
	 *  real-time trace to time a first frame from. Each run opens its own TV on the same paused song. */
	'tv-reaction-lane': (browser, world, cleanup) => {
		let star: Page | undefined;
		let fans: Page[] = [];
		let tv: BrowserContext | undefined;
		cleanup(async () => tv?.close());
		let lastBurst = 0;
		const LANE = `${SCENE}[data-screen="T-04"] .lane`;
		return {
			name: 'tv-reaction-lane',
			what: 'New TV 1920x1080, song paused: two fans clap at once; one chip (icon, first name and "+1" for the other clap) rises up the cheer lane right of the lyrics and fades (WAAPI translateY and opacity, `cheer` × 1.6 = 1.44 s)',
			stepMs: 80,
			scale: 0.5,
			columns: 8,
			open: async (opts) => {
				if (!star) {
					const worker = await startFakeWorker(world);
					cleanup(() => worker.stop());
					star = await world.openPhone('Star');
					// Two colours (G-01's slots), so the TV tells the fans apart.
					fans = [await world.openPhone('Fan 1', { stop: 1 }), await world.openPhone('Fan 2', { stop: 5 })];
					// Intro off: straight to T-04.
					await putRoom(star, { songIntroEnabled: false });
					await readySong(world, star, 'caroline');
					await queueReady(star, 'caroline');
				}
				await tv?.close();
				tv = await browser.newContext({ ...opts, viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
				await tv.addCookies([world.tvCookie]);
				const page = await openNewTv(tv, world);
				await expect(page.locator(LANE)).toBeVisible({ timeout: 30_000 });
				// Held still: the 8 s demo song would end inside the runs. Paused again each run is a no-op.
				await sendPlayerCommand(star, { cmd: 'pause' });
				await page.mouse.move(1, 1);
				await page.evaluate(() => document.fonts.ready.then(() => true));
				await page.waitForTimeout(Math.max(0, lastBurst + BUCKET_REFILL_MS - Date.now()));
				return page;
			},
			trigger: async (page) => {
				lastBurst = Date.now();
				await Promise.all(fans.map((fan) => rawReact(fan)));
				await page.locator(`${LANE} .chip.flight`).waitFor({ state: 'attached', timeout: 5_000 });
			},
			only: `${LANE} .chip.flight`,
			// The lane, not a chip: each chip is gone when its flight ends, the lane stays.
			subject: LANE,
			holdTimers: true,
			realtime: {
				each: `${LANE} .chip.flight`,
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
