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
import { lineOp, queueReady, readySong, singOnce, transportTap } from '../../world/actors';
import { helloRoom } from '../../world/frames';
import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { captureMotion, type MotionScenario } from '../../world/motion';
import type { RealtimeReport } from '../../world/motion-realtime';
import { rawReact } from '../../world/reactions';
import { DEMO_LIBRARY } from '../../world/seed';
import { seedGrabs } from '../../world/grabs';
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
	// A new screen powers down and flickers on since #3857 (TvApp); these stay on their screen: T-03 names the next
	// singer in place, and T-04 takes the next song in place as T-06's band goes, with no exit (its space is kept).
	// The rows whose lyric lines change (outro, words only, lyrics fix) glide them since #3684.
	'tv-song-singer-change',
	'tv-song-failed-to-card',
	// T-01 §10: at base "Joined" and the newcomer's chip appear and go in a frame; they flicker only with `glow-flicker`.
	'tv-attract-join',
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
/** Rows whose phones join without pressing Start the party, so the TV stays on T-01 (attract). */
const UNSTARTED = new Set(['tv-attract-join']);
/** Rows that seed Up for grabs (`seedGrabs`), whose past party's plays must outlive core's restart. */
const KEPT = new Set(['tv-lobby-rotate']);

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

/** The drawer's line (G-20 at /line), where /queue's rows went. */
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
const SCENE = 'main.scene';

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
 *  to T-14 (Words only) or T-13 (Up next) at a cut, and on T-14 the lyric lines then glide up as they change (#3684).
 *  A fresh copy per run, so each opens showing everything. */
function tvLayout(show: 'words' | 'board'): Make {
	return (browser, world, cleanup) => {
		let host: Page | undefined;
		let copyId: string | undefined;
		const screen = show === 'words' ? 'T-14' : 'T-13';
		const shown = `${SCENE}[data-screen="${screen}"] ${show === 'words' ? '[data-words] .body' : '.board'}`;
		// The scene that flickers on with it (#3857).
		const scene = `${SCENE}[data-screen="${screen}"]`;
		return {
			name: show === 'words' ? 'tv-words-only' : 'tv-up-next',
			what:
				show === 'words'
					? 'New TV 1920x1080, a copy mid-song: the host picks Words only on the Screens page, and T-04 gives way to the words (T-14), its lyric lines gliding (#3684)'
					: 'New TV 1920x1080, a copy mid-song with three turns queued: the host picks Up next on the Screens page, and T-04 gives way to the board (T-13) as a CUT',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			// The copy timed as its own device: the main TV's and the phones' pages closed, the pick sent, then the power-down
			// (240 ms) and flicker-on (1.2 s) and a margin, unpolled (#4517).
			isolate: {
				liveTrigger: async () => void (await screenAct(host!, 'show', copyId!, { shows: show })),
				windowMs: 1_600
			},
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
			only: `${scene}, ${shown}, ${shown} :not(.ly-wipe, .ly-fill, .bar .fill)`
		};
	};
}

/** The room's TV between songs as the host picks warm-up (T-09 §10, base tier): the backdrop repaints in one frame and
 *  one veil in the old phase's colour fades out over `ui` (PhaseVeil), the scene powers down and T-09 flickers on
 *  (#3857), and its OPEN sign catches once (`flicker-tv`). Each run first picks peak and waits out that phase's own
 *  8 s scene, so every run starts from the lobby in peak. */
function tvPhaseChange(): Make {
	return (browser, world, cleanup) => {
		let host: Page | undefined;
		const T09 = `${SCENE}[data-screen="T-09"]`;
		const pick = async (phase: 'peak' | 'warmup') => {
			const res = await host!.request.put('/api/room/phase', { data: { phase } });
			expect(res.ok(), `PUT /api/room/phase ${phase}: ${res.status()} ${await res.text()}`).toBe(true);
		};
		return {
			name: 'tv-phase-change',
			what: 'New TV 1920x1080 between songs: the host picks warm-up after peak; the backdrop repaints at once under one veil fading out over 320 ms (ui), T-09 flickers on and its OPEN sign catches once (flicker-tv 1.2 s)',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			// The veil's own 320 ms timeout unmounts it; held, the seek sees its whole fade.
			holdTimers: true,
			open: async (opts) => {
				if (!host) {
					host = await world.openPhone('Host');
					await world.becomeHost(host);
				}
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				// The room's screen: the phase scene is the main TV's (a copy shows the backdrop only, T-14 §5).
				await ctx.addCookies([world.tvCookie]);
				await pick('peak');
				const page = await openNewTv(ctx, world);
				// Peak's own scene ends after 8 s (featuredMs' sibling, TvTimings); the run starts in the lobby.
				await expect(page.locator(SCENE)).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 20_000 });
				await expect(page.locator('[data-tv-root]')).toHaveAttribute('data-phase', 'peak');
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				await pick('warmup');
				await expect(page.locator(T09)).toBeVisible({ timeout: 10_000 });
			},
			subject: T09,
			only: `${SCENE}, [data-veil], ${T09} .sign`,
			// The phase word's heading, not its NeonWord inside (`.word .word`), which would overlap it by construction.
			realtime: { each: `${T09} h1.word`, throttle: 6 },
			observe: (page) =>
				page.evaluate(() => ({
					phase: (document.querySelector('[data-tv-root]') as HTMLElement | null)?.dataset.phase ?? null,
					screen: (document.querySelector('main.scene') as HTMLElement | null)?.dataset.screen ?? null,
					veil: document.querySelectorAll('[data-veil]').length,
					sign: document.querySelector('main.scene .sign')?.getAttribute('data-word') ?? null
				}))
		};
	};
}

/** The room's TV on T-01 before the party starts as a phone joins (T-01 §5, §10, base tier): the QR plate shows
 *  "Joined" and the newcomer's chip for 2 s, then the plain state comes back, with "Scan to sing" humming throughout.
 *  Each run joins a new phone, so each is a new newest arrival. */
function tvAttractJoin(): Make {
	return (browser, world, cleanup) => {
		let runs = 0;
		const T01 = `${SCENE}[data-screen="T-01"]`;
		return {
			name: 'tv-attract-join',
			what: 'New TV 1920x1080 on T-01 before the party starts: a phone joins; the QR plate shows "Joined" and the newcomer\'s chip for 2 s (a cut at base), then the plain state, "Scan to sing" humming throughout',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				// The room's screen: T-01 is the main TV's.
				await ctx.addCookies([world.tvCookie]);
				const page = await openNewTv(ctx, world);
				// The last run's 2 s of "Joined" over: the plain state.
				await expect(page.locator(`${T01} .attract`)).toHaveAttribute('data-state', 'default', { timeout: 10_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				const phone = await world.openPhone(`Guest ${++runs}`);
				cleanup(() => phone.context().close());
				await expect(page.locator(`${T01} .attract`)).toHaveAttribute('data-state', 'joined', { timeout: 5_000 });
			},
			subject: T01,
			only: SCENE,
			// The join's round, then its 2 s hold and the plain state back.
			realtime: { each: `${T01} .attract`, windowMs: 4_500 },
			observe: (page) =>
				page.evaluate(() => ({
					screen: (document.querySelector('main.scene') as HTMLElement | null)?.dataset.screen ?? null,
					state: document.querySelector('main.scene .attract')?.getAttribute('data-state') ?? null,
					chip: document.querySelector('main.scene .arriving')?.textContent?.trim() ?? null,
					// T-01 §8 and §10: at base, exactly one loop, the hero's hum, and none under reduced motion.
					loops: document
						.getAnimations()
						.filter((a) => a.effect?.getComputedTiming().iterations === Infinity)
						.map((a) => {
							const fx = a.effect as KeyframeEffect;
							return `${(fx.target as Element).className.split(' ')[0]}${fx.pseudoElement ?? ''} ${(a as CSSAnimation).animationName ?? ''}`;
						})
				}))
		};
	};
}

/** A copy screen beside the room's TV as the host takes it out from Room › Screens (T-15 §5, §10). `removed`: the
 *  copy's scene powers down and T-15 flickers on, "This screen was taken out", and nothing runs once it has settled
 *  (§8). `restored`: from T-15 the host lets it back in, and within 1 s it leaves T-15 on the socket it has, with no
 *  reload (§1, #4394). Each run opens a new copy, so each is a new screen to take out; the last run's copy is closed
 *  first, under the limit. */
function tvScreenRemoved(dir: 'removed' | 'restored' = 'removed'): Make {
	return (browser, world, cleanup) => {
		let host: Page | undefined;
		let last: BrowserContext | undefined;
		const T15 = `${SCENE}[data-screen="T-15"]`;
		const BACK = `${SCENE}:not([data-screen="T-15"])`;
		/** The 10 s Undo window plus its 2 s grace, and how long before it the capture is handed the page. */
		const SHUT_OUT_MS = 12_000;
		const LEAD_MS = 1_500;
		let copyId = '';
		return {
			name: `tv-screen-${dir}`,
			what:
				dir === 'removed'
					? 'A copy screen 1920x1080 beside the room\'s TV: the host takes it out from Room > Screens; its scene powers down and T-15 flickers on, "This screen was taken out", then nothing runs'
					: "A copy screen 1920x1080 on T-15, taken out: the host lets it back in from Room > Screens; within 1 s it leaves T-15 for the room's scene, with no reload",
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!host) {
					host = await world.openPhone('Alex');
					await world.becomeHost(host);
					// The room's own TV, so the copy is a copy: the main TV can't be taken out (D-28).
					const seat = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
					cleanup(() => seat.close());
					await seat.addCookies([world.tvCookie]);
					await openNewTv(seat, world);
				}
				await last?.close();
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				last = ctx;
				cleanup(() => ctx.close());
				const before = new Set((await screenRows(host)).map((r) => r.id));
				const page = await openNewTv(ctx, world);
				// This run's copy: the screen that wasn't there before it opened.
				await expect
					.poll(async () => (await screenRows(host!)).filter((r) => !r.isTv && !before.has(r.id)).length)
					.toBe(1);
				copyId = (await screenRows(host)).find((r) => !r.isTv && !before.has(r.id))!.id;
				await expect(page.locator(SCENE)).not.toHaveAttribute('data-screen', 'T-15');
				await page.evaluate(() => document.fonts.ready.then(() => true));
				// The take-out reaches the screen only after the Undo window and its grace (`SHUT_OUT_AFTER_MS`, ws/tv.ts):
				// the tap goes here, unfilmed, and the trigger is the shut-out itself, so the strips hold the change only.
				const at = Date.now();
				const res = await screenAct(host, 'remove', copyId);
				expect(res.ok(), `remove ${copyId}: ${res.status()} ${await res.text()}`).toBe(true);
				if (dir === 'restored') {
					// Let in from T-15 itself, settled: the trigger is the host's tap.
					await expect(page.locator(`${T15} [data-shut-out="removed"]`)).toBeVisible({ timeout: SHUT_OUT_MS + 5_000 });
					return page;
				}
				await page.waitForTimeout(Math.max(0, at + SHUT_OUT_MS - LEAD_MS - Date.now()));
				await expect(page.locator(SCENE)).not.toHaveAttribute('data-screen', 'T-15');
				return page;
			},
			trigger: async (page) => {
				if (dir === 'removed') {
					await expect(page.locator(`${T15} [data-shut-out="removed"]`)).toBeVisible({ timeout: LEAD_MS + 5_000 });
					return;
				}
				const res = await screenAct(host!, 'restore', copyId);
				expect(res.ok(), `restore ${copyId}: ${res.status()} ${await res.text()}`).toBe(true);
				// T-15 §1: back within 1 s, no reload.
				await expect(page.locator(BACK)).toBeVisible({ timeout: 1_000 });
			},
			subject: dir === 'removed' ? T15 : BACK,
			only: SCENE,
			realtime:
				dir === 'removed'
					? { each: `${T15} [data-shut-out]`, throttle: 6, windowMs: 4_000 }
					: { each: BACK, throttle: 6, windowMs: 3_000 },
			observe: (page) =>
				page.evaluate(() => ({
					screen: (document.querySelector('main.scene') as HTMLElement | null)?.dataset.screen ?? null,
					body: document.querySelector('main.scene [data-shut-out] .body')?.textContent?.trim() ?? null,
					// T-15 §8: nothing runs once the scene has settled.
					running: document.getAnimations().filter((a) => a.playState === 'running').length
				}))
		};
	};
}

/** The room's TV on the lobby losing the box and getting it back (T-16 §1, §10). `off`: the connection drops and after
 *  3 s the lobby powers down and T-16 flickers on, its spinner the one loop (`transform` only, a static arc under
 *  reduced motion). `on`: from T-16 the connection returns; the TV resyncs, goes back to the lobby and shows "Connected
 *  again" for 2 s. Each run opens a new TV online, so each starts from the lobby. */
function tvConnection(dir: 'off' | 'on'): Make {
	return (browser, world, cleanup) => {
		let ready = false;
		const T16 = `${SCENE}[data-screen="T-16"]`;
		const LOBBY = /^T-0[12]$/;
		return {
			name: dir === 'off' ? 'tv-offline' : 'tv-online',
			what:
				dir === 'off'
					? 'New TV 1920x1080 on the lobby: the connection drops; after 3 s the lobby powers down and T-16 flickers on, "Trying again", its spinner turning (the one loop)'
					: 'New TV 1920x1080 on T-16: the connection returns; the TV resyncs, T-16 powers down, the lobby flickers on and "Connected again" shows for 2 s',
			stepMs: 33,
			// The return's GIF (lobby, QR and band) is over the 1.5 MB cap at 0.5.
			scale: dir === 'on' ? 0.4 : 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!ready) {
					await world.becomeHost(await world.openPhone('Alex'));
					ready = true;
				}
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				// The room's screen: T-16 shows on any role, the main TV's here.
				await ctx.addCookies([world.tvCookie]);
				const page = await openNewTv(ctx, world);
				await expect(page.locator(SCENE)).toHaveAttribute('data-screen', LOBBY, { timeout: 30_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				if (dir === 'on') {
					await ctx.setOffline(true);
					await expect(page.locator(`${T16} [data-offline]`)).toBeVisible({ timeout: 8_000 });
				}
				return page;
			},
			trigger: async (page) => {
				await page.context().setOffline(dir === 'off');
				if (dir === 'off') await expect(page.locator(`${T16} [data-offline]`)).toBeVisible({ timeout: 8_000 });
				else await expect(page.locator('.band[data-band="back"]')).toBeVisible({ timeout: 10_000 });
			},
			subject: dir === 'off' ? T16 : `${SCENE}:not([data-screen="T-16"])`,
			only: dir === 'off' ? SCENE : `${SCENE}, .band`,
			realtime:
				dir === 'off'
					? { each: `${T16} [data-offline]`, throttle: 6, windowMs: 4_500 }
					: { each: '.band[data-band="back"]', throttle: 6, windowMs: 4_500 },
			observe: (page) =>
				page.evaluate(() => ({
					screen: (document.querySelector('main.scene') as HTMLElement | null)?.dataset.screen ?? null,
					connection: (document.querySelector('main.scene') as HTMLElement | null)?.dataset.connection ?? null,
					band: document.querySelector('.band[data-band]')?.getAttribute('data-band') ?? null,
					// T-16 §8 and §10: the spinner is its one loop; the lobby has its own.
					loops: document
						.getAnimations()
						.filter((a) => a.effect?.getComputedTiming().iterations === Infinity)
						.map((a) => {
							const fx = a.effect as KeyframeEffect;
							return `${(fx.target as Element).className.split(' ')[0]}${fx.pseudoElement ?? ''} ${(a as CSSAnimation).animationName ?? ''}`;
						})
				}))
		};
	};
}

/** The room's TV between songs as someone taps Show the night (T-11 §1, §10, base tier): the lobby powers down, T-11
 *  comes in with "The night so far" humming (the screen's one loop, `opacity` on the halo), and after `soFarMs` the
 *  lobby comes back, so the next run starts from the lobby again. */
function tvSoFar(): Make {
	return (browser, world, cleanup) => {
		let host: Page | undefined;
		const T11 = `${SCENE}[data-screen="T-11"]`;
		return {
			name: 'tv-so-far',
			what: 'New TV 1920x1080 in the lobby after one song: the host taps Show the night; the lobby powers down and T-11 comes in, "The night so far" over three recap cards, its halo humming (the one loop)',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!host) {
					const worker = await startFakeWorker(world);
					cleanup(() => worker.stop());
					host = await world.openPhone('Alex');
					await world.becomeHost(host);
					// Manual phases: on auto, the clock's tick can move the room to the wall clock's phase mid-run (T-09).
					expect((await host.request.put('/api/room/phase', { data: { mode: 'manual' } })).ok()).toBe(true);
					await readySong(world, host, 'caroline');
					await singOnce(host, 'caroline');
				}
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				// The room's screen: T-11 is the main TV's.
				await ctx.addCookies([world.tvCookie]);
				const page = await openNewTv(ctx, world);
				// The song is over, and the last run's 10 s of T-11 too: the lobby.
				await expect(page.locator(SCENE)).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 30_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				const res = await host!.request.post('/api/room/night/show', { data: {} });
				expect(res.ok(), `POST /api/room/night/show: ${res.status()} ${await res.text()}`).toBe(true);
				await expect(page.locator(`${T11} [data-so-far]`)).toBeVisible({ timeout: 10_000 });
			},
			subject: T11,
			only: SCENE,
			realtime: { each: `${T11} [data-so-far]`, throttle: 6 },
			observe: (page) =>
				page.evaluate(() => ({
					screen: (document.querySelector('main.scene') as HTMLElement | null)?.dataset.screen ?? null,
					cards: document.querySelectorAll('main.scene [data-so-far] .cards > *').length,
					// T-11 §8 and §10: exactly one loop, the title's hum, and none under reduced motion.
					loops: document
						.getAnimations()
						.filter((a) => a.effect?.getComputedTiming().iterations === Infinity)
						.map((a) => {
							const fx = a.effect as KeyframeEffect;
							return `${(fx.target as Element).className.split(' ')[0]}${fx.pseudoElement ?? ''} ${(a as CSSAnimation).animationName ?? ''}`;
						})
				}))
		};
	};
}

const SCENARIOS: Record<string, Make> = {
	'tv-phase-change': tvPhaseChange(),
	'tv-so-far': tvSoFar(),
	'tv-attract-join': tvAttractJoin(),
	'tv-screen-removed': tvScreenRemoved(),
	'tv-screen-restored': tvScreenRemoved('restored'),
	'tv-offline': tvConnection('off'),
	'tv-online': tvConnection('on'),
	// The old Spotlight story's nine rows (`spotlight-enter/handoff/guide-*`) went with `/components/spotlight`.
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
	'tv-featured-crate': tvFeaturedCrate(),
	'tv-lobby-rotate': tvLobbyRotate(),
	'tv-song-being-made': tvSongBeingMade(),
	'tv-finale': tvFinale(),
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
			what: 'New TV 1920x1080, song paused mid-way: the host fixes the two lines after the current one on their phone; T-04 swaps those rows to the new words in place, and the lyric lines glide (#3684)',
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
			// The lyrics block, on screen in every frame. Its lyric lines glide when the words change (#3684).
			subject: `${SCENE}[data-screen="T-04"] .lyrics`,
			only: `${LY}, ${LY} *`
		};
	},
	'tv-song-intro': tvHandoff('in'),
	'tv-song-outro': tvHandoff('out'),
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

/** The new TV's "Now singing" intro (T-03) at a change of singer. Ana sings caroline with Maya next (and Theo after,
 *  for `change`); Ana's skip hands the room to Maya, and T-03 holds until her countdown (`autoStartSec`) ends. TvApp
 *  changes scene with no transition and T-03 has no entrance of its own (glow-flicker is an extra, off by default), so
 *  each is a CUT. Each run drains the room and starts Ana's song again, past her own intro.
 *  - `in`: Ana's T-04 gives way to Maya's T-03 as Ana skips.
 *  - `out`: the hold ends, and T-03 gives way to Maya's T-04, her lyrics with it.
 *  - `change`: the room moves on to Theo while Maya's intro is up: T-03 names Theo in place. */
function tvHandoff(phase: 'in' | 'out' | 'change'): Make {
	return (browser, world, cleanup) => {
		let ana: Page | undefined;
		let maya: Page | undefined;
		let theo: Page | undefined;
		let tv: BrowserContext | undefined;
		cleanup(async () => tv?.close());
		/** `change`: the entry Ana's probe socket named before her skip, so the trigger can wait for it to move on. */
		let anaEntry: string | null = null;
		// A singer's T-03 is the You're up splash (#6053); a room song keeps the column.
		const INTRO = `${SCENE}[data-screen="T-03"] :is([data-tv-splash], .intro)`;
		const STAGE = `${SCENE}[data-screen="T-04"]`;
		const LYRICS = `${STAGE} .lyrics`;
		/** Ana's skip, naming her playing entry from a fresh hello: her singing phone is on `/turn`, where a tap can
		 *  miss, and a probe socket kept from an earlier run can name a stale entry, which the server drops. */
		const skipAna = async () => {
			const on = (await helloRoom(ana!)).now?.turnId;
			expect(on, 'a song is on').toBeTruthy();
			await sendPlayerCommand(ana!, { cmd: 'skip', entryId: on });
		};
		const name = { in: 'tv-song-intro', out: 'tv-song-outro', change: 'tv-song-singer-change' }[phase];
		const what = {
			in: 'New TV 1920x1080: Ana skips, and her stage powers down (power-down, 240 ms) as Maya’s "Now singing" intro (T-03) flickers on (flicker-tv, 1.2 s, #3857)',
			out: 'New TV 1920x1080: Maya’s intro hold ends, and the intro powers down (240 ms) and her stage (T-04) flickers on (1.2 s, #3857) with her lyrics, the lyric lines gliding in (#3684)',
			change: 'New TV 1920x1080: the room moves on to Theo while Maya’s intro is up: T-03 names Theo in place, as a CUT'
		}[phase];
		return {
			name,
			what,
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!ana || !maya || !theo) {
					// 36 s stems, so Ana's song is still on at the trigger however slowly the TV page opens.
					const worker = await startFakeWorker(world, { seconds: LONG_TRACK.seconds, longLyricLines: true });
					cleanup(() => worker.stop());
					ana = await world.openPhone('Ana');
					maya = await world.openPhone('Maya');
					theo = await world.openPhone('Theo');
					await readySong(world, ana, 'caroline');
					await readySong(world, ana, 'believin');
				}
				await drain(ana);
				// One TV at a time, so each run's screen is the room's TV.
				await tv?.close();
				tv = await browser.newContext({ ...opts, viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
				await tv.addCookies([world.tvCookie]);
				const page = await openNewTv(tv, world);
				await queueReady(ana, 'caroline');
				await queueReady(maya, 'believin');
				if (phase === 'change') await queueReady(theo, 'caroline');
				// Ana's own intro comes and goes: the run opens on her song, with Maya next.
				await expect(page.locator(STAGE)).toContainText(/caroline/i, { timeout: 30_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				if (phase === 'in') return page;
				// The skip's socket opens now, so the `change` skip lands while Maya's intro is still up.
				if (phase === 'change') {
					await sendPlayerCommand(ana, { cmd: 'play' });
					anaEntry = await ana.evaluate(() => (window as unknown as { probeCurrent?: string }).probeCurrent ?? null);
				}
				await skipAna();
				await expect(page.locator(`${INTRO} [data-song-meta]`)).toContainText(/believin/i, { timeout: 30_000 });
				return page;
			},
			trigger: async (page) => {
				if (phase === 'in') {
					await skipAna();
					await expect(page.locator(`${INTRO} [data-song-meta]`)).toContainText(/believin/i, { timeout: 30_000 });
				} else if (phase === 'out') {
					// The hold's own clock is the trigger, as on a night.
					await expect(page.locator(STAGE)).toContainText(/believin/i, { timeout: 15_000 });
					await expect(page.locator(`${LYRICS} p.ly`).first()).toBeVisible({ timeout: 10_000 });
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
					// Theo's song in the intro Maya's was in: caroline is on stage only once his intro ends.
					await expect(page.locator(`${INTRO} [data-song-meta]`)).toContainText(/caroline/i, { timeout: 30_000 });
				}
			},
			// The screen that takes over, in every frame after the trigger.
			subject: phase === 'out' ? LYRICS : INTRO,
			// Not the line wipe, which follows the playhead for the whole song.
			// The scene itself powers down and flickers on (#3857), both ways.
			only:
				phase === 'out' ? `${SCENE}, ${LYRICS}, ${LYRICS} :not(.ly-wipe, .ly-fill)` : `${SCENE}, ${INTRO}, ${INTRO} *`
		};
	};
}

/** The room's TV between songs as the host shows a crate on every phone (H-10, T-10 §10): the lobby powers down and
 *  T-10 flickers on (#3857), the crate's name lit on its plate, which breathes (the hum, a base loop, so not caught).
 *  Each run takes the crate off first and waits out its 10 s scene, so every run starts from the lobby. */
function tvFeaturedCrate(): Make {
	return (browser, world, cleanup) => {
		let host: Page | undefined;
		let crateId = '';
		const T10 = `${SCENE}[data-screen="T-10"]`;
		const feature = async (id: string | null) => {
			const res = await host!.request.put('/api/room/featured-crate', { data: { crateId: id } });
			expect(res.ok(), `PUT /api/room/featured-crate: ${res.status()} ${await res.text()}`).toBe(true);
		};
		return {
			name: 'tv-featured-crate',
			what: 'New TV 1920x1080 between songs: the host shows the Belters crate on every phone; the lobby powers down and T-10 flickers on with the crate name lit on its humming plate and its three ready songs',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!host) {
					const worker = await startFakeWorker(world);
					cleanup(() => worker.stop());
					host = await world.openPhone('Alex');
					await world.becomeHost(host);
					// Manual phases: on auto, the clock's tick can move the room to the wall clock's phase mid-run (T-09).
					expect((await host.request.put('/api/room/phase', { data: { mode: 'manual' } })).ok()).toBe(true);
					const songs = ['caroline', 'prayer', 'bohemian'];
					for (const q of songs) await readySong(world, host, q);
					const made = await host.request.post('/api/room/crates', { data: { name: 'Belters' } });
					expect(made.ok(), `POST /api/room/crates: ${made.status()}`).toBe(true);
					crateId = ((await made.json()) as { data: { id: string } }).data.id;
					const songIds = await Promise.all(songs.map(async (q) => (await world.awaitDemoTrack(q)).id));
					const items = await host.request.put(`/api/room/crates/${crateId}/items`, {
						data: { op: 'add-many', songIds }
					});
					expect(items.ok(), `PUT crate items: ${items.status()}`).toBe(true);
				}
				await feature(null);
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				// The room's screen: the featured scene is the main TV's.
				await ctx.addCookies([world.tvCookie]);
				const page = await openNewTv(ctx, world);
				// The last run's T-10 holds for 10 s (featuredMs); this one starts in the lobby.
				await expect(page.locator(SCENE)).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 20_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				await feature(crateId);
				await expect(page.locator(`${T10} h1.name`)).toContainText('Belters', { timeout: 10_000 });
			},
			subject: T10,
			// The scene's power-down and flicker-on; the plate's hum loops for the whole scene, as T-02's does in the lobby.
			only: SCENE,
			observe: (page) =>
				page.evaluate(() => ({
					screen: (document.querySelector('main.scene') as HTMLElement | null)?.dataset.screen ?? null,
					songs: document.querySelectorAll('main.scene .songs [data-idea]').length,
					hum: document.querySelectorAll('main.scene [data-hum]').length,
					// T-10 §11 budget 2: at base, the hum is the one infinite animation once the scene is in.
					loops: document
						.getAnimations()
						.filter((a) => a.effect?.getComputedTiming().iterations === Infinity)
						.map((a) => {
							const fx = a.effect as KeyframeEffect;
							return `${(fx.target as Element).className.split(' ')[0]}${fx.pseudoElement ?? ''} ${(a as CSSAnimation).animationName ?? ''}`;
						})
				}))
		};
	};
}

/** The room's TV on an empty T-02 as its Rotator ticks (TVS-26, #5006): Up for grabs gives way to "the newest person
 *  in", the old card fading out over `sheet` as the new one fades in, a crossfade on one slot; reduced motion swaps.
 *  Two phones are here, so the ticker has its fact; the clock's own tick is the trigger, so a run waits up to 13 s. */
function tvLobbyRotate(): Make {
	return (browser, world, cleanup) => {
		let host: Page | undefined;
		const SLOT = `${SCENE}[data-screen="T-02"] [data-rotator="a"]`;
		const SHOWN = `${SLOT} > .child:not([data-leaving])`;
		return {
			name: 'tv-lobby-rotate',
			what: 'New TV 1920x1080 on an empty T-02: the Rotator ticks from Up for grabs to the newest person in, the old card fading out as the new one fades in (sheet, 420 ms)',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!host) {
					await seedGrabs(world);
					host = await world.openPhone('Host');
					await world.becomeHost(host);
					expect((await host.request.put('/api/room/phase', { data: { mode: 'manual' } })).ok()).toBe(true);
					await world.openPhone('Maya');
				}
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				await ctx.addCookies([world.tvCookie]);
				const page = await openNewTv(ctx, world);
				await expect(page.locator(SHOWN)).toBeVisible({ timeout: 20_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				// The right column's fit pass folds the ideas to what fits once the fonts are in; the trigger's change
				// must be the clock's tick, not that fold.
				await page.waitForTimeout(1_000);
				return page;
			},
			trigger: async (page) => {
				const shown = () => page.locator(SHOWN).textContent();
				const was = await shown();
				await expect.poll(shown, { timeout: 15_000, intervals: [50] }).not.toBe(was);
			},
			subject: SLOT,
			only: `${SLOT}, ${SLOT} *`,
			observe: (page) =>
				page.evaluate(
					([slot, shown]) => ({
						children: document.querySelectorAll(`${slot} > .child`).length,
						shown: (document.querySelector(shown) as HTMLElement | null)?.innerText ?? null
					}),
					[SLOT, SHOWN] as const
				)
		};
	};
}

/** T-05 on the room's real path: Ana's pick of a song not made yet is the first turn, so the lobby powers down and
 *  T-05 flickers on with her steps. A demo track is a file, so there is no fetch step, and the worker takes its vocals
 *  out for minutes: every run shows Working, with its spinner, then Next. Each run takes her turn off first, which puts
 *  the lobby back. A fresh box has no history, so T-05 gives no "About 2 minutes" here. */
function tvSongBeingMade(): Make {
	return (browser, world, cleanup) => {
		let ana: Page | undefined;
		let songId = '';
		let turnId: string | null = null;
		const T05 = `${SCENE}[data-screen="T-05"]`;
		return {
			name: 'tv-song-being-made',
			what: 'New TV 1920x1080 in the lobby: Ana picks a song not made yet; the lobby powers down and T-05 flickers on, "Getting Ana\'s song ready" over its steps (Taking out the vocals: Working, with its spinner; Timing the lyrics: Next)',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!ana) {
					// keepaliveMs holds the job's lease while its stems step sits at Working.
					const worker = await startFakeWorker(world, { slowMsFor: { stems: 600_000 }, keepaliveMs: 2_000 });
					cleanup(() => worker.stop());
					ana = await world.openPhone('Ana');
					// Manual phases: on auto, the clock's tick can move the room to the wall clock's phase mid-run (T-09).
					expect((await ana.request.put('/api/room/phase', { data: { mode: 'manual' } })).ok()).toBe(true);
					songId = (await world.awaitDemoTrack('caroline')).id;
				}
				if (turnId) await lineOp(ana, { op: 'line.remove', turnId });
				turnId = null;
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				// The room's screen: the making scene is the main TV's.
				await ctx.addCookies([world.tvCookie]);
				const page = await openNewTv(ctx, world);
				await expect(page.locator(SCENE)).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 20_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				turnId = crypto.randomUUID();
				await lineOp(ana!, { op: 'line.add', turnId, songId });
				await expect(page.locator(`${T05} .step[data-state="working"]`)).toBeVisible({ timeout: 10_000 });
			},
			subject: T05,
			// The scene's power-down and flicker-on; the Working pill's spinner loops for as long as the step works.
			only: SCENE,
			observe: (page) =>
				page.evaluate(() => ({
					screen: (document.querySelector('main.scene') as HTMLElement | null)?.dataset.screen ?? null,
					steps: [...document.querySelectorAll<HTMLElement>('main.scene .step')].map(
						(s) => `${s.dataset.job} ${s.dataset.state}`
					),
					// T-05 §8: at base the spinner is the one infinite animation, and it moves `transform` only.
					loops: document
						.getAnimations()
						.filter((a) => a.effect?.getComputedTiming().iterations === Infinity)
						.map((a) => {
							const fx = a.effect as KeyframeEffect;
							const props = [...new Set(fx.getKeyframes().flatMap((k) => Object.keys(k)))].filter(
								(k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)
							);
							return `${(fx.target as Element).className.split(' ')[0]} ${(a as CSSAnimation).animationName ?? ''} ${props.join(',')}`;
						})
				}))
		};
	};
}

/** T-12 on the room's real path: after one song, the host ends the night, the lobby powers down and the finale
 *  flickers on with "What a night" and its first card; at 5 s the second card fades in over it (`sheet`). Each run
 *  undoes the last run's end first (inside its minute), which puts the lobby back. */
function tvFinale(): Make {
	return (browser, world, cleanup) => {
		let host: Page | undefined;
		let ended = false;
		const T12 = `${SCENE}[data-screen="T-12"]`;
		const night = async (method: 'post' | 'delete') => {
			const res = await host!.request[method]('/api/room/night/end', {
				data: method === 'post' ? { when: 'now' } : {}
			});
			expect(res.ok(), `${method} /api/room/night/end: ${res.status()} ${await res.text()}`).toBe(true);
		};
		return {
			name: 'tv-finale',
			what: 'New TV 1920x1080 in the lobby after one song: the host ends the night; the lobby powers down and T-12 flickers on, "What a night" over its first card, and at 5 s the next card fades in over it (sheet, 420 ms)',
			stepMs: 33,
			scale: 0.5,
			columns: 5,
			startTimeoutMs: 1_500,
			open: async (opts) => {
				if (!host) {
					const worker = await startFakeWorker(world);
					cleanup(() => worker.stop());
					host = await world.openPhone('Alex');
					await world.becomeHost(host);
					// Manual phases: on auto, the clock's tick can move the room to the wall clock's phase mid-run (T-09).
					expect((await host.request.put('/api/room/phase', { data: { mode: 'manual' } })).ok()).toBe(true);
					await readySong(world, host, 'caroline');
					await singOnce(host, 'caroline');
				}
				if (ended) await night('delete');
				ended = false;
				const ctx = await browser.newContext({
					...opts,
					viewport: { width: 1920, height: 1080 },
					baseURL: world.baseURL
				});
				cleanup(() => ctx.close());
				// The room's screen: the finale is the main TV's.
				await ctx.addCookies([world.tvCookie]);
				const page = await openNewTv(ctx, world);
				// The 8 s song is over, and the last run's finale undone: the lobby.
				await expect(page.locator(SCENE)).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 30_000 });
				await page.evaluate(() => document.fonts.ready.then(() => true));
				return page;
			},
			trigger: async (page) => {
				await night('post');
				ended = true;
				await expect(page.locator(`${T12} .fin`)).toBeVisible({ timeout: 10_000 });
			},
			subject: T12,
			// The scene's power-down and flicker-on, then the reel's card fade.
			only: SCENE,
			realtime: { each: `${T12} .slot[data-in]`, windowMs: 7_000 },
			observe: (page) =>
				page.evaluate(() => ({
					screen: (document.querySelector('main.scene') as HTMLElement | null)?.dataset.screen ?? null,
					card: (document.querySelector('main.scene .fin') as HTMLElement | null)?.dataset.reelCard ?? null,
					pips: document.querySelectorAll('main.scene .pips i').length,
					// T-12 §8 and §10: no hum and no loop on this screen, because the reel is the motion.
					loops: document
						.getAnimations()
						.filter((a) => a.effect?.getComputedTiming().iterations === Infinity)
						.map((a) => {
							const fx = a.effect as KeyframeEffect;
							return `${(fx.target as Element).className.split(' ')[0]}${fx.pseudoElement ?? ''} ${(a as CSSAnimation).animationName ?? ''}`;
						})
				}))
		};
	};
}

function register(name: string, make: Make) {
	// An anonymous describe per row, so a row's `test.use` reaches its own test and no other.
	test.describe(() => {
		// The tuple form: Playwright reads any array whose second item is an object as `[value, options]`.
		if (LIBRARY[name]) test.use({ demoLibrary: [LIBRARY[name], { scope: 'test' }] });
		if (UNSTARTED.has(name)) test.use({ startParty: false });
		if (KEPT.has(name)) test.use({ coreEnv: { ENCORE_EPHEMERAL: '0' } });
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

for (const [name, make] of Object.entries(SCENARIOS)) register(name, make);
