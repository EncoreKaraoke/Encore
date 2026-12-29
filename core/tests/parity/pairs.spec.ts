// ENC-FND-007: every pair in pairs.ts, prototype side (QA-04, QA-05) and app side once its new screen exists.
import { test as base, expect, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEST_HOST_KEY, startCore, type Core } from '../playwright/world/core';
import { joinOverHttp } from '../playwright/world/join';
import {
	ADMIN_MASKS,
	ADMIN_NAV,
	APP_TV_VIEWPORT,
	BEHAVIOUR_ONLY_PROTOS,
	BLUR_FIRST,
	PAIR_AXES,
	PROTO_FIRST_MOMENT,
	PROTO_SETTLE_MS,
	PAIR_MASKS,
	partOf,
	SCREEN_MAX_DIFF,
	SONG_CARD_MAX_DIFF,
	TV_EXTRA_PAIRS,
	VIEWPORTS,
	appSkipReason,
	comparesPageCards,
	SHEET_STATES,
	hideDevChrome,
	layerProtoSheet,
	ruleProtoHalfSheet,
	ruleProtoTitleTracking,
	injectAppFonts,
	matrixOnlyRuns,
	rescrollProtoDrawer,
	runLabel,
	runsOf,
	type Pair,
	type Run
} from './harness';
import { settledWords, UI_WORDS, WORDS_ANNOTATION, WORDS_TAG } from './words';
import { PAIRS as GENERATED } from './pairs';
import { isOverrideKey } from '../../src/lib/server/dev/fixture-registry';
import { seedPrototypeLibrary, seedPrototypeReports } from './admin-library';
import { attachSemantic, attachShots, labelPair } from './report/attach';
import { matchShot } from './match';
import {
	APP_T03,
	APP_T04,
	APP_TV,
	PROTO_T03,
	PROTO_T04,
	PROTO_TV,
	at960,
	readTv,
	type TvSelectors
} from './tv-semantic';
import { readScreen, settledScreen, TV_SCREEN_MAPS } from './tv-semantic-screens';
import { soundOn } from '../playwright/world/tv-room';

/** Screens, or single pairs (`${screen} ${name}`), the app removed on purpose (intended diff), whose generated pairs
 *  no longer run. */
const SHEET_GONE =
	"ENC-NGSET-011: You's Leave, Log out and Delete history ask in their rows on Profile and Account (NG-069), so /you opens no confirm sheet";
const SCREEN_PAGES_GONE =
	"ENC-NGSET-090: a screen's page and Add a screen's redirect to Screens, where both open in their rows (AT-SET-16, 17, 35)";
const REMOVED = new Map([
	[
		'G-35',
		"ENC-NGSET-011: Phone settings (/you/phone) redirects to Profile; its switches are Profile's rows (AT-SET-26)"
	],
	['C-08 One screen', SCREEN_PAGES_GONE],
	['C-08 One screen 2', SCREEN_PAGES_GONE],
	['C-08 Screen gone', SCREEN_PAGES_GONE],
	['C-09', SCREEN_PAGES_GONE],
	['S-06 Leave (plain)', SHEET_GONE],
	['S-06 No Undo', SHEET_GONE],
	['S-06 Wide (centred dialog)', SHEET_GONE],
	[
		'G-32 set (no login yet)',
		"ENC-NGSET-011: Password is a page under Account (settings.md `password`), so the prototype's sheet has no match"
	]
]);
const removed = (p: { screen: string; name: string }) => REMOVED.has(p.screen) || REMOVED.has(`${p.screen} ${p.name}`);
const PAIRS = GENERATED.filter((p) => !removed(p));

const PROTO = `http://127.0.0.1:${process.env.ENCORE_PARITY_PORT}`;

/** A core on a fresh media dir, `seed` written into it before boot and `booted` run once it serves, stopped and cleaned
 *  with the worker. */
const coreFixture = (
	env?: Record<string, string>,
	seed?: (mediaDir: string) => void,
	booted?: (core: Core) => Promise<void>
): [(args: object, use: (c: Core) => Promise<void>) => Promise<void>, { scope: 'worker' }] => [
	// Playwright requires a destructured first argument, even when the fixture takes none.
	// eslint-disable-next-line no-empty-pattern
	async ({}, use) => {
		const mediaDir = mkdtempSync(join(tmpdir(), 'enc-parity-media-'));
		seed?.(mediaDir);
		const core = await startCore({ mediaDir, env });
		await booted?.(core);
		await use(core);
		await core.stop();
		rmSync(mediaDir, { recursive: true, force: true });
	},
	{ scope: 'worker' }
];

/** One core per worker, booted only when a test reaches the app side, with the fixture door and the preview UI on
 *  (QA-02, #2810): a pair's `?at=` loads its moment, and the new screens draw rather than the old ones (DL-BLD-58).
 *  The TV's pairs get a core of their own, and so do the admin's, its library the prototype's songs (admin-library.ts).
 *  The build needs ENCORE_FIXTURES=1 too (docs/E2E.md "Parity harness"). */
const PARITY_ENV = { ENCORE_FIXTURES: '1' };
const test = base.extend<object, { core: Core; tvCore: Core; adminCore: Core; phone: string }>({
	core: coreFixture(PARITY_ENV),
	tvCore: coreFixture(PARITY_ENV),
	// The admin's metrics read the prototype's job log through the fixture door (A-23, A-24), and its guests' lyrics
	// reports are sent once it serves (A-11, A-12).
	adminCore: coreFixture(
		{ ...PARITY_ENV, ENCORE_FIXTURE_JOBS: '1' },
		(dir) => void seedPrototypeLibrary(dir),
		(c) => seedPrototypeReports(c.baseURL)
	),
	// One joined phone per worker: its `encore_singer` cookie, so a phone pair's route opens past the join page. It
	// joins as Sam, the `me` of every moment in tests/fixtures/party that has one.
	phone: [async ({ core }, use) => use((await joinOverHttp(core.baseURL, 'Sam')).cookie), { scope: 'worker' }]
});

/** The TV's app route as served: with no `at`, the prototype's own moment (party.js `at()` falls back to theo), so
 *  both sides show the same night. shortcut: the new TV is `/tv?ui=next` until its switch PR (PH-01); drop that then. */
function tvRoute(app: string): string {
	const url = new URL(app, 'http://x');
	if (!url.searchParams.has('at')) url.searchParams.set('at', 'theo');
	return `/tv?ui=next&${url.searchParams}`;
}

/** The wall time a moment is drawn at, as the prototype freezes it (`client/data.js` `moment`): its song 102 s from
 *  the end, or 120 s when it is yours. The app's moment files start the song at a fixed time, so without this the
 *  page reads a song not yet begun (no progress, "0 min"). Null when nothing plays. */
function momentClock(at: string): number | null {
	const file = join('tests', 'fixtures', 'party', `${at}.json`);
	if (!existsSync(file)) return null;
	const { snapshot: s } = JSON.parse(readFileSync(file, 'utf8')) as {
		snapshot: {
			me: { singerId: string } | null;
			now: {
				singer: { singerId: string };
				state: string;
				positionAt: string;
				positionSec: number;
				durationSec: number;
			} | null;
		};
	};
	if (s.now?.state !== 'playing') return null;
	const left = s.now.singer.singerId === s.me?.singerId ? 120 : 102;
	return Date.parse(s.now.positionAt) + (s.now.durationSec - left - s.now.positionSec) * 1000;
}

/** The pairs a phone draws: every surface but the TV's and the admin's. */
const onPhone = (screen: string) => !screen.startsWith('T-') && !screen.startsWith('A-');

/** Every snapshot this page's sockets are sent, as `epoch:rev`. */
function snapshotsOf(page: Page): string[] {
	const heard: string[] = [];
	page.on('websocket', (ws) =>
		ws.on('framereceived', ({ payload }) => {
			if (typeof payload !== 'string' || !payload.startsWith('{"t":"snapshot"')) return;
			const f = JSON.parse(payload) as { epoch: string; rev: number };
			heard.push(`${f.epoch}:${f.rev}`);
		})
	);
	return heard;
}

/** Pins the page's clock at the moment's (`momentClock`), and keeps the app on it. Since #3613 the app reads the
 *  playhead on core's clock, sampled from each `hb` answer's `at`, and core runs on real time, days after the
 *  fixture's night: an `hb` landing before the shot read the song as over ("0:00 left"). So the page's own socket
 *  hands the app its `hb` answers without `at`. In the page, not a Playwright socket route: a routed socket is
 *  opened from Playwright's side, and G-11's surprise pick then came back empty (#2161). */
async function holdClock(page: Page, clock: number): Promise<void> {
	await page.clock.setFixedTime(clock);
	await page.addInitScript(() => {
		const handler = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage')!;
		Object.defineProperty(WebSocket.prototype, 'onmessage', {
			...handler,
			set(this: WebSocket, fn: ((ev: MessageEvent) => void) | null) {
				handler.set!.call(
					this,
					fn &&
						((ev: MessageEvent) => {
							if (typeof ev.data !== 'string' || !ev.data.startsWith('{"t":"hb"')) return fn.call(this, ev);
							const { at: _core, ...hb } = JSON.parse(ev.data) as { at?: number };
							fn.call(this, new MessageEvent('message', { data: JSON.stringify(hb) }));
						})
				);
			}
		});
	});
}

/** A pair's `?at=` moment held on the page (D-32): the page's first paint is the fixture, but its socket's hello is
 *  answered with the real room, so the moment is loaded again through the door and waited for, as the flow suites
 *  do. Then the app's own faces as `block` (QA-03, as the prototype side gets them): the app ships them `optional`, so
 *  a cold test page draws the fallback and the diff would be the font. Only a phone page is held here: an admin
 *  pair and a page that opens no socket (a not-found moment) keep the first paint. */
async function holdMoment(
	page: Page,
	baseURL: string,
	app: string,
	heard: string[],
	roomSocket: boolean
): Promise<void> {
	const url = new URL(app, baseURL);
	const at = url.searchParams.get('at');
	await injectAppFonts(page);
	if (!at || !roomSocket) return;
	for (let i = 0; i < 50 && heard.length === 0; i++) await page.waitForTimeout(100);
	if (heard.length === 0) return;
	const res = await fetch(`${baseURL}/api/dev/fixture`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: baseURL },
		// The pair's overrides too (`host=me`, `role=`, `screen=`), as the page's own `?at=` load reads them: without them
		// the held room is the moment's default (C-23 read "Alex is the host").
		body: JSON.stringify({
			at,
			state: url.searchParams.get('state') ?? undefined,
			overrides: Object.fromEntries([...url.searchParams].filter(([k]) => isOverrideKey(k)))
		})
	});
	expect(res.status, `POST /api/dev/fixture ${at}: build with ENCORE_FIXTURES=1`).toBe(200);
	const { rev, data } = (await res.json()) as { rev: number; data: { epoch: string } };
	await expect.poll(() => heard.includes(`${data.epoch}:${rev}`), { message: `${app} got the ${at} room` }).toBe(true);
	// H-03/C-01 centre their first problem on arrival (ReadyTonight `toFirstFix`), a 12 px page scroll at 1024 × 768 that
	// the nightly once drew unscrolled (#4486). Centre the focused row again here, on the held room and the app's faces.
	await page.evaluate(() =>
		document.activeElement?.closest('[data-check]')?.scrollIntoView({ block: 'center', behavior: 'instant' })
	);
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** The joined phone's cookie on this page's context (a `name=value` header pair). */
async function asPhone(page: Page, baseURL: string, cookie: string): Promise<void> {
	const at = cookie.indexOf('=');
	await page.context().addCookies([{ name: cookie.slice(0, at), value: cookie.slice(at + 1), url: baseURL }]);
}

/** The admin pairs drawn signed in: all but the doors, A-04 (sign-in) and A-05 (key help), which are signed out. */
const signedInAdmin = (screen: string) => screen.startsWith('A-') && screen !== 'A-04' && screen !== 'A-05';

/** The box admin's session on this app page's context, from the test core's key. */
async function asAdmin(page: Page, baseURL: string): Promise<void> {
	const res = await page.request.post(`${baseURL}/api/admin/session`, { data: { key: TEST_HOST_KEY } });
	expect(res.status(), 'POST /api/admin/session with the test key').toBe(200);
}

/** Screens whose pairs are drawn with the Now bar's first-time hint already seen, on both sides. G-18 §5 (#3215) puts
 *  the hint in line 2 at every width, where the prototype floats a chip above the pill from 361 px, and the chip is
 *  ruled out (#3295: it covers the page's controls for its 8 s), so a pair would differ by the hint alone. The
 *  now-bar probe and G-18's ATs test the hint. */
const HINT_SEEN = new Set(['G-05', 'G-07', 'G-21', 'G-27', 'S-04', 'S-10', 'G-18', 'G-19', 'H-06', 'H-08', 'C-23']);

/** A parity exception (#3295): on a phone and a tablet the pill's top inset is its handle's 44 px reach (CLAIM 1), kept
 *  inside the bar so it takes no tap meant for the page, so the bar is 18 px taller than the prototype's. These
 *  screens' pairs compare the page above the app's dock, then the dock's tab bar on its own. BAR_ROW's are the dock's
 *  own screens (G-18 the pill, G-19 the tab bar): at every width their pairs compare the tab bar and the pill's row
 *  alone, since the page each is drawn on is its own screen's pairs (Discover G-05's, Waiting G-22's, Singing G-24's,
 *  Playlists S-04's and G-13's, You G-29's and G-37's, Room settings C-01's and H-05's, the drawer G-20's). */
const BAR_BAND = new Set([
	'G-05',
	'G-07',
	'G-08',
	'G-09',
	'S-04',
	'G-18',
	'G-19',
	'G-29',
	'G-36',
	'C-01',
	'C-03',
	'C-05',
	'H-03',
	'H-04',
	'H-09',
	'C-23'
]);
const BAR_ROW = new Set(['G-18', 'G-19']);
/** The dock's pairs whose page no other pair compares (Discover at `jo` and at an empty `doors`): the page above the dock
 *  too, then the tab bar and the pill's row. */
const OWN_PAGE = new Set(['G-18 In line, 2nd', 'G-18 Nobody singing, empty']);
async function aboveBar(
	page: Page,
	proto: Page
): Promise<{ x: number; y: number; width: number; height: number } | undefined> {
	const vw = page.viewportSize()!.width;
	// The dock: the pill and the tab bar under it. Singing has no dock (G-18 R10), so its pairs compare the whole screen.
	const bar = page.locator('[data-region="nowbar"]');
	const box = (await bar.count()) ? await bar.boundingBox() : null;
	if (!box || vw >= 1024) return undefined;
	// The page above whichever dock starts higher (G-18's pairs compare the bar itself), so where the prototype's pill
	// is the taller the app's top alone never takes a band of the prototype's bar.
	const nb = proto.locator('.nb').filter({ visible: true }).first();
	const protoTop = (await nb.count()) ? (await nb.boundingBox())?.y : undefined;
	return { x: 0, y: 0, width: vw, height: Math.floor(Math.min(box.y, protoTop ?? box.y)) };
}
const protoHintSeen = () => localStorage.setItem('enc-nowbar-hint', JSON.stringify({ opened: 1 }));
const appHintSeen = () => {
	const rec = JSON.parse(localStorage.getItem('enc-device') ?? '{}') as Record<string, unknown>;
	localStorage.setItem('enc-device', JSON.stringify({ ...rec, v: 1, seenHints: ['pill-hint'] }));
};

/** DL-BLD-10's card crops, where a screen's spec names its own: G-05-AT-05 crops each tile in the first two shelves (the
 *  lead crate and The room loves) on both sides, the prototype's `.tile` being the app's C2 tile. Every other screen
 *  compares the prototype's `.songcard` with the app's `[data-song-card]`. Shown tiles only: wide hides a song an
 *  earlier shelf showed (C-SHELF-03, the prototype's `.tile.dup`). */
const firstTwo = (page: Page, shelf: string, card: string): Locator =>
	page.locator(shelf).nth(0).locator(card).or(page.locator(shelf).nth(1).locator(card)).filter({ visible: true });
const CARD_CROPS: Record<string, { proto: (p: Page) => Locator; app: (p: Page) => Locator }> = {
	'G-05': {
		proto: (p) => firstTwo(p, '.grp', '.tile'),
		app: (p) => firstTwo(p, '[data-shelf]', '[data-song-card="tile"]')
	},
	// S-10 covers the page it opened over, whose cards stay in the DOM under it (inert); its own rows aren't cards.
	'S-10': {
		proto: (p) => p.locator('.songcard:not(.ghost)'),
		app: (p) => p.locator('[data-region="cantmake"] [data-song-card]')
	},
	// G-10's sheet opens over Discover, whose tiles are G-05's; its own cards are a cant song's 3 alternatives. G-15's
	// last call is that sheet at `/song/{id}` too (its `/save/{id}` pairs compare no page cards).
	...Object.fromEntries(
		['G-10', 'G-15'].map((s) => [
			s,
			{
				proto: (p: Page) => p.locator('.sheet .srow'),
				app: (p: Page) => p.locator('[data-region="song-sheet"] [data-song-card]')
			}
		])
	),
	// H-05, H-07, H-08, C-25 and G-11's sheet draw over Discover, and G-27's Pill Clap is Discover, whose tiles are
	// G-05's to compare (the prototype's `.tile`, no `.songcard`).
	...Object.fromEntries(
		['H-05', 'H-07', 'H-08', 'C-25', 'G-11', 'G-27'].map((s) => [
			s,
			{
				proto: (p: Page) => p.locator('.songcard:not(.ghost)'),
				app: (p: Page) => p.locator('[data-song-card]:not([data-song-card="tile"])')
			}
		])
	)
};

/** Opens the prototype side ready to compare and returns its page and console errors. */
async function openProto(page: Page, pair: Pair, vp: keyof typeof VIEWPORTS): Promise<string[]> {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
	await page.setViewportSize(VIEWPORTS[vp]);
	// The admin prototype opens signed in only on this tab's own sign-in (admin.js `S.signedIn`).
	if (signedInAdmin(pair.screen)) await page.addInitScript(() => sessionStorage.setItem('enc-admin', 'in'));
	if (HINT_SEEN.has(pair.screen)) await page.addInitScript(protoHintSeen);
	// G-11's pick is random (app.js `pickSurprise`); pinned, it takes the first that qualifies, as the fixture's does.
	if (pair.screen === 'G-11') await page.addInitScript(() => (Math.random = () => 0));
	// Its own context's clock (the caller opened one), paused before the page runs.
	const first = !!pair.proto && PROTO_FIRST_MOMENT.has(pair.proto);
	// Installed, the clock runs on from `start`, so it pauses a second ahead of now: `start + 1` is in its past once a
	// loaded host takes over a millisecond between the two calls ("Cannot fast-forward to the past", #3501). Nothing
	// has loaded yet, so the jump runs no page timer.
	if (first) {
		await page.clock.install({ time: Date.now() });
		await page.clock.pauseAt(Date.now() + 1000);
	}
	await page.goto(`${PROTO}/${pair.proto}`);
	if (first) await page.clock.runFor(100);
	await injectAppFonts(page);
	if (pair.mode === 'visual') await hideDevChrome(page);
	if (pair.mode === 'visual') await layerProtoSheet(page);
	await ruleProtoHalfSheet(page);
	if (pair.proto?.includes('/client/')) await ruleProtoTitleTracking(page);
	await rescrollProtoDrawer(page);
	const settle = pair.proto ? PROTO_SETTLE_MS[pair.proto] : undefined;
	if (settle) await page.waitForTimeout(settle);
	return errors;
}

/** QA-05: the ordered text of each `[data-region]` (app) or mapped selector (prototype). */
const regionText = (page: Page, selectors: Record<string, string>) =>
	page.evaluate((sel) => {
		const out: Record<string, string> = {};
		for (const [region, s] of Object.entries(sel))
			out[region] = [...document.querySelectorAll(s)].map((e) => (e as HTMLElement).innerText.trim()).join(' | ');
		return out;
	}, selectors);

/** Prototype selectors per data-region name, added per screen as its behaviour pairs come online. */
const PROTO_REGIONS: Record<string, Record<string, string>> = {};

/** TVS-39: the TV screens whose semantic snapshot is read (tv-semantic.ts), added screen by screen. */
const TV_SEMANTIC: Record<string, { proto: TvSelectors; app: TvSelectors }> = {
	'T-02': { proto: PROTO_TV, app: APP_TV },
	'T-03': { proto: PROTO_T03, app: APP_T03 },
	'T-04': { proto: PROTO_T04, app: APP_T04 }
};

/** Field-map pairs whose prototype state draws none of the mapped words, with the issue that owns it: skipped, since a
 *  known pair counts only once its prototype side has read something. */
const TV_PROTO_BLANK: Record<string, string> = {
	'T-06 Last call': 'EncoreUI-Assets#12 #T-03/last sets no band; the app has none either, as its plate says it (#4830)'
};

const ERROR_LEAD = 'no lead crate above the error line: it comes with the shelves that failed';
const S10_PINNED =
	"#3295's parity exception: the Now bar pill's top inset is the handle's reach (NowPill CLAIM 1), taller than the prototype's, so S-10's pinned primary above it sits that much higher (not clipped: the primary itself moves); the plate's border, heading and note and the handle's dot also land a sub-pixel row off";
const UNDO_IN_TOAST = 'and the confirm leaves "Undo for 5 seconds" to its toast';
const C13_CONFIRM =
	'C-13 rows are the C6 LineRow; the title is the spec\'s "Delete this crate?" where the prototype names the crate, ' +
	UNDO_IN_TOAST;
const HANDTO_SHEET =
	"a cold `#handto` doesn't make the prototype's Sam host, so its header has no HOST badge; and the picks sit ~3 px higher, their chips at C7's md size";
const PILL_FIRST_NAME =
	"less text: the pill names the singer by first name (pill.ts whoSings); the prototype's whole name";
const IDLE_PLAY = "#2980: the nothing-on card's Play for a ready song, which the prototype has no idle room for";
/** #5675 (DL-OWN-27, DL-BLD-189): Everyone lists every queued song under Round markers; the prototype, round 1 only. */
const ALL_ROUNDS =
	"#5675: Everyone lists Sam's later-round songs under Round markers; the prototype's line is round 1 only";
const IDLE_ALL_ROUNDS = `${IDLE_PLAY}; ${ALL_ROUNDS}`;
const STRIP_NEXT_NAME =
	"less text: the strip names who's next by first name (pill.ts); at 1024 the prototype's whole name wraps its middle column to three lines, so its strip is taller";
// The Songs group's metrics (A-23, A-24), where the spec or a ruling draws them otherwise than the prototype.
const ADMIN_STATUS =
	"00-shell §6: a result is StatusChip, C15's filled Tag, and ErrorLine is mono in the error colour, where the prototype's result is a bare icon and word and its error line a sunken box";
const ADMIN_PILL =
	"#4203: the status pill's lines are DotLines, so on a phone they wrap only between items, where the prototype's wrap mid-item; here the pill is a line taller or shorter";
const A24_REMAKE = "A-24 §3: Re-make is the primary button, where the prototype's is a ghost one";
// #4868: the app draws QualitySlider's readout now, from its own model names, where the prototype names the model id.
const A08_READOUT = `#4868 A-08: the slider readout and Stem model name the model as the app's catalog does; ${ADMIN_STATUS}`;
const A11_CHIP =
	"#4868 A-11: a report's singer chip is `sm`, where the prototype's is the default size, so each row is shorter";
const A23_RANGE_TRACK =
	"#4730: from 70em the range's column is at least its own min-width, where the prototype's auto-fit column is narrower and the range runs under Worker; so Worker, Model and Job type start further right, and Export's column fits the attempts count beside Download CSV, where the prototype's wraps it under, and the page below is a line higher";
const ROW_VALUE =
	"DL-BLD-73 (#3733): a Settings row's value stays beside its label whenever the two fit; the prototype's fixed label width drops it under";
const G29_ROWS =
	'#4081, #4113: a Settings row is one line at 320, its value beside the label or hidden when under ~4 letters fit; the prototype drops the value under the label';
const CHIP_COLUMN =
	"DL-BLD-84: a row's state chip sits in one column as wide as the widest word, so every title starts at one x, where the prototype's starts after each chip";
const A17_ORDER =
	"A-17 §5 (#3873): the rows are by last seen, newest first, where the prototype keeps its data's order";
const A09_MODEL_ROW =
	"A-09's phone Stem model row is SettingsRow (C13) with the wide row's help and its usage words (FRONTEND.md, A-09: each line's last line), where the prototype's phone row keeps only the name and value, so the rows below sit ~40 px lower";
// A-07's rows: each worker's status is StatusChip (00-shell §6), and the docs' "Kept against the prototype".
const A07_CHIP =
	"00-shell §6: a worker's status is StatusChip, C15's filled Tag, taller than the prototype's bare icon and word (and at 390 the offline one wraps), so each row and the rows below it move";
const A07_ROWS = `${A07_CHIP}; A-07: the Now line's song title isn't italic, as the app ships no italic face (base.css)`;
const A07_OFFLINE = `${A07_CHIP}; A-07 order: online workers first, then offline by last seen, where the prototype lists its data's order; A-07 sub line: the offline fixture has a song waiting and the summary says so (", 1 waiting", as A-06's), where the prototype's has none`;
const A06_QUICKSTART =
	"#5279: step 1's command is the Quickstart's `./dev.sh compose --stems up -d` (#5344), where the prototype's is `docker compose up -d worker`, so at 390 the longer command wraps and the step is taller";
/** A-10's sheet is the shared ResponsiveSheet: its size, inset and focus are every sheet's, not this screen's. */
const A10_SHEET = `C-SHT-03: the shared sheet is 546 px wide with its own handle inset, where the prototype's is 566 px; C-SHT-02: it focuses its title on open (no ring), where the prototype focuses its close button; ${ADMIN_STATUS}`;
const A10_KNOWN = { p390: A10_SHEET, t768: A10_SHEET, w1024: A10_SHEET, w1280: A10_SHEET };
const A24_BOTH = `${A24_REMAKE}; ${ADMIN_STATUS}`;
const A24_KNOWN = { p390: A24_BOTH, t768: A24_BOTH, w1024: A24_BOTH, w1280: A24_BOTH };
const A06_LAST_TRY =
	"#4107: the failed song's line names its last try (Kitchen laptop, stopped), where the prototype's names its first (Stage GPU, out of memory); at 1024 the longer line wraps";
const A14_FORGET = `#4938: with a proxy address set, a "Forget the proxy address" row sits under the address list, which the prototype doesn't have, so How guests join is lower; ${CHIP_COLUMN}`;
const A09_CONTROLS =
	"at 1024 the stacked columns run the slider and the Stem model select the pane's width: the shared slider's track is thinner than the prototype's range and the shared select's chevron is an icon, where the prototype's `.sel` draws a gradient caret";
const G23_SUBPAGE =
	"#5646 (DL-BLD-205): On deck is a subpage of the Now bar drawer (phone) or the side panel (wide), with a Back icon in its head, where the prototype's `#next` is still a page of its own under the Now bar";
const G23_KNOWN = {
	p390: G23_SUBPAGE,
	p320: G23_SUBPAGE,
	t768: G23_SUBPAGE,
	w1024: G23_SUBPAGE,
	w1280: G23_SUBPAGE,
	w1440: G23_SUBPAGE
};
const G21_BAR =
	"#3295's parity exception: Now bar inset kept for the 44 px handle (NowPill CLAIM 1), so the bar and the swap toast above it sit higher than the prototype's";
const G25_TOAST =
	'less text: no toast over the plate, whose words it repeated (the prototype\'s "Pick a ready song. You keep your spot.")';
const G25_WIDE = `the bar says "Nobody's singing" over the failed song (G-18's edge cases), where the prototype's says you're singing it; ${G25_TOAST}`;
const G25_PLATE = `${G21_BAR}; and ${G25_WIDE}`;
const G22_BAR =
	"#3295's parity exception: Now bar inset kept for the 44 px handle (NowPill CLAIM 1), so the bar and Waiting's actions pinned above it (AT-01) sit apart from the prototype's, whose actions scroll with the list";
const MINI_037 =
	"#5899 (intended diff): the mini-player's NG-037 rule, line 1 the song and line 2 its singer then your status, 62 px tall; the prototype's bar is the older one-line pill (singer · title), 49 px";
const TABS_NGSH =
	"#5898 (intended diff): ENC-NGSH-001's tabs Room · Search · You; the prototype's bar is Discover · Playlists · You";
const FLAT_NGSET_007 =
	'ENC-NGSET-007 (intended diff): C-11 is flat settings rows, no name-chip head, and Remove from the room asks in its row; the prototype heads the page with the name chip and asks in a sheet';
const WHO_NGSET_008 =
	'ENC-NGSET-008 (intended diff): Who can do what is seven Anyone / Host rows with Stop being host asked in its row, Hand over host is the person page’s Make host, and a locked control toasts "Alex locked this"; the prototype has ten lock switches, a Hand over sheet, a Stop alert and the C-24 locked sheet';
const G34_BAR =
	"#3295's parity exception: Now bar inset kept for the 44 px handle (NowPill CLAIM 1), so the bar and Save picture pinned above it sit 18 px higher than the prototype's";
const G34_SING =
	"G-19 §5: no rail while you sing; the prototype's page keeps the dropped rail's column (its `.scr:has(>.nb .nbnav)`)";
// A crate's songs are the shared C6 LineRow (⋯ and the ≡ grip, ≤ 1 tag), per docs/FRONTEND.md#c-13-crate-editor;
// the prototype draws playlist rows (a handle left of the card, × right of it).
const CRATE_ROWS = 'C-13 rows are the C6 LineRow (docs/FRONTEND.md#c-13-crate-editor)';
// The prototype's own drawing: its search field blows up inside the sheet, and its rows' art doesn't draw.
const C14_PROTO = "the prototype's sheet draws an oversized search field and rows with no art";
// The lean pages are shorter, so at a phone the Now bar's 44 px handle inset (#3295) covers a row the prototype's clears.
const NOWBAR_ROW = 'the Now bar, inset for its handle (#3295), covers a row';
// At 390 the prototype's Times rows put the stepper under its label (`.setr .tx` grows from 1.3 rails), where the app
// keeps it beside; with no captions on the phase cards (#4655) more of the Times card is above the Now bar.
const C07_TIMES = "the prototype's Times stepper wraps under its label at 390; the app's stays beside it";
// DL-BLD-302 (#4868): Show is the spec's quiet tap-size button, the prototype's a small ghost one.
const A04_SHOW =
	"DL-BLD-302 (#4868): at 390 Show, under the field, is the spec's quiet tap-size button, taller than the prototype's small one, so Sign in sits lower";
// A-18: the not-found pane's way out (S-03), which the prototype's head-alone pane doesn't draw.
const A18_BACK =
	"#4868: an unknown account's pane has Back to Accounts under its head; the prototype's has the head alone";
// #4802 (#4778's batch, FRONTEND "Only ready songs are Ready tonight"): the prototype keeps Under Pressure, still being
// made, under Ready tonight with its "2 min to get ready" tag; the app moves it to the head of Not ready yet.
const G06_MAKING = '#4802: a song still being made heads Not ready yet; the prototype lists it under Ready tonight';
// #5160 (FRONTEND "Only ready songs are Ready tonight"): the prep tag says the box's own make time, or "To make" with
// none; the prototype's "2 min to get ready" wraps a tile's tag to two lines, so its shelves below sit ~20 px lower.
const PREP_CLOCK =
	"#5160: a song still to be made wears the clock tag with the box's own time, or To make; the prototype prints 2 min to get ready";
// #4802 / #4831 at 320: a row's tags stay one line, cut with "…" ("2 min to get r…", "Sung 6×"), and ✓ Added is its
// circle, where the prototype folds them into a taller row.
const ROW_ONE_LINE =
	'#4802/#4831: at 320 a row keeps its tags on one line and Added as its ✓ circle; the prototype folds';
// The prototype's emptied `<small>` keeps its grid's 2.4 px row gap; the app draws no empty element. Both marks go
// when EncoreUI-Assets#34 drops the `<small>`s (the no-strip rule: no protoDrop for them).
const C05_TILES = "EncoreUI-Assets#34: at 320 each style tile's empty description `<small>` makes it 2.4 px taller";
const C03_ROWS =
	"EncoreUI-Assets#34: each (i) row's closed-pop `<small>` makes it 2.4 px taller, so the rows below move";
// ENC-NGSET-005 (AT-SET-17): Add a screen is the dashed row ending the list and opens there with the invite, where the
// prototype pins a primary button above the Now bar and opens C-09's sheet over the page.
const C08_ADD_ROW =
	'ENC-NGSET-005: Add a screen is a row ending the list, opening in place; the prototype pins a button and a sheet';
const S04_BAR =
	"#3295's parity exception: Now bar inset kept for the 44 px handle (NowPill CLAIM 1, 18 px over the prototype's md), so Save picture, pinned above it, sits that much higher";
const G30_BAR =
	"#3295's parity exception: Now bar inset kept for the 44 px handle (NowPill CLAIM 1, 18 px over the prototype's md), so Save, pinned above it, sits that much higher";
const G27_SNAP =
	"the drawer opens on the song card at its first snap, 50 % (C-DRW-01); the prototype's #now opens it at full height";
const G30_FIRST =
	"the app names who has a colour, and the Now pill's singer, by first name ('Anne-Marie too'); the prototype by full name";
const BAR_FIRST =
	"the wide Now bar names the singer and who's next by first name ('Anne-Marie', 'Bartholomew'); the prototype's by full name, so its middle stacks";
const G28_WAIT =
	"Discover under the sheet (G-05's), the wait reads 12 min against the prototype's 14, and the rows ~1 px apart";
const H03_CENTRE =
	'arriving lands on the first fix centred above the Now bar (--dock-h), so the page sits ~6 px higher than the prototype';
const SPLIT_MOMENTS = "Tonight's moments stay in the page in the split view (#3382 ruling)";
/** A §2 state the app can't be in, so its pair has no app URL by design rather than a route still to map. */
const NO_APP_STATE: Record<string, string> = {
	'C-24 Not locked (prototype only)':
		"C-24 §2 names this row prototype only: the prototype locks Skip and TV look but not Turns, and the app's one " +
		'`settings` lock covers Turns, TV look and sound together (kept, ruled simpler; #3653)'
};
const C01_WRAP = 'Take host wraps under the no-host text at 320 (C-01 §3)';
/** One mark at each of `at`; by default a split view's wide widths: C-01 splits at 1024, 1280 and 1440 (C-01 §3). */
const splitKnown = (why: string, at: Pair['viewports'] = ['w1024', 'w1280', 'w1440']) =>
	Object.fromEntries(at.map((vp) => [vp, why]));
const H08_TOAST =
	"the prompt reads as one line; the prototype's toast sets its bold lead and the rest as two columns, a line taller";
// At a phone, the prototype's Now bar still shows Theo singing in a room it emptied (EncoreUI-Assets#25).
const C10_ONLY = 'EncoreUI-Assets#25';
// From 768 the quiet button's edge and fill differ too, which with the bar takes the pair past its tolerance.
const C10_QUIET = `${C10_ONLY}; #5127 ruling (#5164): Show the join code is the spec's quiet button, the prototype's filled`;
const C12_QUIET = "#5127 ruling (#5164): New crate is the spec's quiet button; the prototype's is filled";
const C07_LAST_CALL = "DL-BLD-104 (#5168): Times starts with the Last call switch, which the prototype doesn't have";
const C01_SPLIT = `${SPLIT_MOMENTS}; #5091 (#5128): with the heading hidden, the checks' (i) lines up with the column`;
// The #5195 lean-copy rulings (#5209) and #5234's (#5251): lines the prototype draws that the app leaves out.
const G18_NO_HINT = `#5195 (#5209): "Nobody's singing" has no "Be first: add a song" line under it`;
const G24_NO_SETNOW =
	"#5195 (#5209): You're up says what's set only when the singer changed it; at the room's key and guide there's no line, so the column is a line shorter";
const G24_NO_CAPTION = `#5195 (#5209): Singing has no "On the TV now" caption, so the lyrics box is a line shorter and the page sits lower`;
const G24_END_CARD = `${G24_NO_CAPTION}; the End song confirm rises over the song card where the prototype's clears it`;
const S01_NO_SETNOW = `${G24_NO_SETNOW}: the offline plate lands a pixel shorter`;
const G02_NO_REASON = `#5195 (#5209), #5234 (#5251): Find's "Type the whole code" isn't drawn (a tap toasts it), so Find sits at the bottom, a line lower`;
// The prototype's People page draws its default seven whatever the moment; the packed room (10 pairs read it) has 14.
const C10_PACKED =
	"EncoreUI-Assets#33: the prototype's people page ignores the packed moment (7 here, the app's packed room 14)";
// The dialog's edges and the row's title land on the prototype's rows (centred in layout or by translate alike); the
// row's artist line and tag sit 1 px higher, so card0 differs (~1 %). #3760's probe: every part of the row has the same
// box, font, size and line height as the prototype's (to 0.001 px), so this is not a layout gap. The row's fractional
// top (289.063 at w1280) rasterizes inside the app's fixed, contained dialog and the prototype's absolute .sheet
// differently: the artist ink lands on rows 33-43 not 34-44, the tag's on 54-79 not 53-79. Dropping the translate
// (top/left in px) cuts it to 303 px from 359; dropping contain, the transition or the scrollers' overflow doesn't.
const G10_ALT_ROW =
	"#3760: wide, the cant sheet's first alternative draws its artist line and Sung tag 1 px higher than the prototype's; the dialog's edges and the title match";
const G10_TWIN_STACK =
	"DL-BLD-79 (#3866): at 320 the sheet's twin buttons keep one-line labels and stack, where the prototype's sit side by side, each label on two lines; the subtitle wraps between DotLine items (#3865), where the prototype's starts a line with its dot";
const G10_ASK =
	"#4515 (intended diff): the song is already Jo's turn, so the sheet offers Sing with Jo and Add mine; the prototype predates the ask";
const TWIN_WHOLE =
	"#4148: at 320 a twin row wraps whole buttons, each label on one line, where the prototype's sit side by side and break their labels";
const DOTS_WHOLE =
	"#4219: a guest phone's dot lines break only between items (DotLine), a line row's later line too, so a dotted item wraps whole onto its own line where the prototype's breaks inside it";
const ACCOUNT_FLAT = 'ENC-NGSET-011: Account has no state plate or group title (settings.md `account`)';
const S07_DOTS =
	"#4148: S-07's recap is a DotLine (#3865), so at 320 a wrapped line never ends on its dot; the prototype's leaves the dot at the line's end";
const SING_START =
	"the prototype's bare #singing is Sam's song at its start (0:00, no cheers yet); the app's singing fixture is theo's turn 60 s in, with cheers, as G-24's Singing, which passes";
// DL-BLD-202 (#5495): while you sing the phone keeps its tabs, and Singing is a full-screen sheet over them.
const SING_TABS =
	"DL-BLD-202 (#5495): while you sing the phone keeps its tabs and the singer's mini-bar; the prototype drops them";
const SING_SHEET =
	'DL-BLD-202 (#5495): Singing is a full-screen sheet: the lyrics fill the height over one icon row, with ✕ and ⋯ in its head';
// #5615 (intended diff): the singer's own Pause, on Singing's icon row and on the mini-bar beside End; the prototype's
// singer reaches it only through the drawer.
const SING_PAUSE =
	"#5615: the singer's Pause (Resume while paused) is on Singing's icon row and the mini-bar; the prototype's is the drawer's alone";
// G-19 §5 again: while you sing the app has no Now bar, so no strip to open the panel from.
const SING_NO_BAR = `${SING_START}; and while you sing the app has no Now bar (G-19 §5), so its panel never opens`;
const H07_DIALOG = "the dialog's body sits 1 px above the prototype's from 1024 (#4819)";
// #5385: a row already whole on screen, short only of the spare row, moves just that far, so the card stays in view;
// the prototype's scrollPart puts it mid-sheet.
const YOUR_ROW_NEAR =
	"your row is already whole on screen, so the drawer keeps the card in view where the prototype's scrolls it mid-sheet (#5385)";
const S04_WIDE_SKELETON =
	"wide, each loading shelf fills the shelves' one-row grid; the prototype's draws 3 tiles (S-04, #4990)";
// #5901 (ENC-NGSH-004): the shared states on the new shell; the pinned prototype draws the older ones.
const NGSH_LINE =
	"#5901 (intended diff): ENC-NGSH-004's connection banner is one slim line, no plate or icon; the prototype draws the warn plate";
const NGSH_STATE =
	"#5901 (intended diff): ENC-NGSH-004's shared state is its title and line alone, no disc, the action under them, in the next-gen words";
const NGSH_ENDED =
	"#5901 (intended diff): ENC-NGSH-004's S-07 says That's the night and its actions sit under the facts; the prototype's are pinned low";
const NGSH_PHONE = { p390: NGSH_STATE, p320: NGSH_STATE };
const NGSH_BANNER = { p390: NGSH_LINE, p320: NGSH_LINE };
/** Phone and admin pairs that differ on purpose at a viewport, with the reason: expected to fail, as TV_KNOWN's. */
const PHONE_KNOWN: Record<string, Partial<Record<keyof typeof VIEWPORTS, string>>> = {
	// StatusChip's plate (ADMIN_STATUS) is a part mark (PART_MARKS); these are each pair's own differences.
	'A-06 A song failed tonight': {
		w1024: A06_LAST_TRY,
		w1280: `${CHIP_COLUMN}; ${A06_LAST_TRY}, at 1280 too past the chip column; ${ADMIN_STATUS}`
	},
	// DL-BLD-84 (#3871): state chips sit in one column as wide as the widest word, so the titles start at one x. That
	// column is there once a chip sits beside its title, at 768 and up; at 390 and 320 the chip sits above it.
	'A-06 First run': { p390: A06_QUICKSTART, t768: CHIP_COLUMN, w1024: CHIP_COLUMN, w1280: CHIP_COLUMN },
	// w1280 matches since the lock took .iconb's fill and edge (#5167).
	'A-15 default': { t768: CHIP_COLUMN, w1024: CHIP_COLUMN },
	'A-14 plain http:': { t768: A14_FORGET, w1024: A14_FORGET },
	'A-08 CPU worker, all default': { w1024: A08_READOUT },
	'A-08 Model missing': { w1440: A08_READOUT },
	'A-11 Reports': { p390: A11_CHIP, w1024: A11_CHIP, w1280: A11_CHIP, w1440: A11_CHIP },
	'A-23 Laptop, 7 days': { w1280: A23_RANGE_TRACK },
	'A-18 Deleted / unknown': { p390: A18_BACK, t768: A18_BACK, w1024: A18_BACK, w1280: A18_BACK },
	'A-04 Key form': { p390: A04_SHOW },
	'A-04 Session ran out': { p390: A04_SHOW },
	'A-07 default': { p390: A07_ROWS, t768: A07_ROWS, w1024: A07_ROWS, w1280: A07_ROWS },
	'A-07 first run': { p390: ADMIN_PILL },
	'A-08 GPU worker with 2 overrides': { p320: ADMIN_PILL },
	'A-09 default': { p390: A09_MODEL_ROW, t768: A09_MODEL_ROW, w1024: A09_CONTROLS },
	'A-17 default': { p390: A17_ORDER, t768: A17_ORDER, w1024: A17_ORDER, w1280: A17_ORDER },
	'A-17 with a host:': { p390: A17_ORDER, t768: A17_ORDER, w1024: A17_ORDER, w1280: A17_ORDER },
	'A-12 With 1 report': { p390: `${ROW_VALUE} (Move all the words)` },
	'A-12 No report': { p390: `${ROW_VALUE} (Move all the words)` },
	// ENC-NGSET-011 (settings.md `account`, AT-SET-27): Account is one flat group with no state plate or group title,
	// and a kept phone's ends in Log out on this phone and Delete your history, asked in their rows; the prototype keeps
	// the plate and the title, and those two on You.
	'G-31 kept': { p390: "Account's Log out and Delete your history rows (ENC-NGSET-011)" },
	'G-31 not kept': { p390: ACCOUNT_FLAT, p320: ACCOUNT_FLAT },
	// The rows that fit at 320 and no wider phone: "Away 12 min" and "Here since 21:10" beside Tonight, and Account's
	// "Tonight". Each passes at 390, where the prototype keeps them beside too.
	'C-11 Someone else, no host': { p320: ROW_VALUE },
	'C-11 Away person': { p320: ROW_VALUE },
	'G-37 After log out / delete': { p320: `${ROW_VALUE} (Account)` },
	// #4081, #4113: at 320 each row stays one line, so Name and colour drops "Sam" and Account keeps "Tonight" beside.
	'G-29 default, no host, tonight only': { p320: G29_ROWS },
	'G-29 someone-else-host (Alex, 1 locked)': { p320: G29_ROWS },
	'G-29 late phase': { p320: G29_ROWS },
	'A-07 model missing': { p390: A07_ROWS, t768: A07_ROWS, w1024: A07_ROWS, w1280: A07_ROWS },
	'A-07 offline': { p390: A07_OFFLINE, t768: A07_OFFLINE, w1024: A07_OFFLINE, w1280: A07_OFFLINE },
	'A-10 default': A10_KNOWN,
	'A-10 default 2': A10_KNOWN,
	'A-10 default 3': A10_KNOWN,
	'S-04 Story card (your night)': { p390: S04_BAR, p320: S04_BAR, t768: S04_BAR },
	'S-04 Shelves of tiles (Discover)': { w1024: S04_WIDE_SKELETON, w1280: S04_WIDE_SKELETON, w1440: S04_WIDE_SKELETON },
	// S-06-AT-04's endnight: the confirm matches; Room settings under it at `theo` is C-01's, as C-01's own 320 mark.
	'S-06 With the alt action': { p320: 'Room settings under the confirm: Take host wraps at 320 (C-01 §3)' },
	// G-30's Save is pinned above the same Now bar; wide has no pill, and passes.
	'G-30 default': { p390: G30_BAR, p320: G30_BAR, t768: G30_BAR },
	'G-30 packed (long names)': {
		p390: G30_FIRST,
		p320: G30_FIRST,
		t768: G30_FIRST,
		w1024: G30_FIRST,
		w1280: G30_FIRST,
		w1440: G30_FIRST
	},
	'G-29 packed (long names)': { p320: G29_ROWS, w1024: BAR_FIRST },
	// G-27's drawer pairs open the song card at its first snap (G27_SNAP, a part mark: PART_MARKS).
	"G-27 Singer's ripple 2": {
		p390: SING_START,
		p320: SING_START,
		t768: SING_START,
		w1024: SING_START,
		w1280: SING_START,
		w1440: SING_START
	},
	'G-28 Invite to answer': { p390: G28_WAIT, p320: G28_WAIT, t768: G28_WAIT, w1024: G28_WAIT },
	// Discover at theo with the hint seen (HINT_SEEN). G-27 isn't in BAR_BAND, so its bar is compared whole.
	'G-27 Pill Clap': {
		p390: '#3295\'s parity exception: Now bar inset kept for the 44 px handle (NowPill CLAIM 1), so the bar sits 18 px higher than the prototype\'s; its status line also spaces "here" and sets the apostrophe in "What\'ll" a few pixels apart'
	},
	'H-05 Your own song (End song) 2': {
		p390: SING_START,
		p320: SING_START,
		t768: SING_START,
		w1024: SING_START,
		w1280: SING_START,
		w1440: SING_START
	},
	'H-08 Prompt: peak → late': { p390: H08_TOAST, p320: H08_TOAST, t768: H08_TOAST },
	'H-08 Prompt: late → peak': { p390: H08_TOAST, p320: H08_TOAST, t768: H08_TOAST },
	// The sign, its glow and the page under it are the other S-07 pairs', which pass at every size; here, at 320 only,
	// the room's ground (EncShell's, under every moment) lands lighter behind "Night saved" than the prototype's.
	'S-07 Night saved (you ended it)': {
		p390: NGSH_ENDED,
		p320: "the room's ground glow sits lighter behind the sign at 320 (EncShell's)"
	},
	"A-24 Couldn't be made (OOM, then hung twice)": A24_KNOWN,
	'A-24 Failed tonight, singer kept their spot': A24_KNOWN,
	// Less text beats the prototype: its pill prints the singer's whole name (`person(…).name`, app.js :290).
	'G-05 Packed': { w1024: STRIP_NEXT_NAME },
	// The nightly matrix's 1024 (#2141): the same in the strip, on every page under it.
	'G-12 packed': { w1024: STRIP_NEXT_NAME },
	'G-13 late, packed 2': { w1024: STRIP_NEXT_NAME },
	// The split view keeps Tonight's moments in the page under the checks (the conductor's ruling on #3382); the
	// prototype has them in the left column only, so the page is taller and the first problem scrolls further up.
	'H-03 First run: Phones can join and Making new songs not ready (2 to fix, hard blocker)': {
		p390: H03_CENTRE,
		p320: H03_CENTRE,
		// The nightly matrix's 1024 (#2141); against the lean prototype it matches at 1280 and 1440.
		...splitKnown(SPLIT_MOMENTS, ['w1024'])
	},
	'H-04 Song maker off (box)': {
		p320: 'Take host wraps under the no-host text at 320 (C-01 §3)',
		// It matches at 1280 since #3518 and at 1440 too (#2161's matrix run); the nightly matrix's 1024 keeps the mark.
		...splitKnown(SPLIT_MOMENTS, ['w1024'])
	},
	// C-01's First run is H-03's state, with the same differences; against the lean prototype it matches from 1280.
	'C-01 First run (H-03)': {
		p390: H03_CENTRE,
		p320: H03_CENTRE,
		...splitKnown(SPLIT_MOMENTS, ['w1024'])
	},
	// The same for C-01's and H-04's split pairs, whose split list draws its values, Crates' count included (#3528).
	// C-01 checks 1024 and 1440 too. Since the area list shows each area's value (#3518), some states match at
	// the wider splits; each pair lists the widths where it still differs.
	...Object.fromEntries(
		(
			[
				['C-01 Party on, every check ready, no host', ['w1024']],
				['C-01 Alex is host, Skip locked (shared night)', undefined],
				['C-01 Alex locked everything', ['w1024']],
				['C-01 No host, 1 box problem', ['w1024']],
				["C-01 You're the host", ['w1024']],
				['C-01 Offline', undefined],
				['H-04 All ready, party on', ['w1024']],
				['H-04 Lock everything', ['w1024']]
			] as const
		).map(([k, at]) => [
			k,
			{
				// Lock everything matches at 1280 and 1440: its list's values are all "Locked", which the app draws.
				...splitKnown(SPLIT_MOMENTS, at && [...at]),
				// At 1280 the (i)'s move (#5128) takes these three past their tolerance too.
				...(/^C-01 (Party on|Alex locked|You're the host)/.test(k) ? { w1280: C01_SPLIT } : {}),
				// C-01 §3: at 320 Take host wraps under the no-host text; the prototype keeps it beside a narrow column.
				...(/Party on|All ready|1 box problem|Offline/.test(k) ? { p320: C01_WRAP } : {})
			}
		])
	),
	// The same in the pill's line 1, where the prototype's whole name shows past 320 (at 320 both cut to "…"); the
	// wide bar's crop, whose middle stacks on the prototype's full names. Over Waiting the pill is line 1 alone
	// (R5-26), so at 320 too the prototype's whole name cuts where the app's first name leaves room for the song.
	...Object.fromEntries(
		['G-18 Packed (long names, budget)', 'G-18 Packed (long names, budget) 2'].map((k, i) => [
			k,
			{
				p390: PILL_FIRST_NAME,
				...(i === 0 ? { p320: PILL_FIRST_NAME } : {}),
				t768: PILL_FIRST_NAME,
				w1024: BAR_FIRST,
				w1280: PILL_FIRST_NAME,
				w1440: BAR_FIRST
			}
		])
	),
	// The app's lead crate comes with the shelves (D-10's one answer), so when they fail it has none; the prototype
	// draws its lead from its own crates (app.js:359) above the error line.
	'G-05 Error': {
		p390: ERROR_LEAD,
		p320: ERROR_LEAD,
		t768: ERROR_LEAD,
		w1024: ERROR_LEAD,
		w1280: ERROR_LEAD,
		w1440: ERROR_LEAD
	},
	// The bar's own content, which G-18's pairs compare: at 320 the prototype's "You're next" pill is 36 px taller than
	// the app's (149 against 113), so it reaches up into the page above the app's bar that BAR_BAND compares.
	'G-05 Host locked Skip (crates open)': {
		p320: "the prototype's You're next pill is 36 px taller at 320 (G-18's pairs)"
	},
	"G-10 Can't make tonight": {
		// #4843 (FRONTEND G-10 "Below 22.5em"): at 320 the title takes its own row under the art, ⋯ and ×, where the
		// prototype's sits beside the art, so the alternatives below move down.
		p320: '#4843: below 22.5em the sheet title takes its own row under the art; the prototype keeps it beside',
		w1024: G10_ALT_ROW,
		w1280: G10_ALT_ROW,
		w1440: G10_ALT_ROW
	},
	...Object.fromEntries(
		[
			'G-10 Ready, not in line ("You\'d be 3rd · about 10 min")',
			'G-10 Your next pick ("Your next turn · 3rd · …")',
			'G-10 Needs prep',
			'G-10 Wide (centred dialog)'
		].map((k) => [k, { p320: G10_TWIN_STACK }])
	),
	// #4515 (intended diff): at theo Jo already has Dancing Queen in the line, so the app's sheet says "Jo has it · 1st"
	// and offers Sing with Jo, then Add mine; the prototype predates the ask and adds a later round.
	'G-10 In the line, another song ("Goes in your songs, a later round")': {
		p390: G10_ASK,
		p320: G10_ASK,
		t768: G10_ASK,
		w1024: G10_ASK
	},
	'G-10 Last call, might not make it': { p320: DOTS_WHOLE },
	'G-15 last call': { p320: DOTS_WHOLE },
	'G-24 Singing': {
		p390: SING_SHEET,
		p320: TWIN_WHOLE,
		t768: SING_SHEET,
		w1024: G24_NO_CAPTION,
		w1280: G24_NO_CAPTION
	},
	'G-24 Singing 2': {
		p390: SING_SHEET,
		p320: TWIN_WHOLE,
		t768: SING_SHEET,
		w1024: G24_NO_CAPTION,
		w1280: G24_NO_CAPTION
	},
	"G-24 You're up": { w1024: G24_NO_SETNOW, w1280: G24_NO_SETNOW },
	'G-24 End song confirm': {
		p390: `${SING_SHEET}, under the confirm`,
		p320: `${SING_SHEET}, under the confirm`,
		t768: `${SING_SHEET}, under the confirm`,
		w1024: G24_END_CARD,
		w1280: G24_END_CARD
	},
	// The room's End the night confirm at the finale, where Sam is singing: the app's tabs stay under it.
	'H-09 Confirm, nothing waiting': { p390: SING_TABS, p320: SING_TABS, t768: SING_TABS },
	'G-26 Open over Singing': { t768: G24_NO_CAPTION },
	'G-26 At the finale': { t768: G24_NO_CAPTION },
	"S-01 You're up (count holds, R4C-05)": {
		...NGSH_BANNER,
		w1024: S01_NO_SETNOW,
		w1280: S01_NO_SETNOW,
		w1440: S01_NO_SETNOW
	},
	'S-01 Discover, browsing': NGSH_BANNER,
	'S-01 Join, offline': NGSH_BANNER,
	'S-01 Waiting': NGSH_BANNER,
	'S-01 Wide': NGSH_BANNER,
	'S-01 You / settings pages': NGSH_BANNER,
	'S-01 You / settings pages 2': NGSH_BANNER,
	'S-02 Default': NGSH_PHONE,
	'S-03 Default': NGSH_PHONE,
	'S-03 From a night': NGSH_PHONE,
	'S-08 Removed by Alex': NGSH_PHONE,
	'S-08 Removed, (Alex is host)': NGSH_PHONE,
	'S-09 Default': NGSH_PHONE,
	'S-09 130 %': NGSH_PHONE,
	// The same moment column on Join (G-01, S-11) and S-03's page under a route's own not-found (C-11, C-13, G-34).
	'G-01 Finding (L)': NGSH_PHONE,
	'G-01 Ended (X)': NGSH_PHONE,
	'G-01 Room full': NGSH_PHONE,
	'S-11 Default': NGSH_PHONE,
	'S-11 130 %': NGSH_PHONE,
	'C-11 Unknown': NGSH_PHONE,
	'C-13 Not found': NGSH_PHONE,
	'G-34 Not found': NGSH_PHONE,
	'H-09 Night saved (ender)': { p390: NGSH_ENDED, p320: NGSH_ENDED },
	"S-07 Party's over, you didn't sing": { p390: NGSH_ENDED, p320: NGSH_ENDED },
	'G-18 Nobody singing, empty': { p390: G18_NO_HINT, p320: G18_NO_HINT, t768: G18_NO_HINT },
	'G-02 Default (empty)': { p320: G02_NO_REASON },
	'G-13 empty (new list)': { p320: TWIN_WHOLE },
	'S-07 Already kept (See your night is the button)': { p390: NGSH_ENDED, p320: `${S07_DOTS}; and ${NGSH_ENDED}` },
	"S-07 Party's over, you sang": { p390: NGSH_ENDED, p320: `${S07_DOTS}; and ${NGSH_ENDED}` },
	'S-10 base route': { p390: S10_PINNED, p320: S10_PINNED, t768: S10_PINNED },
	'C-10 Only you': { p390: C10_ONLY, p320: C10_ONLY, t768: C10_QUIET, w1024: C10_QUIET, w1280: C10_QUIET },
	'C-12 Default: Belters, Duets, Warm-up, Last call': {
		p390: C12_QUIET,
		t768: C12_QUIET,
		w1024: C12_QUIET,
		w1280: C12_QUIET
	},
	'C-03 Sound works (default)': { p390: C03_ROWS, p320: C03_ROWS, t768: C03_ROWS, w1280: C03_ROWS },
	'C-03 Split': { p390: C03_ROWS, p320: C03_ROWS, t768: C03_ROWS, w1280: C03_ROWS },
	'C-05 Default (Song colours)': { p320: C05_TILES },
	'C-05 Late phase (no beat pulse)': { p320: C05_TILES },
	'C-06 Default': { p390: NOWBAR_ROW, p320: NOWBAR_ROW },
	'C-06 Late phase': { p390: NOWBAR_ROW, p320: NOWBAR_ROW },
	// At 320 the bar covers Late night's card at late; peak's rows now clear it and pass.
	'C-07 Auto, peak': { p390: C07_TIMES, t768: C07_LAST_CALL, w1024: C07_LAST_CALL, w1280: C07_LAST_CALL },
	'C-07 Auto, late': {
		p390: C07_TIMES,
		p320: NOWBAR_ROW,
		t768: C07_LAST_CALL,
		w1024: C07_LAST_CALL,
		w1280: C07_LAST_CALL
	},
	"G-06 Can't make tonight group": {
		p390: G06_MAKING,
		p320: G06_MAKING,
		t768: G06_MAKING,
		w1024: G06_MAKING,
		w1280: G06_MAKING
	},
	'G-06 A result already in your songs': { p320: ROW_ONE_LINE },
	'G-07 The room loves': { p320: ROW_ONE_LINE },
	'G-07 A song in your songs': { p320: ROW_ONE_LINE },
	"G-08 Belters (peak's crate)": { p320: ROW_ONE_LINE },
	'G-08 Duets': { p320: ROW_ONE_LINE },
	// #5646 (DL-BLD-205): On deck is the Now bar drawer's subpage, so every width differs from the prototype's
	// full-page `#next` until EncoreUI-Assets redraws it.
	'G-23 On deck, after Priya & Mina': G23_KNOWN,
	'G-23 No partner yet (open duet unclaimed)': G23_KNOWN,
	'G-23 On deck, nobody singing ("As soon as the TV is ready")': G23_KNOWN,
	// shortcut: marked until the bar clip covers G-34. Save picture is pinned above the bar (the prototype's `.go.stick`).
	...Object.fromEntries(
		[
			'G-34 Past night (with a duet)',
			'G-34 Past night (no duet)',
			"G-34 Tonight, Sam hasn't sung",
			'G-34 Tonight, last call'
		].map((k) => [k, { p390: G34_BAR, p320: G34_BAR, t768: G34_BAR }])
	),
	// The finale's tab bar is dropped from the prototype (G-19 §5, PAIR_MASKS), so a phone or tablet differs by the
	// bar's inset alone. Wide, the dropped rail's column stays: `.scr:has(>.nb .nbnav)` pads the prototype's page.
	'G-34 Tonight, Sam sang (finale)': {
		p390: `${G34_BAR}; ${SING_PAUSE}`,
		p320: `${G34_BAR}; ${SING_PAUSE}`,
		t768: `${G34_BAR}; ${SING_PAUSE}`,
		// 1024 passes since the rail stays while you sing (DL-BLD-202).
		w1280: `${G34_SING}; ${SING_PAUSE}`,
		w1440: `${G34_SING}; ${SING_PAUSE}`
	},
	// shortcut: marked until the bar clip covers G-21. Swap flow's toast sits above the bar, so the taller bar moves it
	// too.
	'G-21 Swap flow': { p390: G21_BAR, p320: G21_BAR, t768: G21_BAR },
	// shortcut: marked until the bar clip covers G-25. Its plate matches; wide, the bar's words and the prototype's
	// toast differ, both for good.
	'G-25 Discover turn-swap plate': {
		p390: G25_PLATE,
		p320: G25_PLATE,
		t768: G25_PLATE,
		w1024: G25_WIDE,
		w1280: G25_WIDE,
		w1440: G25_WIDE
	},
	// At 1280 the C-01 list beside them is masked (harness.ts), as C-02's to C-12's.
	'C-13 Default, 7 songs': { p390: CRATE_ROWS, p320: CRATE_ROWS, t768: CRATE_ROWS, w1280: CRATE_ROWS },
	'C-14 Added': { p390: CRATE_ROWS, p320: CRATE_ROWS, t768: CRATE_ROWS, w1280: CRATE_ROWS },
	'C-14 Opening (history list, nothing ticked)': {
		p390: C14_PROTO,
		p320: C14_PROTO,
		t768: C14_PROTO,
		w1280: C14_PROTO
	},
	// The confirm the prototype opens by hash, cold (a fixture state in the app, AR-34).
	'C-13 Delete confirm': { p390: C13_CONFIRM, p320: C13_CONFIRM, t768: C13_CONFIRM, w1280: C13_CONFIRM },
	// The phones' and tablet's match since the lean sheet (#3749).
	'C-23 Hand over sheet': { w1280: HANDTO_SHEET },
	// #2980 (shipped in #2966): with nothing on and a ready song waiting, the now card has Play; the prototype has no idle room.
	'G-20 Empty': {
		p390: IDLE_ALL_ROUNDS,
		p320: IDLE_ALL_ROUNDS,
		t768: IDLE_ALL_ROUNDS,
		w1024: IDLE_ALL_ROUNDS,
		w1280: IDLE_ALL_ROUNDS,
		w1440: IDLE_ALL_ROUNDS
	},
	'C-24 Locked ⋯ items / Room sheet': {
		p390: ALL_ROUNDS,
		p320: ALL_ROUNDS,
		// w1024 up: the Room sheet covers the line, so the pair matches (1440 in the Dec 19 nightly, #5881).
		t768: ALL_ROUNDS
	},
	// The tablet's sheet shows Sam's 8th row whole without scrolling; the phones' are short of it and scroll as before.
	'G-20 Packed, scrolled to 8th': { t768: YOUR_ROW_NEAR },
	'C-10 Packed': { p390: C10_PACKED, p320: C10_PACKED, t768: C10_PACKED, w1024: C10_PACKED, w1440: C10_PACKED },
	'C-08 Default (TV in sync, Kitchen tablet 0.8 s behind)': {
		p390: C08_ADD_ROW,
		p320: C08_ADD_ROW,
		t768: C08_ADD_ROW,
		w1024: C08_ADD_ROW,
		w1280: C08_ADD_ROW
	},
	// Lean PR 9 (#3548): the Host group's sheets and pages match; these wait for the copy their other half owns.
	// The hub under the sheet is C-01's no-host card, as C-01's own 320 marks.
	'C-22 No host: Take host?': { p320: 'Take host wraps under the no-host text at 320 (C-01 §3)' },
	// #4819: with both button stacks out (harness PAIR_MASKS), the centred dialog's head and chips sit 1 px higher
	// than the prototype's; the phones' bottom sheet and the tablet match.
	'H-07 Deep-link sheet': { w1024: H07_DIALOG, w1280: H07_DIALOG }
};
// The wide matrix (#2141): at 1024 and 1440 these C pairs' diffs show the same causes as at 1280, so each takes its
// 1280 reason. C-01 marks its own split widths (splitKnown).
for (const [k, vps] of [
	['C-08 Default (TV in sync, Kitchen tablet 0.8 s behind)', ['w1440']],
	['C-03 Sound works (default)', ['w1024']],
	['C-03 Split', ['w1024', 'w1440']],
	['C-13 Default, 7 songs', ['w1024', 'w1440']],
	['C-13 Delete confirm', ['w1024', 'w1440']],
	['C-14 Added', ['w1024', 'w1440']],
	['C-14 Opening (history list, nothing ticked)', ['w1024', 'w1440']],
	['C-23 Hand over sheet', ['w1024', 'w1440']],
	// The nightly matrix's 1440 (#5595): the same diff as at 1280.
	['C-07 Auto, peak', ['w1440']],
	['C-07 Auto, late', ['w1440']],
	['C-10 Only you', ['w1440']],
	['C-12 Default: Belters, Duets, Warm-up, Last call', ['w1440']],
	['H-07 Deep-link sheet', ['w1440']],
	['G-24 Singing', ['w1440']],
	['G-24 Singing 2', ['w1440']],
	["G-24 You're up", ['w1440']],
	['G-24 End song confirm', ['w1440']],
	["G-06 Can't make tonight group", ['w1440']]
] as const)
	for (const vp of vps) PHONE_KNOWN[k]![vp] = PHONE_KNOWN[k]!.w1280;
// ENC-NGSET-003 (intended diff): Room settings is one flat page, Tonight on top, where the prototypes draw C-01's hub
// (host card, checklist, area list) and the H-03/H-04 checklist, H-09's row and H-10's sheet over it. You (G-29) has no
// Room settings row, and Discover's pin (G-05) carries the gear to it. The prototypes are pinned, so the pairs differ.
const ONE_PAGE = 'ENC-NGSET-003: Room settings is one flat page, Tonight on top; the prototype draws the old hub';
const NO_YOU_ROW = 'ENC-NGSET-003: You has no Room settings row (the gear is its door); the prototype draws it';
const PIN_GEAR = "ENC-NGSET-003: Discover's pin carries the Room settings gear; the prototype's has none";
const NO_HUB_SHEET = "ENC-NGSET-003: the old hub's take-host sheet and end-night confirm don't open over /room on load";
for (const [k, vps, why] of [
	['C-22 No host: Take host?', ['p390'], NO_HUB_SHEET],
	['C-22 Someone else is host', ['p390', 'p320'], NO_HUB_SHEET],
	['C-22 Someone else is host 2', ['p390', 'p320'], NO_HUB_SHEET],
	['S-06 With the alt action', ['p390'], NO_HUB_SHEET],
	['C-01 Party on, every check ready, no host', ['p390'], ONE_PAGE],
	['C-01 No host, 1 box problem', ['p390'], ONE_PAGE],
	["C-01 You're the host", ['p390', 'p320'], ONE_PAGE],
	['C-01 Alex is host, Skip locked (shared night)', ['p390', 'p320'], ONE_PAGE],
	['C-01 Alex locked everything', ['p390', 'p320'], ONE_PAGE],
	['C-01 Offline', ['p390'], ONE_PAGE],
	['H-04 All ready, party on', ['p390'], ONE_PAGE],
	['H-04 Song maker off (box)', ['p390'], ONE_PAGE],
	['H-04 Lock everything', ['p390', 'p320'], ONE_PAGE],
	['H-09 Confirm, 1 song waiting', ['p390', 'p320'], ONE_PAGE],
	['H-09 Confirm, 4 waiting', ['p390', 'p320'], ONE_PAGE],
	['H-09 Wide', ['p390', 'p320'], ONE_PAGE],
	['H-10 Sheet, none featured', ['p390', 'p320'], ONE_PAGE],
	['H-10 Wide', ['p390', 'p320'], ONE_PAGE],
	['G-29 default, no host, tonight only', ['p390'], NO_YOU_ROW],
	['G-29 someone-else-host (Alex, 1 locked)', ['p390'], NO_YOU_ROW],
	['G-29 late phase', ['p390'], NO_YOU_ROW],
	['G-29 packed (long names)', ['p390'], NO_YOU_ROW],
	['G-05 Last call', ['p390', 'p320'], PIN_GEAR]
] as const)
	for (const vp of vps) (PHONE_KNOWN[k] ??= {})[vp] = why;
// ENC-NGYOU-001: under 64em the You tab is the next-gen hero, Tonight's slice of the line and three doors, its Name and
// colour and Account rows Profile's (you.md §2); the prototype draws the old chip and About you. From 64em it is
// today's page. These replace the pairs' NO_YOU_ROW and G29_ROWS marks under 64em.
const NG_YOU =
	'ENC-NGYOU-001 (intended diff): the hero, Tonight and the doors under 64em; the prototype draws the chip and About you';
for (const k of [
	'G-29 default, no host, tonight only',
	'G-29 someone-else-host (Alex, 1 locked)',
	'G-29 late phase',
	'G-29 packed (long names)'
])
	for (const vp of ['p390', 'p320', 't768'] as const) (PHONE_KNOWN[k] ??= {})[vp] = NG_YOU;
// ENC-NGRM-001: the phone's Room tab is hero B (no pin or search door, Surprise me its own row) and its shelves are
// EncRail, so every pair drawn on it or over it differs from the old prototype's Discover.
const ROOM_HERO =
	'ENC-NGRM-001 (intended diff): the Room tab is hero B with its shelves on the 3.5 rail; the prototype draws the pin';
for (const k of [
	'C-25 Expired',
	'C-25 No invite',
	'G-05 Swapping a pick',
	'G-20 Everyone, Sam 3rd',
	'G-20 Mine (3 songs + failed Zombie)',
	'G-20 Packed, scrolled to 8th',
	'G-21 Menu on your first song (Move up disabled, Let others go first present)',
	'G-27 Compact Clap',
	'G-28 Who with, nothing picked',
	'H-05 Compact card',
	'H-06 Alex host, line open (only Skip locked)',
	'H-06 No host: every row editable',
	'H-07 Menu, own row, line locked',
	"H-07 Menu, someone else's row, no host",
	'S-01 Discover, browsing',
	'S-01 Wide'
])
	for (const vp of ['p390', 'p320'] as const) (PHONE_KNOWN[k] ??= {})[vp] ??= ROOM_HERO;
for (const k of ['G-28 No invites', 'G-21 Swap flow at 200 %']) (PHONE_KNOWN[k] ??= {}).p320 ??= ROOM_HERO;
// ENC-NGRM-003 (#5912): on the phone, swap mode is one slim line in the Room tab's hero. A run is listed once, so the
// reason joins any it already has.
const SWAP_LINE =
	'ENC-NGRM-003 (intended diff): swap mode is one slim line in the hero ("Pick a song for …", "Pick a ready song · spot kept") and no toast; the prototype draws the plate and the toast';
for (const k of ['G-05 Swapping a pick', 'G-21 Swap flow', 'G-25 Discover turn-swap plate'])
	for (const vp of ['p390', 'p320'] as const) {
		const marks = (PHONE_KNOWN[k] ??= {});
		marks[vp] = marks[vp] ? `${marks[vp]}; ${SWAP_LINE}` : SWAP_LINE;
	}
// ENC-NGYOU-002: the next-gen Playlists and playlist page (you.md, NG-058 to NG-060); the prototypes are pinned.
const NEW_ROW = '#6208 (intended diff): "+ New playlist ›" heads Playlists; the prototype draws it under the lists';
const NG_LIST =
	'#6208 (intended diff): the next-gen playlist page (mosaic, rows with ⋯, header ⋯); the prototype is G-13';
const NG_ALERT = '#6208 (intended diff): the delete alert says how many songs and Delete; the prototype says Delete it';
for (const [k, vps, why] of [
	['G-12 default (3 lists: Road trip 6, Shower songs 4, Maybe one day 3; data.js:30-33)', ['p390'], NEW_ROW],
	['G-12 late (late-night phase colours)', ['p390'], NEW_ROW],
	['G-13 late, packed', ['p390'], NG_LIST],
	['G-17 default', ['p390', 'p320', 'w1440'], NG_ALERT],
	// ENC-NGYOU-003: Your nights' rows are next-gen flat rows with hairlines (`.rows.flat`); the prototype's are cards.
	[
		'G-33 Default (3 nights, switch on)',
		['p390'],
		'#6225 (intended diff): flat night rows with hairlines between; the prototype draws a card per night'
	]
] as const)
	for (const vp of vps) (PHONE_KNOWN[k] ??= {})[vp] = why;
// ENC-NGBE-090 (#5936): the phone has no drawer. Cold /line is Now, and /now/deck is Now or, with your turn next, the On
// deck page; the prototype draws the drawer over Discover. A run is listed once, so the reason joins any it has.
const NO_DRAWER =
	'ENC-NGBE-090 (intended diff): the phone has no drawer, so /line and /now/deck are Now (On deck its own page); the prototype draws the drawer';
for (const k of [
	'C-24 Locked ⋯ items / Room sheet',
	'G-05 Swapping a pick',
	'G-18 Drawer open at The line',
	'G-19 Covered by the drawer',
	'G-20 Everyone, Sam 3rd',
	'G-20 Mine (3 songs + failed Zombie)',
	'G-20 Packed, scrolled to 8th',
	'G-20 Empty',
	'G-21 Menu on your first song (Move up disabled, Let others go first present)',
	'G-21 Swap flow',
	'G-23 On deck, after Priya & Mina',
	'G-23 No partner yet (open duet unclaimed)',
	'G-27 Compact Clap',
	'H-05 Compact card',
	'H-06 No host: every row editable',
	'H-06 Alex host, line open (only Skip locked)',
	"H-07 Menu, someone else's row, no host",
	'H-07 Menu, own row, line locked',
	'S-05 With the drawer open (above its top edge)'
])
	for (const vp of ['p390', 'p320'] as const) {
		const marks = (PHONE_KNOWN[k] ??= {});
		marks[vp] = marks[vp] ? `${marks[vp]}; ${NO_DRAWER}` : NO_DRAWER;
	}

/** #5852 PR 13: a part that draws differently from the prototype's wherever it shows, marked once. Each mark names
 *  the part, why, and the pairs (with their sizes) that render it where it moves the page enough to fail; a pair's
 *  own PHONE_KNOWN mark at a size comes first. A pair that renders the part and passes isn't listed. */
const PART_MARKS: { part: string; why: string; runs: [string, (keyof typeof VIEWPORTS)[]][] }[] = [
	{
		// StatusChip's plate is a little taller than the prototype's bare word, so each row holding one is too and the
		// page below it moves (each passes with the plate drawn bare). A portrait tablet (t768) has the phone shell and
		// 1024 the laptop's (00-shell), so each size here is its shell's.
		part: 'StatusChip and ErrorLine (00-shell §6)',
		why: ADMIN_STATUS,
		runs: [
			["A-06 Default (Kai's song being made)", ['p390', 't768']],
			['A-06 A song failed tonight', ['p390', 't768']],
			['A-06 Worker offline', ['p390', 't768']],
			['A-06 Model missing', ['p390', 't768']],
			['A-06 Storage low', ['p390', 't768']],
			['A-06 Plain http', ['p390', 't768']],
			['A-06 Hidden for the room', ['p390', 't768']],
			['A-06 A guest asked', ['p390', 't768']],
			// The phones where the header's plate moves the page enough to fail.
			['A-08 CPU worker, all default', ['p390', 't768']],
			['A-08 Model missing', ['p320', 'p390']],
			['A-23 Failures', ['p390', 't768', 'w1024', 'w1280']]
		]
	},
	{
		// The app opens the song card at the drawer's first snap (C-DRW-01, snaps.ts). Wide, the rail stays while you
		// sing (DL-BLD-202), as the prototype's does, so these pass there.
		part: "the drawer's song card",
		why: G27_SNAP,
		runs: [
			['G-27 Accordion closed', ['p390', 'p320', 't768']],
			// #5909 (intended diff): at finale you sing, so the phone's Now also has ENC-NGNOW-007's Report a problem
			// row (now-b-sing), which the prototype's `#now/now` doesn't draw: this run and H-05 Your own song's, both
			// failing on the snap already.
			["G-27 Singer's ripple", ['p390', 'p320', 't768']],
			['H-05 Song card, no host', ['p390', 'p320', 't768']],
			['H-05 Someone else host, Skip locked', ['p390', 'p320', 't768']],
			['H-05 Your own song (End song)', ['p390', 'p320', 't768']],
			['C-24 Locked control in place (drawer)', ['p390', 'p320', 't768']]
		]
	},
	{
		// shortcut: marked until the bar clip covers G-22. Waiting's actions are pinned above the bar too (AT-01),
		// where the prototype's sit in the page's flow.
		part: "the Now bar, with Waiting's actions pinned above it",
		why: G22_BAR,
		runs: [
			['G-22 Waiting, 3rd', ['p390', 'p320', 't768']],
			['G-22 Waiting, 2nd', ['p390', 'p320', 't768']],
			['G-22 Waiting, packed (8th, long names)', ['p390', 'p320', 't768']]
		]
	},
	{
		// #5160's prep tag, at the sizes it moves the page: Discover's shelves (and the pages and sheets over them),
		// Search's and See all's rows and crates, and the nightly matrix's 1440 (#5448). A size left out passes, or
		// keeps the pair's own mark.
		part: 'the prep tag (#5160)',
		why: PREP_CLOCK,
		runs: [
			['G-05 Default (Sam not in line)', ['p390', 'p320', 't768', 'w1024', 'w1280', 'w1440']],
			['G-05 In the line (Sam 3rd)', ['p390', 'p320', 't768', 'w1024', 'w1280', 'w1440']],
			['G-05 Host locked Skip (crates open)', ['p390', 't768', 'w1024', 'w1280', 'w1440']],
			['G-05 Packed', ['p390', 'p320', 't768', 'w1280', 'w1440']],
			['G-06 Results (library + online)', ['p390', 'p320', 't768', 'w1024', 'w1280', 'w1440']],
			['G-06 A result already in your songs', ['p390', 't768', 'w1024', 'w1280', 'w1440']],
			['G-07 The room loves', ['p390', 't768', 'w1024', 'w1280', 'w1440']],
			['G-07 A song in your songs', ['p390', 't768', 'w1024', 'w1280', 'w1440']],
			["G-08 Belters (peak's crate)", ['p390', 't768', 'w1024', 'w1280', 'w1440']],
			['G-08 Duets', ['p390', 't768', 'w1024', 'w1280', 'w1440']],
			['G-18 In line, 2nd', ['p390', 'p320', 't768', 'w1024', 'w1280', 'w1440']],
			['C-25 Expired', ['w1024', 'w1280', 'w1440']],
			['C-25 No invite', ['w1024', 'w1280', 'w1440']],
			['H-08 Prompt: peak → late', ['w1024', 'w1280', 'w1440']],
			['G-27 Pill Clap', ['w1024', 'w1280', 'w1440']],
			['G-28 No invites', ['w1024', 'w1280', 'w1440']],
			['G-28 Who with, nothing picked', ['w1024', 'w1280', 'w1440']],
			['G-28 Invite to answer', ['w1280', 'w1440']]
		]
	},
	{
		// #5899's two-line mini-player, at the phone sizes where its height moves the page or its words differ
		// (#6091 CI). Its other runs pass.
		part: 'the mini-player (NG-037)',
		why: MINI_037,
		runs: [
			['C-02 Default (Anyone, 3, 5 min)', ['p320']],
			['C-02 Split', ['p320']],
			['C-04 Default', ['p320']],
			['C-04 Late phase', ['p320']],
			['C-07 Auto, peak', ['p320']],
			['C-10 Default (7 here incl. you, Ruth away 12 min)', ['p320']],
			['C-11 Away person', ['p390']],
			['C-11 Someone else, no host', ['p390']],
			['C-12 Default: Belters, Duets, Warm-up, Last call', ['p320']],
			['G-06 Before typing', ['p320']],
			['G-06 No match', ['p320']],
			['G-06 Online loading ("Looking…")', ['p320']],
			['G-12 default (3 lists: Road trip 6, Shower songs 4, Maybe one day 3; data.js:30-33)', ['p320']],
			['G-12 packed', ['p390', 'p320']],
			['G-13 an "In your songs" row', ['p320']],
			['G-13 default', ['p320']],
			['G-13 gone', ['p320']],
			['G-13 late, packed 2', ['p390', 'p320']],
			['G-18 Browsing, a song plays', ['p390', 'p320']],
			['G-18 In line, 3rd', ['p390', 'p320']],
			['G-18 Nobody singing, in line', ['p390', 'p320']],
			['G-18 Packed (long names, budget) 2', ['p320']],
			["G-18 You're next (pink, Get ready)", ['p390', 'p320']],
			['G-19 Discover current', ['p390', 'p320']],
			['G-19 Playlists current', ['p390', 'p320']],
			['G-19 Playlists current 2', ['p390', 'p320']],
			['G-19 You current (also Room settings pages)', ['p390', 'p320']],
			['G-19 You current (also Room settings pages) 2', ['p390', 'p320']],
			['G-19 You current (also Room settings pages) 3', ['p390', 'p320']],
			['G-27 Pill Clap', ['p320']],
			['G-28 No invites', ['p390']],
			['G-31 has login', ['p320']],
			['G-31 kept', ['p320']],
			['G-33 Default (3 nights, switch on)', ['p320']],
			['G-33 No nights (deleted)', ['p320']],
			['G-37 After log out / delete', ['p390']],
			['H-06 From Host controls', ['p320']]
		]
	},
	{
		// #5898's tab bar, at the phone sizes where its labels fail the tabs region or the page (#6165 CI). Its other
		// runs pass.
		part: 'the tab bar (ENC-NGSH-001)',
		why: TABS_NGSH,
		runs: [
			['C-04 Default', ['p390']],
			['C-05 Default (Song colours)', ['p390']],
			['C-05 Late phase (no beat pulse)', ['p390']],
			['C-10 Default (7 here incl. you, Ruth away 12 min)', ['p390']],
			['C-11 You', ['p320']],
			['C-23 Hand-over pending', ['p390', 'p320']],
			['C-23 Host, nothing locked', ['p390', 'p320']],
			['C-23 Host, nothing locked 2', ['p390', 'p320']],
			['C-23 Laptop split view', ['p390', 'p320']],
			['C-23 Someone else is host', ['p390', 'p320']],
			['G-06 Before typing', ['p390']],
			['G-06 No match', ['p390']],
			['G-06 Online loading ("Looking…")', ['p390']],
			['G-07 Sung tonight', ['p390', 'p320']],
			['G-07 You sang last time', ['p390', 'p320']],
			['G-08 Last call (late)', ['p390', 'p320']],
			['G-09 Default (peak: Belters first)', ['p390', 'p320']],
			['G-09 Late (Last call first)', ['p390', 'p320']],
			['G-12 late (late-night phase colours)', ['p320']],
			['G-13 an "In your songs" row', ['p390']],
			['G-13 default', ['p390']],
			['G-13 empty (new list)', ['p390']],
			['G-13 gone', ['p390']],
			['G-13 late, packed', ['p320']],
			['G-31 has login', ['p390']],
			['G-33 No nights (deleted)', ['p390']],
			['G-36 Default (all closed)', ['p390', 'p320']],
			['H-05 Who can skip: Only the singer', ['p320']],
			['H-06 From Host controls', ['p390']],
			['S-04 Playlist rows (3)', ['p390', 'p320']],
			['S-04 Tiles grid (crates)', ['p390', 'p320']],
			['S-04 Shelves of tiles (Discover)', ['p390', 'p320']]
		]
	},
	{
		// #6226's flat C-11, at the phone sizes where it fails the page (#6226 CI). Its other runs pass; You @p320
		// keeps its own mark above.
		part: 'the flat person page (ENC-NGSET-007)',
		why: FLAT_NGSET_007,
		runs: [
			['C-11 You', ['p390']],
			['C-11 Confirm', ['p390', 'p320', 'w1440']]
		]
	},
	{
		// #6123's Who can do what, Make host and locked toast, at the phone sizes where they fail the page. The wide
		// runs open the panel and pass.
		part: 'Who can do what and the locked toast (ENC-NGSET-008)',
		why: WHO_NGSET_008,
		runs: [
			['C-23 Hand over sheet', ['p390', 'p320']],
			['C-23 Stop being host', ['p390', 'p320']],
			['C-24 Locked control → sheet', ['p390', 'p320']],
			['C-24 Host away (quiet)', ['p390', 'p320']],
			['H-05 C-24 sheet', ['p390', 'p320']],
			['H-05 C-24 sheet 2', ['p390', 'p320']]
		]
	}
];
/** Each part-marked run (`${pair} @${vp}`) and its part's reason. */
const PART_MARKED = new Map(
	PART_MARKS.flatMap(({ why, runs }) => runs.flatMap(([k, vps]) => vps.map((vp) => [`${k} @${vp}`, why] as const)))
);
const partMarked = (key: string) => PART_MARKS.some(({ runs }) => runs.some(([k]) => k === key));

/** Pairs that differ today, each with the issue that owns the fix: expected to fail (`test.fail`), so a fix that
 *  makes one pass fails the run until its line goes. */
const TV_KNOWN: Record<string, string> = {
	// T-01 is the room before its first song (§1, #2959); the prototype's live line names a song playing at theo and
	// crowd3, which §2 and §3 draw against §1.
	'T-01 Scan to sing 2': 'EncoreUI-Assets#18 "Theo is singing" over T-01',
	'T-01 Crowd': 'EncoreUI-Assets#18 "Anne-Marie is singing" over T-01',
	'T-01 Someone joins': 'EncoreUI-Assets#18 "Theo is singing" over T-01',
	// #4218's ruling: a line row's song that would show under 3 em leaves the row. The duet row "Alex & Anne-Marie"
	// leaves Islands in the Stream that little room, so the app drops it; the prototype wraps it under the chip. (T-02's
	// rows are names only, DL-BLD-175, so its Crowd pair reads the prototype's rows to their names.)
	'T-13 Crowd': "#4218: a line row's song under 3 em leaves the row; the prototype wraps it under the duet chip",
	// The two-line duet sign leaves no room for the Then row at 1.0 by the spec's own sizes, so it folds (fitCol).
	'T-03 Duet 2': "EncoreUI-Assets#15 the long-name duet's height check",
	// #4458's ruling: a room notice that repeats the host chip (host, a lock it lists) leaves Who's here; the
	// prototype's #T-02/notice still draws them. t02-lobby.spec.ts pins the app's side.
	'T-02 Room notices': "#4458: a notice the host chip already says leaves Who's here; the prototype draws it",
	// At theo the people carry C-10's join times (Ruth 20:58), which the TV prototype's Who's here order disagrees with.
	'T-02 Up for grabs (empty)': "EncoreUI-Assets#10 theo's join times",
	'T-02 Open duet': 'EncoreUI-Assets#10',
	'T-02 Someone joins': 'EncoreUI-Assets#10',
	'T-02 Songs on hold': 'EncoreUI-Assets#10',
	'T-02 Box nearly full': 'EncoreUI-Assets#10',
	'T-02 Warm-up': 'EncoreUI-Assets#10',
	'T-02 After a skip': 'EncoreUI-Assets#10',
	'T-02 Picking another song': 'EncoreUI-Assets#10',
	"T-03 Everyone's up": 'EncoreUI-Assets#10',
	'T-05 Crowd': 'EncoreUI-Assets#20 the prototype\'s "Priya & Mina sings first"',
	'T-05 It failed': 'EncoreUI-Assets#22 a failed making reads "can\'t be made" (D-11, #3001)',
	'T-12 Highlight reel': "EncoreUI-Assets#12 the reel's count before Valerie",
	// #4830, "say each thing once" over the prototype: the hero alone says full; the chip names T-05's singer; the
	// private line shows only on a night with a private guest.
	'T-01 Room full': '#4830: no FULL sign and no "Full" on the plate; the hero says it',
	'T-05 Getting ready': '#4830: "Getting the song ready", the chip above naming who',
	'T-12 Thanks for singing': '#4830: "Private guests aren\'t named." only on a night that had one'
};

/** H-07's inline menu, from the ⋯ both sides label "More for <title>, <names>" (LineRow, app.js `rmore`). */
async function openRowMenu(page: Page, names: string): Promise<void> {
	await page.locator(`button[aria-label^="More for "][aria-label$=", ${names}"]`).first().click();
	await page.getByRole('menu').first().waitFor();
}

/** G-21's menu on Mine's first song: its ⋯, labelled "More for Valerie" on both sides. */
async function openFirstMineMenu(page: Page): Promise<void> {
	await page.locator('button[aria-label^="More for Valerie"]').first().click();
	await page.getByRole('menu').first().waitFor();
}

/** G-21's Swap flow: Mine's first song (Valerie), ⋯ › Swap song (the prototype's Swap for another song, #4656),
 *  then Discover with its swap plate (the phone app's slim line, ENC-NGRM-003). */
async function startSwap(page: Page): Promise<void> {
	await openFirstMineMenu(page);
	await page.getByRole('menuitem', { name: /^Swap (song|for another song)$/ }).click();
	await page
		.getByText(/^(Swapping\b|Pick a song for )/)
		.filter({ visible: true })
		.first()
		.waitFor();
}

/** S-05: a fixture room is a published snapshot, not the hub's line, so core refuses its ops ("unknown entry"). The
 *  app's socket answers its own `line.remove` with the ack core would send, Undo token and all. */
function ackLineRemoves(): void {
	const send = WebSocket.prototype.send;
	WebSocket.prototype.send = function (this: WebSocket, data: string | ArrayBufferLike | Blob | ArrayBufferView) {
		if (typeof data !== 'string' || !data.includes('"op":"line.remove"')) return send.call(this, data);
		const f = JSON.parse(data) as { opId: string; op: { turnId: string } };
		const undo = {
			id: 'parity',
			kind: 'remove',
			turnId: f.op.turnId,
			before: { prevId: null, nextId: null },
			epochNowTurnId: null,
			expiresAt: '2100-01-01T00:00:00.000Z'
		};
		// A microtask, not a timer: the page's clock is held at the moment's.
		queueMicrotask(() =>
			this.dispatchEvent(
				new MessageEvent('message', { data: JSON.stringify({ t: 'ack', opId: f.opId, rev: 0, undo }) })
			)
		);
	};
}

/** S-05 (#4466): your Valerie out of the line from its ⋯, a one-line toast with no TV line, as the gap above the open
 *  drawer holds (a taller one is #4480's). The pointer then rests on the toast's message so neither side's 5 s timer
 *  takes it (sonner and app.js `toast` pause on hover). */
async function removeYours(page: Page, message: string): Promise<void> {
	await openFirstMineMenu(page);
	await page.getByRole('menuitem', { name: 'Remove from the line' }).click();
	await page.locator(message).first().hover();
	await still(page);
}

/** G-25: the failed turn's Pick another song, so Discover is in turn-swap mode under its plate (the phone app's slim
 *  line, ENC-NGRM-003). */
async function pickAnother(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Pick another song' }).click();
	await page
		.getByText('Pick a ready song instead')
		.or(page.getByText('Pick a ready song · spot kept'))
		.first()
		.waitFor();
}

/** The app's TV draws as its socket's snapshot lands and its fit settles: read until it has drawn its hero and the
 *  reads hold for 1.2 s. The prototype draws its moment at once and its own clock then moves the night on, so it
 *  is read straight away. */
async function settled(page: Page, sel: TvSelectors) {
	let last = await readTv(page, sel);
	let same = 0;
	for (let i = 0; i < 30; i++) {
		await page.waitForTimeout(300);
		const now = await readTv(page, sel);
		// Steady across 1.2 s: T-04's band writes Get ready on its 1 fps tick, so two reads 300 ms apart can both
		// land before it.
		same = now.hero && JSON.stringify(now) === JSON.stringify(last) ? same + 1 : 0;
		if (same === 4) return now;
		last = now;
	}
	return last;
}

/** T-16 is the TV's own lost connection, not a room state (#2914): its page goes offline as in a real outage, and
 *  T-16 draws once the socket has been down past its 3 s. */
async function cutConnection(page: Page): Promise<void> {
	await page.context().setOffline(true);
	await page.locator('[data-offline]').waitFor({ timeout: 10_000 });
}

/** S-01's "+ Phone is offline": the prototype's Dev switch (app.js `DEV.off`), and the app's page offline as in a real
 *  outage, its banner up once the socket has been down past its 3 s (AR-25). */
async function goOffline(page: Page, proto: Page): Promise<void> {
	await proto.evaluate(() => {
		const w = window as unknown as { encore: { dev: { off: (a: null, el: { checked: boolean }) => void } } };
		w.encore.dev.off(null, { checked: true });
	});
	await page.context().setOffline(true);
	await page.locator('[data-region="conn-banner"][data-connection]').waitFor({ timeout: 10_000 });
}

/** S-10-AT-04's Dev › Song maker is off on the prototype (app.js `DEV.makeoff`); the app's URL has `maker=off`. */
async function makerOff(proto: Page): Promise<void> {
	await proto.evaluate(() => {
		const w = window as unknown as { encore: { dev: { makeoff: (a: null, el: { checked: boolean }) => void } } };
		w.encore.dev.makeoff(null, { checked: true });
	});
}

/** G-28's No invites, "`#invite` after answering": a cold `#invite` seeds Priya's invite (app.js `makeInvite`), so
 *  answer it (Not this time), then open the sheet again in-app, which seeds nothing: "No invites right now". */
async function protoAnswered(proto: Page): Promise<void> {
	await proto.getByRole('button', { name: 'Not this time' }).click();
	await expect(proto.locator('.sheet')).toHaveCount(0);
	await proto.evaluate(() => (window as unknown as { encore: { go: (r: string) => void } }).encore.go('invite'));
	await expect(proto.getByText('No invites right now')).toBeVisible();
}

/** C-01's Dev › I'm the host on the prototype (app.js `DEV.role('me')`), as the app's `host=me`; its toast saying so
 *  is the switch's, not the page's, so it goes. */
async function hostMe(proto: Page): Promise<void> {
	await proto.evaluate(() => {
		const w = window as unknown as { encore: { dev: { role: (a: string) => void } } };
		w.encore.dev.role('me');
		document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
	});
}

/** S-07 "Already kept": the generated pair opens the prototype's `#ended` with no way to say you kept your account,
 *  so it would draw Keep my songs. Set it as app.js `keepSongs` does, at the app side's `finale` moment. */
const S07_KEPT = 'Already kept (See your night is the button)';
async function protoKept(proto: Page): Promise<void> {
	await proto.evaluate(() => {
		const w = window as unknown as {
			encore: { state: () => { set: { keep: boolean } }; moment: (id: string) => void };
		};
		w.encore.state().set.keep = true;
		w.encore.moment('finale');
	});
}

/** T-16's "Trying now" frame: the retry line while an attempt is in flight (tv.js `retry`, offline.ts `retryLine`). */
const T16_NOW = 'Trying again now...';

/** T-16's retry line follows PartyClient's own backoff: a count down to the next attempt, or "now" for the moment one
 *  is in flight. So it is read the instant it says what the prototype's frame says, on the line's own change. */
async function retryLineAt(page: Page, sel: string, want: string): Promise<string> {
	return page.evaluate(
		([q, w]) =>
			new Promise<string>((done, fail) => {
				const el = document.querySelector<HTMLElement>(q);
				if (!el) return fail(new Error(`retry line not found: ${q}`));
				const read = () => el.innerText.replace(/\s+/g, ' ').trim();
				if (read() === w) return done(w);
				const seen: string[] = [];
				const watch = new MutationObserver(() => {
					const t = read();
					if (seen.at(-1) !== t) seen.push(t);
					if (t !== w) return;
					watch.disconnect();
					done(t);
				});
				watch.observe(el, { childList: true, characterData: true, subtree: true });
				setTimeout(() => (watch.disconnect(), fail(new Error(`retry line never said "${w}": ${seen}`))), 30_000);
			}),
		[sel, want] as const
	);
}

/** TV states that are a change while the screen is up, never a cold load's first paint (#2969): T-01's Someone joins
 *  (`here.newest` changes) and Code expired (`room.code` changes). The pair loads the room the moment before (theo
 *  without Sam, its newest, for the join), then the state through the fixture door, as T-01.spec does. */
const TV_CHANGES: Record<string, string> = {
	'T-01/joined': 'state=T-01&people=7',
	'T-01/expired': 'state=T-01'
};

/** `app` with its `state` (and overrides) swapped for `before`'s. */
function beforeChange(app: string, before: string): string {
	const url = new URL(app, 'http://x');
	const at = url.searchParams.get('at');
	return `${url.pathname}?${before}${at ? `&at=${at}` : ''}`;
}

/** Sends the pair's own state through the fixture door once the page's socket has its first snapshot, and waits
 *  until the page has it. */
async function changeOnTv(page: Page, baseURL: string, route: string, heard: string[]): Promise<void> {
	const q = new URL(route, baseURL).searchParams;
	await expect.poll(() => heard.length, { message: 'the TV socket got its first snapshot' }).toBeGreaterThan(0);
	const res = await fetch(`${baseURL}/api/dev/fixture`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: baseURL },
		body: JSON.stringify({ at: q.get('at'), state: q.get('state') })
	});
	expect(res.status, `POST /api/dev/fixture ${route}`).toBe(200);
	const { rev, data } = (await res.json()) as { rev: number; data: { epoch: string } };
	await expect.poll(() => heard.includes(`${data.epoch}:${rev}`), { message: `the TV got ${route}` }).toBe(true);
}

/** Pairs a screen's spec gates by its own AT: their tests carry the ID. `sizes` replaces the surface's viewports when
 *  the AT names more of them. */
type Vp = keyof typeof VIEWPORTS;
const AT_PAIRS: Record<string, { at: string; sizes?: Vp[] }> = {
	// The admin shell's 7 sizes (00-shell §2.2): both phones and three laptops.
	// shortcut: A-08, A-11 and A-12 only; every admin screen's parity AT names the 7 sizes, so widen `admin` in
	// generate-pairs.ts once the others pass at them.
	...Object.fromEntries(
		[
			['A-11 Songs', 'A-11-AT-10'],
			['A-11 Reports', 'A-11-AT-10'],
			['A-12 With 1 report', 'A-12-AT-10'],
			['A-12 No report', 'A-12-AT-10']
		].map(([key, at]) => [key, { at, sizes: ['p320', 'p390', 'w1024', 'w1280', 'w1440'] as Vp[] }])
	),
	...Object.fromEntries(
		['GPU worker with 2 overrides', 'Offline worker', 'Model missing'].map((name) => [
			`A-08 ${name}`,
			{ at: 'A-08-AT-11', sizes: ['p320', 'p390', 'w1024', 'w1280', 'w1440'] as Vp[] }
		])
	),
	'S-04 Shelves of tiles (Discover)': { at: 'S-04-AT-04' },
	'S-08 Removed by Alex': { at: 'S-08-AT-05' },
	'S-09 Default': { at: 'S-09-AT-04' },
	'S-10 base route': { at: 'S-10-AT-04' },
	'S-11 Default': { at: 'S-11-AT-04' }
};

// The idle now card's Play (#2980), in the open panel.
const IDLE_PANEL = { why: IDLE_PLAY, app: '[data-now-card="nothing"] .sub + .start' };
// The nightly matrix's panel runs these pages' 100 % marks don't reach (#5448, #5595): the pair, the viewports of its
// panel run, and the reason (#5160's prep tag unless named; else the pair's 100 % mark).
const PANELS = ['w1024', 'w1280', 'w1440'] as const;
const MATRIX_AXES: [string, readonly Vp[], string?][] = [
	['G-06 Results (library + online)', PANELS],
	['G-06 A result already in your songs', PANELS],
	['G-07 The room loves', PANELS],
	['G-07 A song in your songs', PANELS],
	["G-08 Belters (peak's crate)", PANELS],
	['G-08 Duets', PANELS],
	['G-10 In the line, another song ("Goes in your songs, a later round")', ['w1024'], G10_ASK],
	["G-06 Can't make tonight group", PANELS, G06_MAKING],
	// #5670's On deck subpage at the sizes its 100 % marks don't reach (#5753); nobody singing's panel is marked whole.
	['G-23 On deck, after Priya & Mina', PANELS, G23_SUBPAGE],
	['G-23 No partner yet (open duet unclaimed)', PANELS, G23_SUBPAGE]
];
/** A pair's known difference on an axis run (`PAIR_AXES`), at every viewport the axis runs: `<screen> <name> <axis>`.
 *  When it is one element, the run drops it on both sides and compares the rest of the screen, where other drift fails;
 *  with no element named, the whole run is known (`test.fail`). */
const AXIS_KNOWN: Record<string, { why: string; proto?: string; app?: string }> = {
	'C-24 Locked ⋯ items / Room sheet panel': { why: ALL_ROUNDS },
	...Object.fromEntries(
		MATRIX_AXES.flatMap(([k, panel, why = PREP_CLOCK]) => panel.map((vp) => [`${k} panel @${vp}`, { why }]))
	),
	'G-29 late phase panel': IDLE_PANEL,
	'G-30 packed (long names) panel': { why: G30_FIRST },
	'G-34 Tonight, last call panel': IDLE_PANEL,
	// 1024's panel passes since the rail stays while you sing (DL-BLD-202), as at 100 %.
	'G-34 Tonight, Sam sang (finale) panel @w1280': { why: G34_SING },
	'G-34 Tonight, Sam sang (finale) panel @w1440': { why: G34_SING },
	// The open panel is On deck itself (DL-BLD-205), where the prototype's panel beside `#next` is its nothing-on card.
	'G-23 On deck, nobody singing ("As soon as the TV is ready") panel': { why: G23_SUBPAGE },
	'G-20 Empty panel': { why: IDLE_ALL_ROUNDS },
	// G-28's sheets over the open panel, as with it closed.
	...Object.fromEntries(
		['w1024', 'w1280', 'w1440'].flatMap((vp) => [
			[
				`G-28 Invite to answer panel @${vp}`,
				{ why: `${G28_WAIT}; the panel's line names the invite's row Priya alone, the prototype's Priya + You` }
			]
		])
	),
	// The nightly matrix (#2141). G-05's error line has no lead crate above it with the panel open too.
	'G-05 Error panel': { why: ERROR_LEAD },
	// Late, nothing on and you're next: the panel's now card has #2980's Play, on every page beside it.
	'G-05 Last call panel': { why: IDLE_PLAY },
	'G-08 Last call (late) panel': { why: IDLE_PLAY },
	'G-12 late (late-night phase colours) panel': { why: IDLE_PLAY },
	'G-13 late, packed panel': { why: IDLE_PLAY },
	// #2141's matrix: the reasons the same pairs carry at their own sizes (PHONE_KNOWN), with the panel open.
	...Object.fromEntries(
		["G-27 Singer's ripple 2", 'H-05 Your own song (End song) 2'].map((k) => [`${k} panel`, { why: SING_NO_BAR }])
	),
	// The strip beside the open panel is the pill's line 1 (PHONE_KNOWN's mark at 1280 too).
	'G-18 Packed (long names, budget) panel': { why: PILL_FIRST_NAME },
	'G-18 Packed (long names, budget) 2 panel': { why: PILL_FIRST_NAME },
	// The open panel's nothing-on card, where you're up next with a ready song. At 1440 the sheet's pairs stay in bound.
	'G-09 Late (Last call first) panel': { why: IDLE_PLAY },
	'G-10 Last call, might not make it panel @w1024': { why: IDLE_PLAY },
	'G-10 Last call, might not make it panel @w1280': { why: IDLE_PLAY },
	'G-15 last call panel @w1024': { why: IDLE_PLAY },
	'G-15 last call panel @w1280': { why: IDLE_PLAY },
	// #6208: the delete alert's words, as at 390 and 320 (PHONE_KNOWN), with the panel open.
	'G-17 default panel @w1024': { why: NG_ALERT },
	'G-17 default panel @w1280': { why: NG_ALERT },
	'G-17 default panel @w1440': { why: NG_ALERT },
	...Object.fromEntries(
		(['w1024', 'w1280', 'w1440'] as const).map((vp) => [`G-10 Can't make tonight panel @${vp}`, { why: G10_ALT_ROW }])
	),
	'H-07 Deep-link sheet panel': { why: H07_DIALOG },
	// G-25's plate with the panel open differs as it does closed (PHONE_KNOWN).
	'G-25 Discover turn-swap plate panel': { why: G25_WIDE },
	// #5570: wide, beside the open panel, the shelves load as they do closed (PHONE_KNOWN). At 1024 the open panel
	// leaves the shelves 3 tiles, as the prototype's, and it passes.
	'S-04 Shelves of tiles (Discover) panel @w1280': { why: S04_WIDE_SKELETON },
	'S-04 Shelves of tiles (Discover) panel @w1440': { why: S04_WIDE_SKELETON }
};

/** WIDE.md decision 4: the side panel opened as a guest opens it, with the strip's Line and controls (the prototype's
 *  `.nbside`), unless a deep link already has it open; then held until its slide in has finished on both sides. The
 *  open panel is the prototype's `#panel` and the app's sided dock; the strip drops the button once it is open.
 *  G-10-AT-14 and H-05-AT-13: a sheet opens over the open panel. Where the arrival's sheet is already up, the
 *  prototype's strip is inert under its layer, so the panel opens in its state and the same route draws again, the
 *  sheet over the panel; the sheet itself must not change. */
/** G-19: while you sing the rail and the controls are hidden, so these have no panel by design. */
const SINGING = new Set(['G-18 Singing (pill only)', 'G-19 Hidden while singing']);

async function openPanel(page: Page, proto: Page): Promise<void> {
	const [protoPanel, appPanel] = [
		proto.locator('#panel:not([hidden])'),
		page.locator('[data-region="nowbar"][data-sided]')
	];
	const side = proto.locator('.nbside');
	// A moment of the screen's with no strip in the prototype (G-25's failed song, S-01's join offline) has no panel.
	test.skip(!(await protoPanel.count()) && !(await side.count()), "the prototype's moment has no Now bar strip");
	if (await protoPanel.count()) {
		// a deep link opened it
	} else if (await proto.locator('#layer:not([hidden])').count()) {
		const arg = await side.getAttribute('data-arg', { timeout: SETTLE_MS });
		const kept = await proto.evaluate((arg) => {
			const { encore } = window as unknown as {
				encore: { state: () => { side: string | null; overlay: unknown }; go: (r: string) => void };
			};
			const st = encore.state();
			const sheet = JSON.stringify(st.overlay);
			st.side = arg;
			encore.go(location.hash.slice(1));
			return JSON.stringify(st.overlay) === sheet;
		}, arg);
		expect(kept, "the prototype's sheet stays as it arrived").toBe(true);
	} else await side.click({ timeout: SETTLE_MS });
	// The app's sheet is modal too, and a cold one lives in its entry's state: it closes, the panel opens, and the
	// sheet's entry comes back as a new one that Back steps into, a shallow navigation, so the panel stays open.
	const modal = page.getByRole('dialog').or(page.getByRole('alertdialog')).first();
	const sheeted = (await proto.locator('.sheet[role="dialog"]').count()) > 0;
	if (sheeted) await modal.waitFor({ timeout: SETTLE_MS });
	// A fixture's own sheet (C-24's `state=locked-skip`, `host-quiet`) is no entry's: closed, it would not come back. It
	// stays, and the strip's button under it takes the press.
	const fixture = sheeted && SHEET_STATES.test(page.url());
	const at =
		sheeted && !fixture && !(await appPanel.count()) ? await page.evaluate(() => [location.href, history.state]) : null;
	if (at) {
		await page.keyboard.press('Escape');
		await modal.waitFor({ state: 'detached', timeout: SETTLE_MS });
		// The sheet leaves before its close has navigated. A cold one's close is a `goto` home (closeOverlay), and its route
		// resolution and load take as long as the server does (#6202: 347 ms in a nightly); the re-entry below, racing it,
		// lands on Discover with no sheet. The router rewrites the entry when that navigation commits, and a warm close's
		// Back leaves it: wait until the sheet's entry is no longer the current one, then until the address holds still.
		await page.waitForFunction((was) => JSON.stringify(history.state) !== was, JSON.stringify(at[1]), {
			timeout: SETTLE_MS
		});
		let href = '';
		await expect.poll(async () => href === (href = page.url()), { intervals: [250], timeout: SETTLE_MS }).toBe(true);
	}
	const button = page.locator('[data-region="nowbar"]').getByRole('button', { name: 'Line and controls' });
	if (!(await appPanel.count()))
		await (fixture
			? button.dispatchEvent('click', undefined, { timeout: SETTLE_MS })
			: button.click({ timeout: SETTLE_MS }));
	if (at)
		await page.evaluate(([href, state]) => {
			// Its own navigation index, so the router loads the page under the sheet (Help, after G-36's close went
			// home) rather than only swapping the state.
			// shortcut: relies on SvelteKit's private history.state keys `sveltekit:history` and `sveltekit:navigation`
			// (and `sveltekit:states` in the captured entry); if a Kit upgrade renames them this throws, and the step
			// wants the app's own reopen instead.
			const [key, nav] = ['sveltekit:history', 'sveltekit:navigation'];
			const { [key]: i, [nav]: n } = (history.state ?? {}) as Record<string, unknown>;
			if (typeof i !== 'number' || typeof n !== 'number')
				throw new Error(`SvelteKit's history state changed: ${JSON.stringify(history.state)}`);
			history.pushState({ ...(state as object), [key]: i + 1, [nav]: n + 1 }, '', href as string);
			history.pushState({ ...history.state, [key]: i + 2 }, '', location.href);
			history.back();
		}, at);
	await Promise.all([protoPanel.waitFor(), appPanel.waitFor()]);
	await Promise.all([still(proto), still(page)]);
}

/** Every finite animation has finished; the sign's hum runs for ever. */
const stillNow = () =>
	document
		.getAnimations()
		.every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity);
/** A panel or sheet that never opens, or never stops moving, fails in 10 s, not at the test's 2 minutes. */
const SETTLE_MS = 10_000;
const still = (p: Page) => p.waitForFunction(stillNow, undefined, { timeout: SETTLE_MS });

/** A deep link that opens a sheet (H-05's `room=1`, G-32's password) mounts it after the moment lands, some lazily,
 *  then slides it in: when the prototype draws one, the app's is waited for and held until it has finished. A confirm
 *  (G-24's End song, Confirm.svelte) is an alertdialog. */
async function sheetIn(page: Page, proto: Page): Promise<void> {
	if (!(await proto.locator('.sheet[role="dialog"]').count())) return;
	await page.getByRole('dialog').or(page.getByRole('alertdialog')).first().waitFor({ timeout: SETTLE_MS });
	await still(page);
}

/** Confirms the app asks in their row (ENC-NGSET-007, -008), where the prototype opens a sheet: the open row is waited
 *  for, not a dialog. */
const IN_ROW_CONFIRM = new Set(['C-11 Confirm', 'C-23 Stop being host']);
async function rowAsks(page: Page): Promise<void> {
	await page.locator('[data-confirm-row="open"]').first().waitFor({ timeout: SETTLE_MS });
	await still(page);
}
/** Sheets the prototype opens that the app no longer has (ENC-NGSET-008): Hand over host is the person page's Make
 *  host, and a locked control toasts. The page under them is compared, still, with no sheet waited for. */
const NO_APP_SHEET = new Set([
	'C-23 Hand over sheet',
	'C-24 Locked control → sheet',
	'C-24 Host away (quiet)',
	'H-05 C-24 sheet',
	'H-05 C-24 sheet 2'
]);

/** `page`'s fonts, settled at the front with a bound, for a held load: its document never finishes loading (S-04-AT-04
 *  @p320 hung main's CI, #5838). This page is behind the prototype's, so it may draw no frame to settle `fonts.ready`
 *  (#5555's S-04 timeouts, #5570): it comes to the front while its fonts settle, and `back` (the prototype's) returns
 *  after. */
async function fontsIn(page: Page, back?: Page, held = false): Promise<void> {
	await page.bringToFront();
	// Bounded: in the Dec 15 nightly it hung at the front too (S-04 @p320, #5753), with every face the page uses
	// already loaded, so after SETTLE_MS the shot goes ahead and a font really missing shows as a diff, not a timeout.
	// Timed here, not in the page, whose timers a pair's fake clock may hold. A held load (`heldLoad`) waits on its faces
	// instead: its document never finishes loading, and that is what left `fonts.ready` unsettled in those hangs (#5787).
	const ready = held
		? page.waitForFunction(() => [...document.fonts].every((f) => f.status !== 'loading'), null, { polling: 100 })
		: page.evaluate(() => document.fonts.ready);
	await Promise.race([ready.catch(() => undefined), new Promise((done) => setTimeout(done, SETTLE_MS))]);
	await back?.bringToFront();
}

/** S-04's `state=loading`: a load that never settles (`appSkipReason`). */
const heldLoad = (app: string | null | undefined) => /[?&]state=([^&]*,)?loading\b/.test(app ?? '');

/** A shot of `page`. Playwright's screenshot waits on `fonts.ready` with no bound, which a held load may never settle
 *  (S-04 hung a different size each nightly, #5787), so its shots skip that wait: `fontsIn` waited on the faces.
 *  Playwright reads its switch per shot, and a worker runs one test at a time. */
async function shotOf<T>(held: boolean, shoot: () => Promise<T>): Promise<T> {
	if (!held) return shoot();
	process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = '1';
	try {
		return await shoot();
	} finally {
		delete process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY;
	}
}

// Retired with ENC-WIDE-001's rail, docked strip and side panel column (ENC-NGW-001, AT-W-32): the C1 shell regions
// and C1b panel tests at 768 and up. The canvas's drift test is flow/wide-canvas.spec.ts's baselines instead.

/** The OS's largest text (a 32 px root, twice the default) on the smallest phone: the screens whose wraps #5289 and
 *  its follow-up fixed, held there. None scrolls the page sideways or puts a control past the edge, and the words
 *  named stay whole: a label wraps between its words, never inside one (#5219-#5223). */
const TEXT_200: { screen: string; name: string; whole?: string; step?: (page: Page) => Promise<void> }[] = [
	{ screen: 'G-21', name: 'Swap flow', whole: '[data-region="swap-plate"]', step: startSwap },
	{ screen: 'G-13', name: 'empty (new list)', whole: '[data-region="songs"]' },
	{ screen: 'G-13', name: 'gone', whole: 'h1' },
	// G-23's On deck is retired here (#5936): Encore has one text size (#5848), and On deck's own page (ENC-NGBE-090)
	// fits 320 px at it (p15-phone-reflow's On deck); only a 32 px root pushes it past the edge.
	{
		screen: 'S-01',
		name: "You're up (count holds, R4C-05)",
		whole: '[data-slot="button"], [data-region="conn-banner"]',
		step: async (page) => {
			await page.context().setOffline(true);
			await page.locator('[data-region="conn-banner"][data-connection]').waitFor({ timeout: 10_000 });
		}
	},
	{ screen: 'C-11', name: 'You', whole: '.setr' },
	{ screen: 'C-04', name: 'Default', whole: '[data-slot="toggle-group-item"]' }
];
for (const c of TEXT_200)
	test(`app ${c.screen} ${c.name} at 200 % @p320`, async ({ page, core, phone }) => {
		const pair = PAIRS.find((p) => p.screen === c.screen && p.name === c.name)!;
		await page.setViewportSize(VIEWPORTS.p320);
		await asPhone(page, core.baseURL, phone);
		const clock = momentClock(new URL(pair.app!, core.baseURL).searchParams.get('at')!);
		if (clock !== null) await holdClock(page, clock);
		const app = clock === null ? pair.app! : `${pair.app!}&clock=${clock}`;
		const heard = snapshotsOf(page);
		expect(await appSkipReason(page, core.baseURL + app, c.screen)).toBeNull();
		await holdMoment(page, core.baseURL, app, heard, true);
		await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px'));
		await page.evaluate(() => document.fonts.ready);
		await c.step?.(page);
		await still(page);
		const found = await page.evaluate((whole) => {
			const vw = document.documentElement.clientWidth;
			const shown = (el: Element) => {
				const r = el.getBoundingClientRect();
				return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden';
			};
			// A shelf that scrolls sideways on its own holds controls past the edge on purpose.
			const inShelf = (el: Element) => {
				for (let a = el.parentElement; a && a !== document.body; a = a.parentElement)
					if (/auto|scroll/.test(getComputedStyle(a).overflowX) && a.scrollWidth > a.clientWidth + 1) return true;
				return false;
			};
			const out: string[] = [];
			const over = document.documentElement.scrollWidth - vw;
			if (over > 1) out.push(`the page scrolls ${over} px sideways`);
			for (const el of document.querySelectorAll('button, a[href], [role="radio"], [role="switch"]')) {
				const r = el.getBoundingClientRect();
				if (shown(el) && !inShelf(el) && (r.right > vw + 1 || r.left < -1))
					out.push(
						`"${(el as HTMLElement).innerText.trim()}" is off screen (${Math.round(r.left)}..${Math.round(r.right)})`
					);
			}
			for (const root of whole ? document.querySelectorAll(whole) : []) {
				if (!shown(root)) continue;
				const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
				for (let n = walk.nextNode(); n; n = walk.nextNode())
					for (const m of n.textContent!.matchAll(/\S{2,}/g)) {
						const word = document.createRange();
						word.setStart(n, m.index!);
						word.setEnd(n, m.index! + m[0].length);
						const lines = new Set([...word.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top)));
						if (lines.size > 1) out.push(`"${m[0]}" breaks over ${lines.size} lines`);
					}
			}
			return out;
		}, c.whole);
		expect(found).toEqual([]);
	});

/** The contexts opened for prototypes held at their first moment, closed after each test. */
const ownContexts: BrowserContext[] = [];
test.afterEach(async () => {
	for (const c of ownContexts.splice(0)) await c.close();
});

/** Flaky app-side runs on `main`, by title without `app `. Each one is skipped (`test.fixme`) until its issue
 *  closes. When that happens, remove the entry and get three green main runs. */
const QUARANTINE: Record<string, string> = {};

// ADM-SH-05: the nav alone, on Admin home's default state, at the laptop widths it shows at (≥ 60em).
const home = PAIRS.find((p) => p.screen === 'A-06')!;
const NAV_PAIR: Pair = { ...home, name: ADMIN_NAV.name, viewports: ['w1024', 'w1280', 'w1440'] };

/** A run's marks: its axis entry, and the known difference it fails on. An axis entry that names its element runs as a
 *  pass with it dropped. */
function marksOf(pair: Pair, part: ReturnType<typeof partOf>, { vp, panel }: Run) {
	const key = `${pair.screen} ${pair.name}`;
	const axis = panel ? ' panel' : '';
	const partKnown = vp.startsWith('p') ? part?.known?.[pair.name] : undefined;
	const axisKnown = axis ? (AXIS_KNOWN[`${key}${axis} @${vp}`] ?? AXIS_KNOWN[`${key}${axis}`]) : undefined;
	const known = pair.screen.startsWith('T-')
		? TV_KNOWN[key]
		: axisKnown
			? axisKnown.app
				? undefined
				: axisKnown.why
			: axis
				? undefined
				: (partKnown ?? PHONE_KNOWN[key]?.[vp] ?? PART_MARKED.get(`${key} @${vp}`));
	return { axisKnown, known };
}

/** A panel run a pair's screen never makes: no Now bar to open it from. */
const panelSkip = (pair: Pair): string | undefined =>
	SINGING.has(`${pair.screen} ${pair.name}`)
		? 'G-19: while you sing, no rail or controls'
		: pair.step === 'key-guide'
			? 'G-26: its sheet is over Singing, which has no Now bar (G-19 §5)'
			: undefined;

const PASSED = 'passes unmarked in the Dec 15 nightly (49482285399)';
const MINI_WIDE = "unmarked: the mini-player's mark is the phone's; at 1024 and 1280 the pair passes on #6091's CI";
const TABS_WIDE = "unmarked: the tab bar's mark is the phone's; at 1024 and 1280 the pair passes on #6165's CI";
const NO_STRIP = "skipped in the Dec 15 nightly: the prototype's moment has no Now bar strip";
const ONE_PAGE_WIDE = "unmarked: ENC-NGSET-003's mark is the phone's; at 1024 and 1280 the pair passes on #6189's CI";
const NGSH_WIDE =
	"unmarked: ENC-NGSH-004's mark is the phone's; from 37.5em the state is the canvas's solo column (ENC-NGW-011)";
const NGSH_BANNER_WIDE =
	"unmarked: ENC-NGSH-004's slim-line banner mark is the phone's; beside the panel it is the same line, with no wide style";
const ROOM_WIDE = "unmarked: ENC-NGRM-001's hero is the phone's; from 37.5em the Room tab keeps the canvas's pin";
const DRAWER_WIDE =
	"unmarked: ENC-NGBE-090's no-drawer mark is the phone's; from 37.5em /line is the canvas's side panel, which runs at phone sizes only (ENC-NGW-001)";
const WHO_WIDE =
	"unmarked: ENC-NGSET-008's mark is the phone's; from 37.5em a client pair is the canvas, which runs at phone sizes only (ENC-NGW-001)";
const W1440 = ['@w1440'];
const W1440_ALL = ['@w1440', '@w1440 panel'];
const WIDE_ALL = ['@w1024 panel', '@w1280 panel', ...W1440_ALL];
const PANEL_ALL = ['@w1024 panel', '@w1280 panel', '@w1440 panel'];
/** #5753: runs only the nightly's matrix makes of a pair marked at 100 % that need no mark: the pair (as its title
 *  starts, without `app `), why, and each run it covers (`@w1440 panel`), so a new matrix run still needs a look. */
const MATRIX_UNMARKED: [string, string, string[]][] = [
	['C-11 Unknown', NGSH_WIDE, W1440],
	['C-13 Not found', NGSH_WIDE, W1440],
	['G-34 Not found', NGSH_WIDE, WIDE_ALL],
	// S-01 Discover, browsing and Wide: their panel runs are ROOM_WIDE's rows below (#6254).
	['S-01 Join, offline', NGSH_BANNER_WIDE, PANEL_ALL],
	['S-01 Waiting', NGSH_BANNER_WIDE, PANEL_ALL],
	['S-01 You / settings pages', NGSH_BANNER_WIDE, PANEL_ALL],
	['S-01 You / settings pages 2', NGSH_BANNER_WIDE, PANEL_ALL],
	['H-09 Night saved (ender)', NGSH_WIDE, W1440],
	["S-07 Party's over, you didn't sing", NGSH_WIDE, W1440],
	['S-08-AT-05: S-08 Removed by Alex', NGSH_WIDE, W1440],
	['S-08 Removed, (Alex is host)', NGSH_WIDE, W1440],
	['G-05 Swapping a pick', ROOM_WIDE, WIDE_ALL],
	['G-18 Drawer open at The line', DRAWER_WIDE, W1440_ALL],
	['G-19 Covered by the drawer', DRAWER_WIDE, W1440_ALL],
	['G-20 Everyone, Sam 3rd', ROOM_WIDE, W1440_ALL],
	['G-20 Mine (3 songs + failed Zombie)', ROOM_WIDE, W1440_ALL],
	['G-21 Menu on your first song (Move up disabled, Let others go first present)', ROOM_WIDE, W1440_ALL],
	['G-27 Compact Clap', ROOM_WIDE, W1440_ALL],
	['H-05 Compact card', ROOM_WIDE, W1440_ALL],
	['H-06 Alex host, line open (only Skip locked)', ROOM_WIDE, W1440_ALL],
	['H-06 No host: every row editable', ROOM_WIDE, W1440_ALL],
	['H-07 Menu, own row, line locked', ROOM_WIDE, W1440_ALL],
	["H-07 Menu, someone else's row, no host", ROOM_WIDE, W1440_ALL],
	['S-01 Discover, browsing', ROOM_WIDE, PANEL_ALL],
	['S-01 Wide', ROOM_WIDE, PANEL_ALL],
	['C-03 Sound works (default)', PASSED, W1440],
	['C-05 Default (Song colours)', PASSED, W1440],
	['C-05 Late phase (no beat pulse)', PASSED, W1440],
	['C-06 Default', PASSED, W1440],
	['C-06 Late phase', PASSED, W1440],
	['C-11 Someone else, no host', PASSED, W1440],
	['C-11 Away person', PASSED, W1440],
	['C-22 No host: Take host?', PASSED, W1440],
	['C-22 Someone else is host', ONE_PAGE_WIDE, W1440],
	['C-22 Someone else is host 2', ONE_PAGE_WIDE, W1440],
	['C-23 Stop being host', WHO_WIDE, W1440],
	['C-24 Locked control → sheet', WHO_WIDE, W1440],
	['C-24 Host away (quiet)', WHO_WIDE, W1440],
	['H-05 C-24 sheet', WHO_WIDE, W1440_ALL],
	['H-05 C-24 sheet 2', WHO_WIDE, W1440_ALL],
	['H-09 Confirm, 1 song waiting', ONE_PAGE_WIDE, W1440],
	['H-09 Confirm, 4 waiting', ONE_PAGE_WIDE, W1440],
	['H-09 Wide', ONE_PAGE_WIDE, W1440],
	['H-10 Sheet, none featured', ONE_PAGE_WIDE, W1440],
	['H-10 Wide', ONE_PAGE_WIDE, W1440],
	['C-24 Locked control in place (drawer)', PASSED, W1440],
	['C-24 Locked ⋯ items / Room sheet', 'passes in the Dec 19 nightly: the Room sheet covers the line (#5881)', W1440],
	['G-05 Default (Sam not in line)', PASSED, PANEL_ALL],
	['G-05 In the line (Sam 3rd)', PASSED, PANEL_ALL],
	['G-05 Host locked Skip (crates open)', PASSED, PANEL_ALL],
	['G-05 Packed', PASSED, PANEL_ALL],
	['G-10 Ready, not in line ("You\'d be 3rd · about 10 min")', PASSED, WIDE_ALL],
	['G-10 Your next pick ("Your next turn · 3rd · …")', PASSED, WIDE_ALL],
	[
		'G-10 In the line, another song ("Goes in your songs, a later round")',
		PASSED,
		['@w1280 panel', '@w1440', '@w1440 panel']
	],
	['G-10 Needs prep', PASSED, WIDE_ALL],
	['G-10 Last call, might not make it', PASSED, W1440_ALL],
	['G-10 Wide (centred dialog)', PASSED, WIDE_ALL],
	['G-12 packed', PASSED, WIDE_ALL],
	['G-13 empty (new list)', PASSED, WIDE_ALL],
	['G-13 late, packed 2', PASSED, WIDE_ALL],
	['G-15 last call', PASSED, W1440_ALL],
	['G-18 In line, 2nd', PASSED, ['@w1440 panel']],
	['G-18 Nobody singing, empty', PASSED, W1440_ALL],
	['G-20 Packed, scrolled to 8th', PASSED, W1440_ALL],
	['G-21 Swap flow', PASSED, W1440_ALL],
	['G-22 Waiting, 3rd', PASSED, WIDE_ALL],
	['G-22 Waiting, 2nd', PASSED, WIDE_ALL],
	['G-22 Waiting, packed (8th, long names)', PASSED, WIDE_ALL],
	['G-26 Open over Singing', PASSED, W1440],
	['G-26 At the finale', PASSED, W1440],
	['G-27 Accordion closed', PASSED, W1440_ALL],
	['G-27 Pill Clap', PASSED, ['@w1440 panel']],
	["G-27 Singer's ripple", PASSED, W1440_ALL],
	['G-28 Who with, nothing picked', PASSED, PANEL_ALL],
	['G-28 No invites', PASSED, PANEL_ALL],
	['G-29 default, no host, tonight only', PASSED, WIDE_ALL],
	['G-29 someone-else-host (Alex, 1 locked)', PASSED, WIDE_ALL],
	['G-29 late phase', PASSED, ['@w1440']],
	['G-29 packed (long names)', PASSED, WIDE_ALL],
	['G-30 default', PASSED, WIDE_ALL],
	['G-31 not kept', PASSED, WIDE_ALL],
	['G-34 Past night (with a duet)', PASSED, WIDE_ALL],
	['G-34 Past night (no duet)', PASSED, WIDE_ALL],
	["G-34 Tonight, Sam hasn't sung", PASSED, WIDE_ALL],
	['G-34 Tonight, Sam sang (finale)', PASSED, ['@w1024 panel']],
	['G-34 Tonight, last call', PASSED, W1440],
	['G-37 After log out / delete', PASSED, WIDE_ALL],
	['H-03 First run: Phones can join and Making new songs not ready (2 to fix, hard blocker)', PASSED, W1440],
	['H-04 All ready, party on', PASSED, W1440],
	['H-04 Song maker off (box)', PASSED, W1440],
	['H-04 Lock everything', PASSED, W1440],
	['H-05 Song card, no host', PASSED, W1440_ALL],
	['H-05 Someone else host, Skip locked', PASSED, W1440_ALL],
	['H-05 Your own song (End song)', PASSED, W1440_ALL],
	['H-08 Prompt: late → peak', PASSED, W1440],
	['H-09 Confirm, nothing waiting', PASSED, W1440],
	["S-01 You're up (count holds, R4C-05)", NO_STRIP, PANEL_ALL],
	['S-04-AT-04: S-04 Shelves of tiles (Discover)', PASSED, ['@w1024 panel']],
	['S-04 Story card (your night)', PASSED, PANEL_ALL],
	["S-07 Party's over, you sang", PASSED, W1440],
	['S-07 Already kept (See your night is the button)', PASSED, W1440],
	['S-07 Night saved (you ended it)', PASSED, W1440],
	// #5899 part-marks these at phone sizes only (the mini-player); its PR's wide runs pass (#6091 CI).
	['C-02 Default (Anyone, 3, 5 min)', MINI_WIDE, W1440],
	['C-02 Split', MINI_WIDE, W1440],
	['C-04 Default', MINI_WIDE, W1440],
	['C-04 Late phase', MINI_WIDE, W1440],
	['C-10 Default (7 here incl. you, Ruth away 12 min)', MINI_WIDE, W1440],
	['G-06 Before typing', MINI_WIDE, WIDE_ALL],
	['G-06 No match', MINI_WIDE, WIDE_ALL],
	['G-06 Online loading ("Looking…")', MINI_WIDE, WIDE_ALL],
	['G-12 default (3 lists: Road trip 6, Shower songs 4, Maybe one day 3; data.js:30-33)', MINI_WIDE, WIDE_ALL],
	['G-13 an "In your songs" row', MINI_WIDE, WIDE_ALL],
	['G-13 default', MINI_WIDE, WIDE_ALL],
	['G-13 gone', MINI_WIDE, WIDE_ALL],
	['G-18 Browsing, a song plays', MINI_WIDE, W1440_ALL],
	['G-18 In line, 3rd', MINI_WIDE, W1440_ALL],
	['G-18 Nobody singing, in line', MINI_WIDE, W1440_ALL],
	["G-18 You're next (pink, Get ready)", MINI_WIDE, W1440_ALL],
	['G-19 Discover current', MINI_WIDE, W1440_ALL],
	['G-19 Playlists current', MINI_WIDE, W1440_ALL],
	['G-19 Playlists current 2', MINI_WIDE, W1440_ALL],
	['G-19 You current (also Room settings pages)', MINI_WIDE, W1440_ALL],
	['G-19 You current (also Room settings pages) 2', MINI_WIDE, W1440_ALL],
	['G-19 You current (also Room settings pages) 3', MINI_WIDE, W1440_ALL],
	['G-31 has login', MINI_WIDE, WIDE_ALL],
	['G-31 kept', MINI_WIDE, WIDE_ALL],
	['G-33 Default (3 nights, switch on)', MINI_WIDE, WIDE_ALL],
	['G-33 No nights (deleted)', MINI_WIDE, WIDE_ALL],
	['H-06 From Host controls', MINI_WIDE, W1440_ALL],
	// #5898 part-marks these at phone sizes only (the tab bar); its PR's wide runs pass (#6165 CI).
	['C-11 You', TABS_WIDE, W1440],
	['C-23 Hand-over pending', TABS_WIDE, W1440],
	['C-23 Host, nothing locked', TABS_WIDE, W1440],
	['C-23 Host, nothing locked 2', TABS_WIDE, W1440],
	['C-23 Laptop split view', TABS_WIDE, W1440],
	['C-23 Someone else is host', TABS_WIDE, W1440],
	['G-05 Last call', TABS_WIDE, W1440],
	['G-07 Sung tonight', TABS_WIDE, WIDE_ALL],
	['G-07 You sang last time', TABS_WIDE, WIDE_ALL],
	['G-08 Last call (late)', TABS_WIDE, W1440],
	['G-09 Default (peak: Belters first)', TABS_WIDE, WIDE_ALL],
	['G-09 Late (Last call first)', TABS_WIDE, W1440],
	['G-12 late (late-night phase colours)', TABS_WIDE, W1440],
	['G-13 late, packed', TABS_WIDE, W1440],
	['G-36 Default (all closed)', TABS_WIDE, WIDE_ALL],
	['H-05 Who can skip: Only the singer', TABS_WIDE, W1440_ALL],
	['S-04 Playlist rows (3)', TABS_WIDE, PANEL_ALL],
	['S-04 Tiles grid (crates)', TABS_WIDE, PANEL_ALL]
];

test('each removed screen or pair still has generated pairs, so its REMOVED row is not stale', () => {
	expect(
		[...REMOVED.keys()].filter((k) => !GENERATED.some((p) => p.screen === k || `${p.screen} ${p.name}` === k))
	).toEqual([]);
});

// #5753: a screen PR that marks a pair at 100 % meets the runs only the nightly's matrix makes of it here, on the PR.
test('every run only the matrix makes of a pair marked at 100 % has a mark or a MATRIX_UNMARKED reason', () => {
	const missing: string[] = [];
	const used = new Map<number, Set<string>>();
	for (const pair of PAIRS) {
		const key = `${pair.screen} ${pair.name}`;
		if (!pair.app || !(PHONE_KNOWN[key] || partMarked(key))) continue;
		const gated = AT_PAIRS[key];
		const named = `${gated ? `${gated.at}: ` : ''}${key}`;
		const sized = gated?.sizes ? { ...pair, viewports: gated.sizes } : pair;
		for (const run of matrixOnlyRuns(sized)) {
			if (run.panel && panelSkip(pair)) continue;
			const { axisKnown, known } = marksOf(pair, partOf(pair.screen, pair.name), run);
			if (axisKnown || known) continue;
			const at = MATRIX_UNMARKED.findIndex(([p, , runs]) => p === named && runs.includes(runLabel(run)));
			if (at < 0) missing.push(`${named} ${runLabel(run)}`);
			else (used.get(at) ?? used.set(at, new Set()).get(at)!).add(runLabel(run));
		}
	}
	expect.soft(missing, 'mark each (PHONE_KNOWN, MATRIX_AXES), or list it in MATRIX_UNMARKED with why').toEqual([]);
	const stale = MATRIX_UNMARKED.flatMap(([p, , runs], i) =>
		runs.filter((r) => !used.get(i)?.has(r)).map((r) => `${p} ${r}`)
	);
	expect(stale, 'MATRIX_UNMARKED rows whose runs are all marked now, or no longer matrix runs').toEqual([]);
});

// #5852 PR 13: a part's reason lives in its part mark alone, and each run it lists is one the pair makes.
test('each part mark lists runs its pairs make, once, and no pair repeats its reason', () => {
	const whys = new Set(PART_MARKS.map(({ why }) => why));
	const repeated = Object.entries(PHONE_KNOWN).flatMap(([k, row]) =>
		Object.entries(row)
			.filter(([, why]) => whys.has(why))
			.map(([vp]) => `${k} @${vp}`)
	);
	expect.soft(repeated, 'PHONE_KNOWN rows that repeat a part mark: list the run in PART_MARKS').toEqual([]);
	const listed = PART_MARKS.flatMap(({ runs }) => runs.flatMap(([k, vps]) => vps.map((vp) => `${k} @${vp}`)));
	const twice = listed.filter((r, i) => listed.indexOf(r) !== i);
	expect.soft(twice, 'runs listed twice').toEqual([]);
	const shadowed = PART_MARKS.flatMap(({ runs }) =>
		runs.flatMap(([k, vps]) => vps.filter((vp) => PHONE_KNOWN[k]?.[vp]).map((vp) => `${k} @${vp}`))
	);
	expect.soft(shadowed, "part-marked runs the pair's own PHONE_KNOWN mark already covers").toEqual([]);
	const made = new Set(
		PAIRS.flatMap((pair) => {
			const key = `${pair.screen} ${pair.name}`;
			const gated = AT_PAIRS[key];
			const sized = gated?.sizes ? { ...pair, viewports: gated.sizes } : pair;
			return [...runsOf(sized, PAIR_AXES[pair.screen]), ...matrixOnlyRuns(sized)]
				.filter((run) => !run.panel)
				.map((run) => `${key} @${run.vp}`);
		})
	);
	const unmade = listed.filter((r) => !made.has(r));
	expect(unmade, 'part-marked runs no pair makes').toEqual([]);
});

/** `ui:words`: each phone and TV screen's first state the app draws without a step. */
const wordsPairs = new Map<string, Pair>();
for (const p of PAIRS)
	if (p.app && !p.step && !p.screen.startsWith('A-') && !wordsPairs.has(p.screen)) wordsPairs.set(p.screen, p);

for (const pair of [...PAIRS, NAV_PAIR, ...TV_EXTRA_PAIRS]) {
	if (UI_WORDS && wordsPairs.get(pair.screen) !== pair) continue;
	const nav = pair === NAV_PAIR;
	const gated = AT_PAIRS[`${pair.screen} ${pair.name}`];
	const sized = gated?.sizes ? { ...pair, viewports: gated.sizes } : pair;
	// A phone is counted at 320 px; a TV at the app's TV viewport, whatever its pair's run says.
	// ENC-NGW-001: from 37.5em a client screen is the wide canvas, which this prototype does not draw, so a client pair
	// runs at phone sizes only. The canvas has its own drift test: committed baselines at 1180 × 820 and 820 × 1180 in
	// flow/wide-canvas.spec.ts, checked against wide.md's r6 shots. Admin and TV pairs keep their sizes.
	const canvas = !pair.screen.startsWith('A-') && sized.viewports.some((vp) => vp.startsWith('p'));
	const runs: Run[] = UI_WORDS
		? [{ vp: pair.screen.startsWith('T-') ? pair.viewports[0]! : 'p320', panel: false }]
		: runsOf(sized, PAIR_AXES[pair.screen]).filter(({ vp }) => !canvas || vp.startsWith('p'));
	for (const { vp, panel } of runs) {
		const axis = panel ? ' panel' : '';
		const title = `${gated ? `${gated.at}: ` : ''}${pair.screen} ${pair.name} @${vp}${axis}`;
		// QA-07: both tests of this pair share one report section.
		const { screen, name, mode, proto: protoRoute, app } = pair;
		const reportLabel = { screen, name, viewport: `${vp}${axis}`, mode, proto: protoRoute, app };

		if (!UI_WORDS)
			test(`proto ${title}`, async ({ page }, info) => {
				labelPair(info, reportLabel);
				test.skip(!pair.proto, 'no prototype pair (05 §4.6)');
				expect(await openProto(page, pair, vp)).toEqual([]);
			});

		const tv = pair.screen.startsWith('T-');
		const phoneSide = onPhone(pair.screen);
		const appSide = async (page: Page, core: Core, info: TestInfo, phone?: string) => {
			labelPair(info, reportLabel);
			test.fixme(!!QUARANTINE[title], `flaky on main, quarantined: ${QUARANTINE[title]}`);
			test.skip(
				!pair.app,
				NO_APP_STATE[`${pair.screen} ${pair.name}`] ?? 'no app route for this prototype state in 01 §2'
			);
			// Marked before either side loads, so a known difference that fails early (a route, a state) is still known.
			const part: ReturnType<typeof partOf> = nav ? ADMIN_NAV : partOf(pair.screen, pair.name);
			const { axisKnown, known } = marksOf(pair, part, { vp, panel });
			test.fail(!UI_WORDS && !!known, `known difference: ${known}`);
			if (axisKnown?.app) info.annotations.push({ type: 'known difference', description: axisKnown.why });
			await page.setViewportSize(tv ? APP_TV_VIEWPORT : VIEWPORTS[vp]);
			// The TV's sound has had its press, so T-07 never stands in for the screen under test (world/tv-room.ts).
			if (tv && pair.screen !== 'T-07') await page.addInitScript(soundOn);
			// A join pair is a phone not in yet, a removed one (S-08) a phone no longer in: with the cookie, AR-31 sends
			// `/join…` and `/removed` home (G-01, S-11; route-guard.ts).
			const joining = /^\/(join|removed)\b/.test(new URL(pair.app!, core.baseURL).pathname);
			if (phone && !joining) await asPhone(page, core.baseURL, phone);
			if (signedInAdmin(pair.screen)) await asAdmin(page, core.baseURL);
			if (HINT_SEEN.has(pair.screen)) await page.addInitScript(appHintSeen);
			if (pair.step === 'remove-yours') await page.addInitScript(ackLineRemoves);
			// The page's clock is pinned at the moment's, and the door builds the room at that same time (`clock=`), so a
			// song's progress and a state's own times (an undo window, an invite, your turn starting) read as the prototype's.
			const q = new URL(pair.app!, core.baseURL).searchParams;
			const clock = phoneSide && q.get('at') ? momentClock(q.get('at')!) : null;
			if (clock !== null) await holdClock(page, clock);
			const app = clock === null ? pair.app! : `${pair.app!}&clock=${clock}`;
			const heard = snapshotsOf(page);
			const change = tv ? TV_CHANGES[q.get('state') ?? ''] : undefined;
			const first = change ? beforeChange(app, change) : app;
			const skip = await appSkipReason(page, core.baseURL + (tv ? tvRoute(first) : first), pair.screen);
			test.skip(skip !== null, skip ?? '');
			// The TV's pairs read its socket's snapshot as it settles (`settled`), so only the others hold a moment here.
			if (!tv) await holdMoment(page, core.baseURL, app, heard, phoneSide);
			// An admin page draws its lists after its own reads: shot before they land, it is the skeleton (S-04).
			if (signedInAdmin(pair.screen)) await expect(page.locator('[data-skeleton]')).toHaveCount(0);
			if (UI_WORDS) {
				const { words, settled } = await settledWords(page);
				const viewport = page.viewportSize()!;
				const row = {
					screen,
					state: name,
					surface: tv ? 'tv' : 'phone',
					viewport: `${viewport.width}x${viewport.height}`,
					words,
					settled
				};
				return void info.annotations.push({ type: WORDS_ANNOTATION, description: JSON.stringify(row) });
			}
			// A prototype page that draws what the spec doesn't has nothing to compare: the app side loads, and its own
			// spec's ATs say what it shows.
			if (!pair.proto || BEHAVIOUR_ONLY_PROTOS.has(pair.proto)) return;

			// A page's clock is its context's, so a prototype held at its first moment gets a context of its own and the
			// app's clock keeps running (closed after the test). It reduces motion as the project's contexts do, so a sheet
			// (C-25's) is drawn open, not mid-slide.
			const held = PROTO_FIRST_MOMENT.has(pair.proto);
			const own = held
				? await page.context().browser()!.newContext({ deviceScaleFactor: 1, reducedMotion: 'reduce' })
				: null;
			if (own) ownContexts.push(own);
			const proto = await (own ?? page.context()).newPage();
			expect(await openProto(proto, pair, vp)).toEqual([]);
			// A held load's shots skip Playwright's font wait (`shotOf`): `fontsIn` waited on the faces.
			const stuck = heldLoad(pair.app);
			if (stuck) await fontsIn(page, proto, true);
			// The fixed clock holds Date.now, not timers, so "Taking longer than usual." (SlowLine) shows 5 s of real time
			// into a held load; the prototype's loading moment is its first 5 s, and a slow host's shot came later (#5787).
			if (heldLoad(pair.app))
				await page.addStyleTag({ content: 'p.slow[role="status"] { display: none !important; }' });
			if (pair.step === 'offline') await goOffline(page, proto);
			if (pair.step === 'makeoff') await makerOff(proto);
			if (pair.step === 'answered') await protoAnswered(proto);
			if (pair.step === 'hostme') await hostMe(proto);
			if (pair.screen === 'S-07' && pair.name === S07_KEPT) await protoKept(proto);
			if (pair.step === 'menu-jo') for (const p of [page, proto]) await openRowMenu(p, 'Jo');
			if (pair.step === 'menu-valerie') for (const p of [page, proto]) await openFirstMineMenu(p);
			if (pair.step === 'swap') for (const p of [page, proto]) await startSwap(p);
			if (pair.step === 'pick-another') for (const p of [page, proto]) await pickAnother(p);
			if (pair.step === 'remove-yours') {
				await removeYours(page, '[data-region="toast"] .text');
				await removeYours(proto, '#toasts .toast > span');
			}
			// G-26: the prototype's `#sound/turn` opens the sheet on load; the app's Singing opens it from its button.
			if (pair.step === 'key-guide') {
				await page.getByRole('button', { name: 'Key and guide' }).click();
				await page.getByRole('dialog').waitFor();
				await still(page);
			}
			// C-23 seen by a guest (app.js:1208): a cold `#host` makes Sam host and the prototype's own Host row opens Take
			// host there, so the step follows an in-app link to `#host` (app.js `go`, which seeds nothing).
			if (pair.step === 'host-row') {
				await proto.evaluate(() => {
					const a = Object.assign(document.createElement('a'), { href: '#host' });
					a.dataset.go = 'host';
					document.body.append(a);
					a.click();
					a.remove();
				});
				await expect(proto.locator('.lockplate')).toBeVisible();
			}
			// G-33's No nights: Delete my history (app.js:2415 lands on You), then Your nights by an in-app link, as above.
			if (pair.step === 'delhist') {
				await proto.getByRole('button', { name: 'Delete my history' }).click();
				await proto.evaluate(() => {
					const a = Object.assign(document.createElement('a'), { href: '#nights' });
					a.dataset.go = 'nights';
					document.body.append(a);
					a.click();
					a.remove();
				});
				await expect(proto.getByRole('heading', { name: 'Your nights' }).first()).toBeVisible();
				// The delete's own toast is the step's, not Your nights' (the app's page opens with none).
				await proto.evaluate(() => document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()));
				await still(proto);
			}
			// G-13's empty (new list): New playlist, "Go-tos", Create (app.js `plCreate` lands on `#playlist/pl-n1`).
			if (pair.step === 'new-list') {
				await proto.locator('#plname').fill('Go-tos');
				await proto.getByRole('button', { name: 'Create playlist' }).click();
				await expect(proto.getByRole('heading', { name: 'Go-tos' }).first()).toBeVisible();
				await proto.evaluate(() => document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()));
				await still(proto);
			}
			// G-31's has login: Set a password, the same 6+ letters twice, Save (app.js `pwSave` lands on `#account`).
			if (pair.step === 'password') {
				for (const id of ['#pw1', '#pw2']) await proto.locator(id).fill('karaoke');
				await proto.getByRole('button', { name: 'Save password' }).click();
				await expect(proto.getByText('Change password')).toBeVisible();
				await proto.evaluate(() => document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()));
				await still(proto);
			}
			if (BLUR_FIRST.has(pair.screen)) {
				await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
				await expect(page.locator('[data-region="nowbar"]')).toBeVisible();
			}
			test.skip(panel && !!panelSkip(pair), panelSkip(pair));
			if (panel) await openPanel(page, proto);
			if (IN_ROW_CONFIRM.has(`${pair.screen} ${pair.name}`)) await rowAsks(page);
			else if (NO_APP_SHEET.has(`${pair.screen} ${pair.name}`)) await still(page);
			else if (!tv) await sheetIn(page, proto);
			if (pair.mode === 'visual') {
				// The prototype's screenshot, taken in this run, is the expected file (QA-04).
				const base = `${pair.screen}-${pair.name.replace(/\W+/g, '-')}-${vp}${axis.replace(/ /g, '-')}`;
				const match = (name: string, expected: Buffer, actual: Buffer, max: number) =>
					matchShot(info, name, expected, actual, max);
				const own = PAIR_MASKS[`${pair.screen} ${pair.name}`] ?? PAIR_MASKS[pair.screen];
				const masks:
					| {
							proto?: string[];
							app?: string[];
							protoDrop?: string[];
							appDrop?: string[];
							protoCopy?: [string, string, string, string?][];
							protoSort?: [string, string, string][];
					  }
					| undefined = nav
					? { protoDrop: ADMIN_NAV.protoDrop, appDrop: ADMIN_NAV.appDrop }
					: pair.screen.startsWith('A-')
						? {
								proto: [...ADMIN_MASKS.proto, ...(own?.proto ?? [])],
								app: [...ADMIN_MASKS.app, ...(own?.app ?? [])],
								protoDrop: own?.protoDrop,
								appDrop: own?.appDrop,
								protoCopy: own?.protoCopy,
								protoSort: own?.protoSort
							}
						: own;
				// An axis run's known element goes from both layouts, so what's below it isn't shifted by it.
				const protoDrop = [...(masks?.protoDrop ?? []), ...(axisKnown?.proto ? [axisKnown.proto] : [])];
				const appDrop = [...(masks?.appDrop ?? []), ...(axisKnown?.app ? [axisKnown.app] : [])];
				// Hidden, not painted: each part keeps its box, so a layout offset doesn't count a solid mask twice. A style
				// tag, not the screenshot's `style` option, which the prototype page (opened second) didn't apply. A dropped
				// part is one the app doesn't draw at all, so it goes from the layout too.
				// One rule per selector, each checked first: in a shared list one invalid selector voids the whole rule, so
				// every other mask or drop in it silently did nothing (#3423: a `:has()` inside `:has()`).
				const hide = async (on: Page, sels: string[] = [], drop: string[] = []) => {
					const all = [...sels, ...drop];
					// querySelectorAll throws on an invalid selector; a valid list (`a, b`) passes, where CSS.supports doesn't.
					const invalid = await on.evaluate(
						(list) =>
							list.filter((s) => {
								try {
									document.querySelectorAll(s);
									return false;
								} catch {
									return true;
								}
							}),
						all
					);
					// A known pair expects a failure, which an invalid selector must not pass as: expect a pass again.
					if (invalid.length) test.info().expectedStatus = 'passed';
					expect(invalid, 'every mask and drop selector is valid CSS').toEqual([]);
					const css = [
						...sels.map((s) => `${s} { visibility: hidden !important; }`),
						...drop.map((s) => `${s} { display: none !important; }`)
					].join('\n');
					if (css) await on.addStyleTag({ content: css });
					// #5433: a CI shot drew a frame from before the masks, which its DOM already had. Render one with them first.
					// Not on a prototype held at its first moment: its paused clock never runs a frame callback.
					if (!(held && on === proto))
						await on.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
				};
				await hide(proto, masks?.proto, protoDrop);
				await hide(page, masks?.app, appDrop);
				// The prototype focuses nothing on load; Join's name field, focused on arrival (G-01 §6), is the screen at rest.
				if (pair.screen === 'G-01' || pair.app?.startsWith('/join/'))
					await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
				// A part this pair draws that no longer holds its source text fails the pair, so a prototype copy change
				// can't pass silently; a pair without the part (another state of the screen) has nothing to swap.
				for (const [part, src, dst, at] of masks?.protoCopy ?? []) {
					if (at && !pair.proto.includes(at)) continue;
					const edit = [part, src, dst] as const;
					const [found, swapped] = await proto.evaluate(([sel, from, to]) => {
						const els = document.querySelectorAll(sel);
						let n = 0;
						for (const el of els)
							for (const t of el.childNodes)
								if (t.nodeType === Node.TEXT_NODE && t.textContent?.includes(from)) {
									t.textContent = t.textContent.replace(from, to);
									n++;
								}
						return [els.length, n];
					}, edit);
					if (found) expect(swapped, `protoCopy ${JSON.stringify(edit[1])} in ${edit[0]}`).toBeGreaterThan(0);
				}
				// As the app's library API orders them (admin-library.ts): by title.
				// On the list's own page a list it can't find fails the pair, so a prototype markup change can't skip the sort.
				for (const [list, key, hash] of masks?.protoSort ?? []) {
					if (!pair.proto.endsWith(hash)) continue;
					const sorted = await proto.evaluate(
						([list, key]) => {
							const lists = document.querySelectorAll(list);
							for (const el of lists) {
								const title = (row: Element) => row.querySelector(key)?.textContent ?? '';
								el.append(...[...el.children].sort((a, b) => title(a).localeCompare(title(b))));
							}
							return lists.length;
						},
						[list, key]
					);
					expect(sorted, `protoSort ${list}`).toBeGreaterThan(0);
				}
				const dockOnly = BAR_ROW.has(pair.screen) && !OWN_PAGE.has(`${pair.screen} ${pair.name}`);
				const clip = !part && !dockOnly && BAR_BAND.has(pair.screen) ? await aboveBar(page, proto) : undefined;
				if (!dockOnly) {
					const protoShot = await (part ? proto.locator(part.proto).screenshot() : proto.screenshot({ clip }));
					const appShot = await shotOf(stuck, () =>
						part ? page.locator(part.app).screenshot() : page.screenshot({ clip })
					);
					await attachShots(info, protoShot, appShot);
					match(`${base}.png`, protoShot, appShot, SCREEN_MAX_DIFF);
				}
				// A part's pair compares the part alone: the page's song cards are its own screen's pairs.
				if (part) return;
				// The clip leaves out the whole dock, so its tab bar (the current tab) is compared on its own; BAR_ROW's pairs
				// compare the tab bar and the pill's row alone. Either side drawing one the other doesn't fails the pair. On a
				// phone or tablet the drawer covers the dock (G-19), so a crop there would be the drawer's, G-20's to compare.
				const covered = BAR_ROW.has(pair.screen) && /#now\//.test(pair.proto) && page.viewportSize()!.width < 1024;
				if (clip || dockOnly) {
					const dock = [
						{ name: 'tabs', proto: '.nbnav', app: '[data-region="nav"]', on: true },
						{ name: 'bar', proto: '.nbrow', app: '[data-region="nowbar"] .row', on: BAR_ROW.has(pair.screen) }
					];
					for (const d of dock.filter((d) => d.on)) {
						const p = proto.locator(d.proto).filter({ visible: true });
						const a = page.locator(d.app).filter({ visible: true });
						const n = await a.count();
						expect(n, `the dock's ${d.name}: the app draws as many as the prototype`).toBe(await p.count());
						if (n && !covered)
							match(
								`${base}-${d.name}.png`,
								await p.screenshot(),
								await shotOf(stuck, () => a.screenshot()),
								SCREEN_MAX_DIFF
							);
					}
				}
				// The drawer's routes draw the drawer over Discover: the page's song cards are its own screen's pairs (G-05's),
				// as are the dock's pairs' pages'.
				if (dockOnly || !comparesPageCards(pair.app, pair.step)) return;
				// DL-BLD-10: song cards card by card, in order (the prototype's `.songcard` tiles and `.srow` rows, not its
				// skeleton rows; the app's `[data-song-card]`, both layouts). The bar's pairs drawn over Discover take
				// Discover's crops.
				const overDiscover = BAR_ROW.has(pair.screen) && new URL(pair.app ?? '', core.baseURL).pathname === '/';
				const crops = CARD_CROPS[pair.screen] ?? (overDiscover ? CARD_CROPS['G-05'] : undefined);
				const protoCards = crops ? crops.proto(proto) : proto.locator('.songcard:not(.ghost), .srow:not(:has(.sk))');
				const appCards = crops ? crops.app(page) : page.locator('[data-song-card]');
				expect(await appCards.count()).toBe(await protoCards.count());
				for (let i = 0; i < (await appCards.count()); i++)
					match(
						`${base}-card${i}.png`,
						await protoCards.nth(i).screenshot(),
						await shotOf(stuck, () => appCards.nth(i).screenshot()),
						SONG_CARD_MAX_DIFF
					);
			} else if (tv && TV_SCREEN_MAPS[pair.screen]) {
				// T-05 to T-16 past T-02: the same words on both sides, read field by field (tv-semantic-screens.ts).
				const map = TV_SCREEN_MAPS[pair.screen]!;
				const blank = TV_PROTO_BLANK[`${pair.screen} ${pair.name}`];
				test.skip(!!blank, `the prototype state draws nothing to compare: ${blank}`);
				const want = await readScreen(proto, pair.screen, map.proto);
				// T-16/now: the prototype paints "now", then its own countdown writes "in 5 s" over it at once
				// (EncoreUI-Assets#13); so both sides are read when their line next says it, the prototype's at its 0 and
				// the app's as an attempt goes.
				const now = pair.screen === 'T-16' && pair.proto?.endsWith('#T-16/now');
				if (now) want.retry = await retryLineAt(proto, map.proto.retry!.sel, T16_NOW);
				if (pair.screen === 'T-16') await cutConnection(page);
				const retry = pair.screen === 'T-16' && typeof want.retry === 'string' ? want.retry : null;
				const line = retry === null ? null : await retryLineAt(page, map.app.retry!.sel, retry);
				// Last, just before the read: a join shows for its 2 s only.
				if (change) await changeOnTv(page, core.baseURL, tvRoute(pair.app!), heard);
				const got = await settledScreen(page, pair.screen, map.app, want);
				// T-16's retry field is the text the wait matched, read at its instant: the line may move on before the
				// settled read. The rest of the screen is the settled read.
				if (line !== null) got.retry = line;
				await attachSemantic(info, want, got);
				// A map whose selectors find nothing on the prototype would pass empty against empty, and a known pair would
				// count that as its known failure; so an empty prototype side fails for real, known or not.
				// (A field may be null on its own: T-09 has no sign at peak.)
				const read = Object.values(want).some((v) => (Array.isArray(v) ? v.length : v !== null));
				if (!read) info.expectedStatus = 'passed';
				expect(read, `the prototype side read nothing: ${JSON.stringify(want)}`).toBe(true);
				expect(got).toEqual(want);
			} else if (tv) {
				const sel = TV_SEMANTIC[pair.screen];
				test.skip(!sel, `no TV semantic map for ${pair.screen} yet (TVS-39)`);
				const [protoSnap, appSnap] = [await readTv(proto, sel!.proto), await settled(page, sel!.app)];
				const [want, got] = at960(protoSnap, appSnap);
				await attachSemantic(info, want, got);
				expect(got).toEqual(want);
			} else {
				const map = PROTO_REGIONS[pair.screen];
				expect(map, `no prototype region map for ${pair.screen}`).toBeTruthy();
				const appSel = Object.fromEntries(Object.keys(map).map((r) => [r, `[data-region="${r}"]`]));
				const [protoSnap, appSnap] = [await regionText(proto, map), await regionText(page, appSel)];
				await attachSemantic(info, protoSnap, appSnap);
				expect(appSnap).toEqual(protoSnap);
			}
		};
		// `ui:words` greps its runs by this tag, so the spec's other `app …` tests stay out.
		const details = UI_WORDS ? { tag: WORDS_TAG } : {};
		if (tv) test(`app ${title}`, details, ({ page, tvCore }, info) => appSide(page, tvCore, info));
		else if (phoneSide)
			test(`app ${title}`, details, ({ page, core, phone }, info) => appSide(page, core, info, phone));
		else test(`app ${title}`, details, ({ page, adminCore }, info) => appSide(page, adminCore, info));
	}
}
