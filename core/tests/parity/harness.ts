// Prototype-page preparation for the parity project: the app's fonts (QA-03) and no Dev chrome (QA-04).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

const coreRoot = fileURLToPath(new URL('../..', import.meta.url));

export type Surface = 'client' | 'admin' | 'tv';

/** The prototype side's viewports. The app TV is drawn at 960 × 540 (04 §2), so TV pairs are behaviour-only. */
export const VIEWPORTS = {
	p390: { width: 390, height: 844 },
	p320: { width: 320, height: 640 },
	t768: { width: 768, height: 1024 },
	w1024: { width: 1024, height: 768 },
	w1280: { width: 1280, height: 800 },
	w1440: { width: 1440, height: 900 },
	tv1080: { width: 1920, height: 1080 }
} as const;
export const APP_TV_VIEWPORT = { width: 960, height: 540 };

/** QA-04: a whole screen may differ in 1.0 % of pixels; a song card (C2), compared card by card, in 0.1 %. */
export const SCREEN_MAX_DIFF = 0.01;
export const SONG_CARD_MAX_DIFF = 0.001;

/** One prototype-vs-app pair (QA-01). `proto` is relative to the pinned copy; `app` is null when 01 §2 names no route. */
export interface Pair {
	screen: string;
	name: string;
	proto: string | null;
	app: string | null;
	viewports: (keyof typeof VIEWPORTS)[];
	mode: 'visual' | 'behaviour';
	/** A step both sides take before the shot: `offline`, the phone's network lost (S-01's "+ Phone is offline");
	 *  `makeoff`, the prototype's Dev › Song maker is off, which the app's URL already says (`maker=off`, S-10);
	 *  `hostme`, the prototype's Dev › I'm the host, as the app's `host=me` (C-01);
	 *  `menu-jo`, Jo's row menu opened from its ⋯ on the line (H-07); `menu-valerie`, Mine's first song's menu
	 *  (G-21); `swap`, from Mine, ⋯ › Swap for another song on your first song, so Discover is in swap mode (G-21);
	 *  `pick-another`, from the failed turn, Pick another song, so Discover is in turn-swap mode (G-25);
	 *  `answered`, the prototype's invite answered and its sheet opened again, empty (G-28's No invites; the app's URL
	 *  already says `invite=gone`); `host-row`, the prototype's Host controls reached in-app, for C-23 seen by a guest
	 *  (the app loads `/room/host`); `key-guide`, the app's Singing taps Key and guide, which the prototype's
	 *  `#sound/turn` opens on load (G-26); `delhist`, the prototype's Delete my history then Your nights, empty (G-33's
	 *  No nights; the app's URL already says `no-nights`); `new-list`, the prototype's New playlist makes "Go-tos" and
	 *  lands on it (G-13's empty new list; the app's URL already says `playlist-empty`); `password`, the prototype's
	 *  Set a password saved, back on Account (G-31's has login; the app's URL already says `login`); `remove-yours`, your
	 *  Valerie taken out of the line from its ⋯, its Undo toast held open (S-05 with the drawer open). */
	step?:
		| 'offline'
		| 'remove-yours'
		| 'makeoff'
		| 'hostme'
		| 'menu-jo'
		| 'menu-valerie'
		| 'swap'
		| 'pick-another'
		| 'answered'
		| 'host-row'
		| 'key-guide'
		| 'delhist'
		| 'new-list'
		| 'password';
}

/** Screens whose pairs compare one part, not the page: S-01's banner sits on other screens' pages, which their own
 *  pairs compare, so its pair is the banner alone (QA-04's screen threshold, on that part). `known`: a pair's own,
 *  at the phone widths. */
type PairPart = { proto: string; app: string; known?: Record<string, string> };
const PAIR_PARTS: Record<string, PairPart> = {
	'S-01': {
		proto: '.warnplate.conn',
		app: '[data-region="conn-banner"]'
	},
	// One pair's own part (`<screen> <name>`): G-36's door opens over Help in the app (AR-32) and over Room settings in
	// the prototype, so the sheet alone is compared; the page under it is G-36 Default's and C-01's.
	'G-36 Server admin sheet': { proto: '.sheet', app: '[data-region="admin-door"]' },
	// H-07's deep-link sheet opens over the line (`/line?row=`) in the app and over Discover in the prototype, so the
	// sheet alone is compared; the line under it is G-18's.
	'H-07 Deep-link sheet': { proto: '.sheet', app: '[data-region="row-sheet"]' },
	'H-07 Deep-link sheet, gone': { proto: '.sheet', app: '[data-region="row-sheet"]' }
};
/** A pair's part: its own (`<screen> <name>`), else its screen's. */
export const partOf = (screen: string, name: string): PairPart | undefined =>
	PAIR_PARTS[`${screen} ${name}`] ?? PAIR_PARTS[screen];

/** The drawer's routes (G-18, DRAWER-V2): `/line` and `/now` open the drawer over Discover, whose song cards are
 *  G-05's pairs to compare, as a part pair's page is its own screen's; so do G-15's `/save/{id}` and G-28's
 *  `/duet/{id}` sheets. The prototype draws no `.songcard` under any of them. */
const DRAWER_ROUTES = /^\/(line|now|save\/[^/?]+|duet\/[^/?]+)(\?|$)/;
/** G-14's, G-16's, G-17's and C-24's fixture states open their sheet over a page whose cards are that page's own
 *  pairs, as above. */
export const SHEET_STATES = /[?&]state=(?:[^&]*,)?(?:new-list|add-all|confirm-delpl|locked-skip|host-quiet)(?:[,&]|$)/;
/** G-25's Pick another song lands on Discover from `/turn`: its tiles are G-05's pairs, as above. G-26's Key and guide
 *  opens its sheet over Singing, whose card is G-24's pair; the sheet's own card is in the shot. */
const CARDS_ELSEWHERE: ReadonlySet<Pair['step']> = new Set(['pick-another', 'key-guide']);
/** DL-BLD-10: whether a pair compares the page's song cards, card by card, after its screenshot. */
export const comparesPageCards = (app: string | null | undefined, step?: Pair['step']): boolean =>
	!!app && !DRAWER_ROUTES.test(app) && !SHEET_STATES.test(app) && !CARDS_ELSEWHERE.has(step);

type Vp = keyof typeof VIEWPORTS;
/** WIDE.md: the side panel is the drawer from 64em (1024 px) up; below that the drawer is a sheet over the page. */
export const PANEL_VIEWPORTS: ReadonlySet<Vp> = new Set(['w1024', 'w1280', 'w1440']);

/** ENC-WIDE-007, WIDE.md's matrix: a screen's pairs also run at 130 % text (`t130`) and with the side panel open
 *  (`panel`), at the viewports listed. Each WIDE screen's PR adds its own; #2141 owns the full matrix. */
const WIDE: Vp[] = ['t768', 'w1024', 'w1280', 'w1440'];
/** #2141: the full wide matrix runs nightly (`PARITY_MATRIX=1`): every client pair at 1024 and 1440 too, and
 *  ENC-WIDE-008…012's screens at 130 % text, with the panel open where they have the bar. A PR runs the axes below. */
export const MATRIX = process.env.PARITY_MATRIX === '1';
const BAR = { t130: WIDE, panel: [...PANEL_VIEWPORTS] };
/** The full-screen moments (G-24 You're up, S-07, S-08) have no bar, so no panel. */
const BAR_SCREENS = [
	...Array.from({ length: 33 }, (_, i) => `G-${String(i + 5).padStart(2, '0')}`).filter((s) => s !== 'G-24'),
	...['H-05', 'H-06', 'H-07', 'S-01', 'S-04']
];
type Axes = Record<string, { t130?: Vp[]; panel?: Vp[] }>;
const MATRIX_AXES: Axes = {
	...Object.fromEntries(BAR_SCREENS.map((s) => [s, BAR])),
	...Object.fromEntries(['G-24', 'S-07', 'S-08'].map((s) => [s, { t130: WIDE }]))
};
/** The axes every PR runs; the nightly's matrix runs `MATRIX_AXES` under them. */
const PR_AXES: Axes = {
	// Join's moments have no strip, so no panel (WIDE.md: full-screen moments).
	'G-01': { t130: WIDE },
	'G-02': { t130: WIDE },
	'G-03': { t130: WIDE },
	'G-04': { t130: WIDE },
	// The error page draws no Now bar (S-02 §4), so S-02 and S-03 have no strip either.
	'S-02': { t130: WIDE },
	'S-03': { t130: WIDE },
	// S-09 and S-11 are moments (no strip); S-06 is a modal confirm and S-10 covers the page, so neither opens the panel.
	// S-10's tablet run is its 100 % one's known difference again (the taller Now bar), so it runs wide only.
	'S-06': { t130: WIDE },
	'S-09': { t130: WIDE },
	'S-10': { t130: ['w1024', 'w1280', 'w1440'] },
	'S-11': { t130: WIDE },
	// C-01-AT-04: the phones at 130 % too, and the split view's 130 % break (no split at 1280, a split at 1440).
	'C-01': { t130: ['p390', 'p320', 'w1280', 'w1440'] },
	// ENC-WIDE-008 (#2136): the Now bar, drawer and line screens at 130 % and with the panel open, on every PR.
	...Object.fromEntries(['G-18', 'G-19', 'G-20', 'G-21', 'G-27', 'H-05', 'H-06', 'H-07'].map((s) => [s, BAR]))
};
const FULL_AXES: Axes = { ...MATRIX_AXES, ...PR_AXES };
export const PAIR_AXES: Axes = MATRIX ? FULL_AXES : PR_AXES;

/** One run of a pair: its viewport, plus 130 % text or the panel open. `big` adds viewports from elsewhere (an AT's
 *  own 130 % runs). The panel only opens where it is a panel, so other viewports are dropped. */
export interface Run {
	vp: Vp;
	big: boolean;
	panel: boolean;
}
export function runsOf(pair: Pair, axes = PAIR_AXES[pair.screen], big: readonly Vp[] = [], matrix = MATRIX): Run[] {
	// A client pair in the matrix runs at 1024 and 1440 too (admin pairs name their own sizes).
	const sizes: Vp[] =
		matrix && pair.viewports.includes('t768') && !pair.screen.startsWith('A-')
			? [...new Set([...pair.viewports, 'w1024', 'w1440'] as Vp[])]
			: pair.viewports;
	return sizes.flatMap((vp) => [
		{ vp, big: false, panel: false },
		...(big.includes(vp) || axes?.t130?.includes(vp) ? [{ vp, big: true, panel: false }] : []),
		...(PANEL_VIEWPORTS.has(vp) && axes?.panel?.includes(vp) ? [{ vp, big: false, panel: true }] : [])
	]);
}

/** A run as its test title ends: `@w1440 t130`. */
export const runLabel = ({ vp, big, panel }: Run): string => `@${vp}${big ? ' t130' : ''}${panel ? ' panel' : ''}`;

/** The runs only the nightly's matrix makes of a pair (its 1024 and 1440 sizes, and `MATRIX_AXES`), which no PR
 *  runs, so a mark one needs is missed until the nightly (#5753). */
export function matrixOnlyRuns(pair: Pair, big: readonly Vp[] = []): Run[] {
	const onPr = new Set(runsOf(pair, PR_AXES[pair.screen], big, false).map(runLabel));
	return runsOf(pair, FULL_AXES[pair.screen], big, true).filter((r) => !onPr.has(runLabel(r)));
}

/** Prototype pages whose picture is not the spec's, so their pairs are behaviour-only. Nothing playing (G-27,
 *  H-05): the prototype's `#now/now` puts a song on stage when none plays, after the night (`late`) and before the
 *  party starts (`doors`, its line empty too), while the spec hides the now card there (G-27-AT-05 tests the app).
 *  The expired code (G-01, G-02): `#join-code/expired` draws the plain entry and a
 *  prototype note; its plate shows only once an old code is typed. Log in's Error (G-04): the prototype's plate shows
 *  only once a short password is typed and Log in pressed; its Default is a visual pair (PAIR_MASKS' G-04). From
 *  the log link (A-04): the prototype holds "Signing you in…", a moment the app's sign-in answers within (A-04-AT-02).
 *  An unknown song's log (A-24): the prototype's `#log/nope` draws a song named "nope" made before the job log, where
 *  §5 says S-03, "Not in the library" (a24-log.spec.ts tests the app). Every check ready
 *  (H-03): `#control/first` with no moment still has 2 to fix; all ready is a Dev step. Locked (H-09):
 *  `#locked/night` draws End the night as open over Discover, since no URL locks the prototype's room. Empty starters
 *  (C-12): `?state=crates-empty` is the app's fixture; the prototype has no such state (it draws its join screen), and
 *  gets there only by deleting every crate (room-crates.spec.ts tests the app's starters). */
export const BEHAVIOUR_ONLY_PROTOS: ReadonlySet<string> = new Set([
	'prototypes/app/admin/index.html#k=ADMIN-KEY-EXAMPLE',
	'prototypes/app/client/index.html#control/first',
	'prototypes/app/client/index.html?at=duet#locked/night',
	'prototypes/app/client/index.html?at=late#now/now',
	'prototypes/app/client/index.html?at=doors#now/now',
	'prototypes/app/client/index.html#join-code/expired',
	'prototypes/app/client/index.html#login',
	'prototypes/app/admin/index.html#log/nope',
	'prototypes/app/client/index.html?state=crates-empty'
]);

/** TVS-39 at every `?at=`: the TV moments no §2 row draws (pairs.test.ts checks every moment and `#T-xx/state` is
 *  paired). `arrive` is Theo singing as Sam joins; `crowd13` is the text-fit tier between 8 and 20 (tv/SCALING.md). */
const tvPair = (screen: string, name: string, at: string): Pair => ({
	screen,
	name,
	proto: `prototypes/app/tv/index.html?at=${at}#${screen}`,
	app: `/tv?at=${at}&state=${screen}`,
	viewports: ['tv1080'],
	mode: 'behaviour'
});
export const TV_EXTRA_PAIRS: readonly Pair[] = [
	tvPair('T-04', 'Sam joins (arrive)', 'arrive'),
	tvPair('T-04', 'Crowd variants 13', 'crowd13'),
	tvPair('T-02', 'Crowd 13', 'crowd13')
];

/** Less text beats the prototype: the split view's area list has no hint under each name, and the hub's Host row none
 *  under the host card that already says who is host and what is locked. */
const AREA_HINTS = '.crnav small[id$="-h"], #sr-hc-h';
/** A Room page's split view: the left area list is C-01's (C-01 §3, §4), which C-01's own split pair compares. */
const ROOM_AREAS = {
	proto: ['.crnav', '.crnav *'],
	app: ['[data-region="room-areas"]', '[data-region="room-areas"] *']
};

/** Screens that focus a field on arrival, which the prototype's frame doesn't: the field is blurred before the
 *  shot, as G-06-AT-01 compares it ("with the field blurred"), so the Now bar a focused field hides (C-NOW-03) is
 *  back. Focus on arrival is G-06-AT-11's. */
export const BLUR_FIRST: ReadonlySet<string> = new Set(['G-06']);

/** Prototype pages that draw their compared state a moment after load, and how long to wait for it: G-06's online
 *  part answers 700 ms in (app.js:489), so its results are shot "after 800 ms, online done" (G-06-AT-05). */
export const PROTO_SETTLE_MS: Readonly<Record<string, number>> = {
	'prototypes/app/client/index.html?at=arrive#search/valer': 800,
	'prototypes/app/client/index.html?at=arrive#search/queen': 800,
	'prototypes/app/client/index.html?at=theo#search/valer': 800
};

/** Prototype pages compared at their first moment, before their own timers move them on: G-06's "Looking…" is the
 *  first 700 ms, so the page's clock is paused at load (only its first 100 ms run), and both its shot and its cards
 *  are read in that state. C-25's invite counts down from 2:00 a second at a time (app.js `startInvite`) while the
 *  app's page clock is pinned at the moment's, so its 2:00 holds: run free, the prototype reads 1:59 or less once a
 *  loaded host takes over a second to reach the shot (#3501). The quiet host's locked sheet (C-24, and H-05's pair of
 *  it) runs the quiet timer that lifts the locks; run free on a loaded host, it fired before the wide shot and drew
 *  "Skip is open" instead (#3688). */
export const PROTO_FIRST_MOMENT: ReadonlySet<string> = new Set([
	'prototypes/app/client/index.html?at=arrive#search/abba',
	'prototypes/app/client/index.html#becomehost',
	'prototypes/app/client/index.html#locked/quiet'
]);

/** QA-04: what a screen's spec §2 says to mask, painted over on both sides (each side's own selectors). Copy masks
 *  mark a deliberate copy difference, one reason each; masks apply to every pair of the screen. `protoDrop` is a
 *  prototype part the spec leaves out of the app altogether, taken out of the prototype's layout too; `appDrop` takes
 *  the app's side of a copy difference out of its layout when the two lengths would reflow the row, or an app part
 *  the prototype predates. `protoCopy` puts
 *  a copy difference to the app's words on the prototype ([selector, its words, the app's]), so the part is compared
 *  against the app's own words, or, when it is also masked, is as tall on both sides (a mask hides the words but keeps
 *  each side's box); a source text it can't find fails the pair. An optional fourth item, a piece of the prototype's
 *  URL, keeps an edit to the one state that draws its words, where no selector tells that state apart. `protoSort` puts a prototype list's rows in the app's
 *  title order ([list, the row's title, the prototype page's hash]), where the prototype lists in its data's order; on
 *  that page a list it can't find fails the pair. */
type PairMask = {
	proto: string[];
	app: string[];
	protoDrop?: string[];
	appDrop?: string[];
	protoCopy?: [string, string, string, string?][];
	protoSort?: [string, string, string][];
};
/** The prototype's recap hint, the line after its card rail. */
const RECAP_SWIPE = '.story.rail + p.small.muted';
// Copy: a song in your songs keeps the +'s circle with a ✓, "Added" only in its name (#3215), where the prototype's
// widens to a pill with the word.
// Data: Swapping a pick's when lines ("Next round · about 25 min") come from each side's own room. The prototype's
// `#now/songs` is its default moment, with more singers per round than the app's `at=arrive`, so the minutes differ.
// The failed row's buttons are Try again · Pick another, with Remove in its ⋯ (C-ROW-08, FRONTEND G-25), where the
// prototype's are Swap · Remove and it has no ⋯: the buttons masked (both rows are the row's full width), the ⋯ out
// of the layout. Copy: its line says "Can't make your song", as the Now bar does. G-21's Swap flow starts on the
// same Mine and ends on the same Discover, so it takes these too.
// A crate tile's "N ready" counts the songs ready now (#3926), as the crate page's Ready now chip, where the
// prototype's counts every song that isn't can't (app.js readyCount): the fixtures' Belters and Duets each hold one
// song still being made, so the two numbers differ by one. Discover's tiles (G-05, and G-21's Swap flow, which ends
// on Discover) and All crates' (G-09) take this.
const CRATE_TILE_COUNT = {
	proto: ['.btile[data-go^="browse/crate-"] small'],
	app: ['a.tile[href^="/crates/"] .caption']
};
// Copy (#4600): a check's name is its subject, never a claim ("TV", not "The TV is connected"), so the pill beside it
// is the only status. C-01's checks, and H-03's and H-04's, which are states of it.
const CHECK_NAMES: [string, string, string][] = [
	['[data-chk="tv"] .chkh > b', 'The TV is connected', 'TV'],
	['[data-chk="sound"] .chkh > b', 'Sound plays on the TV', 'Sound on the TV'],
	['[data-chk="join"] .chkh > b', 'Phones can join', 'Phones joining'],
	['[data-chk="test"] .chkh > b', 'A test song plays', 'Test song']
];
const MINE_AND_DISCOVER: PairMask = {
	proto: ['.add.mine', '.qi.mrow .tx > .small', '.qi.mrow.err .fix', ...CRATE_TILE_COUNT.proto],
	app: ['.add[data-kind="mine"]', '[data-line-row] .later', '[data-region="row-fix"]', ...CRATE_TILE_COUNT.app],
	appDrop: ['[data-line-row].err > .ctl'],
	protoCopy: [['.qi.mrow.err .tx > .bad', "Couldn't get this one ready", "Can't make your song"]]
};
/** C-24's locked sheet opens over Discover (G-05's pairs): the page under it is masked while the sheet shows. The lean
 *  prototype's locked sheet without the quiet line has no body (no `sb-lk`), so its label marks it too. */
const LOCKED_OVER = {
	proto: ['body:has([data-scroll="sb-lk"]) #view', 'body:has(.sheet[aria-label$=" is locked"]) #view'],
	app: ['body:has([data-region="locked"]) .page', 'body:has([data-region="locked"]) [data-region="nowbar"]']
};
/** The Room sheet opens from the drawer (H-05 "Ways in", its ‹ goes back to it); the prototype's `#room` opens it
 *  over Discover. The drawer and the page under the sheet are G-18/G-20's and G-05's pairs, so they're masked (#3707). */
const roomOver = (m: PairMask): PairMask => ({
	...m,
	proto: [...m.proto, 'body:has([data-scroll="sb-room"]) #view'],
	app: [...m.app, 'body:has([data-room-sheet]) .page', 'body:has([data-room-sheet]) [data-region="nowbar"]']
});
/** From Host controls' and Turns' split view: the left area list is C-01's. Its C-24 sheets are C-24's (LOCKED_OVER).
 *  Who can skip is C-02's page, so C-02's app-only parts leave the app's layout here too, as in C-02's pairs. */
const TURNS_DROP = ['[data-region="turns-between"]', '[data-region="turns"] .setr:has(.mstep)'];
const H05: PairMask = {
	proto: [...ROOM_AREAS.proto, ...LOCKED_OVER.proto],
	app: [...ROOM_AREAS.app, ...LOCKED_OVER.app],
	appDrop: TURNS_DROP
};
/** C-24: the line's first row is On deck while Theo sings, which only its singer may move (on-deck-hold.ts, the
 *  owner's ruling), so it has no grip; the prototype predates the hold and draws one. */
const C24: PairMask = {
	proto: ['.qlist > .lrow:first-child .grip', ...LOCKED_OVER.proto],
	app: ['[data-view="everyone"] > li:first-child .ctl .slot', ...LOCKED_OVER.app]
};
/** G-16's and G-17's sheets over a playlist: the page under them is G-13's pairs to compare. */
const LIST_UNDER: PairMask = { proto: ['#view'], app: ['.page', '[data-region="nowbar"]'] };
/** A worker's machine line without the prototype's OS hostname (DL-OWN-09), so it wraps as the app's does. On its
 *  own page (`at`), only that worker's line is there to edit. */
const NO_HOST = (sel: string, own = false): [string, string, string, string?][] =>
	['stage-gpu', 'kitchen-laptop', 'old-mini'].map((id) => [
		sel,
		`${id}.example.local · `,
		'',
		own ? `#worker/${id}` : undefined
	]);
/** The admin top bar's session line, masked on the lean admin pairs: lean draws a lock button with a tooltip (R5-96),
 *  shared chrome every admin page has, so it changes in #3548's last Admin PR, with the rest of Admin's pairs. */
const ADMIN_WHO = ['.top .who', '.top .who *'];
/** The title of a page under the Library / Processing switch (A-11, A-23), which the app's phone layout (under 60em)
 *  keeps for readers only. The prototype draws its tab bar only in that layout, at the same breakpoint. */
const SWITCH_TITLE = 'body:has(.tabbar) .phead #ph';
export const PAIR_MASKS: Record<string, PairMask> = {
	// Less text: a recap page has no "Swipe for more cards." under its rail (docs/FRONTEND.md G-34), where every
	// prototype recap page draws one (app.js recapPage), so the line goes from its layout.
	// G-19 §5: while you sing the pill shows alone, where the prototype keeps its tab bar under it (as Singing's, #3387).
	// Its bar names that state only in the open button's label ("You're singing", app.js nowbar; the bar isn't
	// `.playing` then), so only the finale's tabs go. No `:has()` inside `:has()`: CSS rejects it, and the drops share
	// one rule, so an invalid one would drop none.
	'G-34': {
		proto: [],
		app: [],
		protoDrop: [RECAP_SWIPE, `.nb:has(.open[aria-label*="You're singing"]) .nbnav`]
	},
	'S-04': { proto: [], app: [], protoDrop: [RECAP_SWIPE] },
	// H-09: the Room settings page under End the night's confirm is C-01's, whose own pairs compare it (as H-10's); at
	// the finale, where Sam is singing, the same G-19 §5 tabs go.
	'H-09': {
		proto: ['.scr > .crsplit'],
		app: ['.room[data-screen]'],
		protoDrop: [`.nb:has(.open[aria-label*="You're singing"]) .nbnav`]
	},
	// The pages under these two confirms differ by how the prototype opens them cold (no host for Stop being host;
	// Discover under Remove, where the app's opens over the line), and their own pairs compare them: the confirm is the pair.
	'C-23 Stop being host': { proto: ['.scr > .crsplit'], app: ['.room[data-screen]'] },
	// Wide, the app's cold `/line` opens its panel, so its card and line go on both sides once the prototype's is open too.
	'H-07 Confirm': {
		proto: ['.scr > :not(.nb)', '#panel .dsec:not([data-sec="room"])'],
		app: ['.page', '[data-region="line"]', '[data-region="song-card"]']
	},
	// G-23, G-26: #3216's fixed slot sets the key's value at its start, so a step changes only the glyphs; the
	// prototype centres it. Under G-26's sheet, Singing's tag moves along the row for its search icon (G-24's).
	// Copy (#4656): moving your turn back one is Wait a turn everywhere, as the prototype's open duet already says.
	// Both: the guide's ⋯ fine level (#5489, DL-BLD-201) is newer than the prototype; the three chips fill the row without it.
	'G-23': {
		proto: ['.deck .stepper .v'],
		app: ['[data-turn-screen="deck"] [role="group"] > p[aria-live]'],
		appDrop: ['[data-act="guide-more"]'],
		protoCopy: [['body:not(:has(.warnplate)) .textrow .lnk[data-act="later"]', 'Let someone go first', 'Wait a turn']]
	},
	// Copy (#4657): at the doors the warm-up card says to pick one, so the mic-free hero has no line under it.
	'T-02': {
		proto: [],
		app: [],
		protoDrop: ['html[data-phase="warmup"] .lb .l:has(> .t-sign [data-t="The mic is free"]) > p.t-name.t-sec']
	},
	'G-26': {
		proto: ['.sheet .stepper .v', '.top > .tag'],
		app: ['[data-region="sound-sheet"] [role="group"] > p[aria-live]', '[data-region="turn-top"] .tag'],
		appDrop: ['[data-act="guide-more"]']
	},
	'G-05': MINE_AND_DISCOVER,
	'G-09': CRATE_TILE_COUNT,
	// #2881 (#4159): The room loves' See all heads with the room's history (songs sung here, by week, its top artists),
	// which the prototype predates; it leaves the app's layout, and the list under it compares as drawn.
	'G-07': { proto: [], app: [], appDrop: ['[data-region="room-history"]'] },
	// G-36 copy (docs/FRONTEND.md G-36): "How it works" and "The box's admin" (guest text never names the app or a
	// server, R8, AR-38), where the prototype says "How Encore works" and "Server admin". The version is the build's own
	// (`git describe`, #4134), not the prototype's "3.0 (prototype)": dropped from both layouts, since the longer one wraps
	// its row. The door's title is the row's label too ("The box's admin"). The door says each thing once (#4121): its
	// lock card is "For Ruth" with no "It needs the admin key." line, and its help asks for the admin link (#4130).
	'G-36': {
		proto: ['details.detr:first-child .tx > b', 'a.setr[data-go="admin"] .tx > b', '.sheet .sh h2'],
		app: [
			'[data-region="help-sections"] details:first-of-type .tx > b',
			'[data-row="admin"] .tx > b',
			'[data-region="admin-door"] .head .title'
		],
		protoCopy: [
			['.lockp h3', "For Ruth, the box's admin", 'For Ruth'],
			['details.how summary', "Where's my admin key?", "Where's my admin link?"]
		],
		protoDrop: ['.setcard > div.setr .val:not(.code)', '.lockp p.muted'],
		appDrop: ['[data-row="version"] .val']
	},
	// G-16 and G-17: the playlist under the sheet is G-13's, whose own pairs compare it; the sheet, portalled out of the
	// page, stays. G-16 copy: the need-prep row ends at "to get ready", where the lean prototype adds a full stop, so
	// that row leaves both layouts.
	'G-16': {
		...LIST_UNDER,
		protoDrop: ['.sumrows p:has(use[href="#i-cloud"])'],
		appDrop: ['[data-row="prep"]']
	},
	'G-17': LIST_UNDER,
	// S-06: the You page under the confirm is G-29's, whose own pairs compare it; the confirm and the shell stay. Not
	// a part: the sheet alone, at a fractional y, differs by its text's sub-pixel raster more than the whole page does.
	'S-06': { proto: ['.scr > .bd'], app: ['[data-screen="G-29"]'] },
	// G-10, G-11, G-14 and G-15 (last call is G-10's sheet; New playlist and Save open over Discover too): Discover under
	// the sheet's scrim is G-05's, whose own pairs compare it (its search bar and dock too); the sheet, portalled out of
	// the page, stays.
	...Object.fromEntries(
		['G-10', 'G-11', 'G-14', 'G-15'].map((s) => [s, { proto: ['#view'], app: ['.page', '[data-region="nowbar"]'] }])
	),
	// Last call with the song already saved (G-10's sheet, which G-15's last call pair is too): DL-BLD-80 (#3867) made
	// "Saved" a done state, secondary, so nothing on the sheet is primary; the prototype's is still primary at last
	// call (app.js `late ? 'btn-primary'`). The button is masked, its box kept.
	...Object.fromEntries(
		['G-10 Last call, might not make it', 'G-15 last call'].map((k) => [
			k,
			{
				proto: ['#view', '.sheet .sfoot [data-go^="save/"][aria-label]'],
				app: ['.page', '[data-region="nowbar"]', '.twin > button[aria-label]']
			}
		])
	),
	// H-10: the Room settings page under Feature a crate is C-01's and H-04's, whose own pairs compare it (the
	// prototype draws its settings pages in `.crsplit`, the area list beside the page). Its tiles' "N ready" counts the
	// songs ready now, as Discover's (#3926, #5806), so Belters and Duets read one less than app.js's readyCount.
	'H-10': {
		proto: ['.scr > .crsplit', '.btile[data-act="feature"] small'],
		app: ['.room[data-screen]', 'ul.tiles .caption']
	},
	// G-04 (G-04-AT-04): the prototype's password help is not shipped. Log in is off while a field is empty, with its
	// reason under it (§4, `join.login.needBoth`), where the prototype has no off state: the button masked, the reason
	// out of the layout. Use a reset code has no prototype part (kept from the old join, not in G-04's spec yet).
	'G-04': {
		proto: ['.sheet .sfoot .btn'],
		app: ['[data-screen="G-04"] [data-region="sheet-foot"] > button'],
		protoDrop: ['.sheet .field .help'],
		appDrop: ['[data-screen="G-04"] .lnk', '[data-screen="G-04"] [data-region="sheet-foot"] > span[id]']
	},
	// S-10-AT-04: the held rows, whose song the prototype's story picks (its stand-in when none is held, app.js:1635).
	// Copy (#4653): the title says the box can't make songs, so no plate says it again; the tag, the admin line and the
	// primary are shorter.
	'S-10': {
		proto: ['.librow'],
		app: ['[data-region="cantmake-held"] li'],
		protoDrop: ['.warnplate:has(+ .grp[aria-labelledby="hld"])'],
		protoCopy: [
			['.librow .tag.warn', 'Held: keeps its place', 'Keeps its place'],
			['.grp[aria-labelledby="hld"] + p.small', ' They can start it again.', ''],
			['[data-act="seeReady"]', 'See songs that are ready', 'Ready songs']
		]
	},
	// Copy (#4652): the Can't make tonight group says it once: no note in its head, no Can't make tag on its rows.
	'G-06': {
		proto: [],
		app: [],
		// The tag goes and its row keeps the empty `.tags`, as the prototype's ready rows have.
		protoDrop: ['.srow.cant .tags > *', '.grp:has(.srow.cant) > .grp-h small']
	},
	// The TV preview draws the live room (who's singing, who's next, the cheers); the prototype's is a fixed sample.
	// The sung words and the progress bar take the live singer's colour.
	// C-04's lyric lines: the TV's default is one line behind and two ahead (T-04's owner decision, #2558, D-44
	// `lines: '2'`); the prototype's is one and one, so the preview's lines are masked (the 16:9 frame keeps its box).
	// #3542's Help reading group has no prototype part, so it leaves the app's layout and the rest compares as drawn.
	'C-04': {
		proto: [...ROOM_AREAS.proto, '.tvwho', '.tvstick .tvlines'],
		app: [...ROOM_AREAS.app, '[data-region="tv-preview"] :is(.who, .lines)'],
		appDrop: ['[data-region="lyrics-reading"]']
	},
	// The split view's area list is C-01's to compare, as C-02's to C-04's.
	'C-10': ROOM_AREAS,
	'C-11': ROOM_AREAS,
	'C-13': ROOM_AREAS,
	'C-14': ROOM_AREAS,
	// Copy (#4654): Take host is the quiet-phone rule alone; the prototype's lead line and Hand it over row go, as Host
	// controls shows the locks and Hand it over.
	'C-22': {
		...ROOM_AREAS,
		protoDrop: ['[data-scroll="sb-th"] > p.muted:not(.small)', '[data-scroll="sb-th"] > .sumrows'],
		protoCopy: [
			[
				'[data-scroll="sb-th"] > p.small',
				'If your phone goes quiet for 5 min, your locks turn off and anyone can change things.',
				'Locks lift if your phone is quiet for 5 min.'
			]
		]
	},
	'C-23': ROOM_AREAS,
	'C-06': {
		proto: [...ROOM_AREAS.proto, '.tvwho', '.tvnext', '.tvcheer', '.tvprog', '.tvstick .sg'],
		app: [
			...ROOM_AREAS.app,
			'[data-region="tv-preview"] :is(.who, .sg)',
			'[data-pill="next"]',
			'[data-pill="cheers"]',
			'[data-pill="progress"]'
		]
	},
	// #3542's Between songs group and #5161's Wait for an answer row have no prototype part, so they leave the app's
	// layout, as C-04's Help reading.
	'C-02': { ...ROOM_AREAS, appDrop: TURNS_DROP },
	'C-12': ROOM_AREAS,
	'C-05': ROOM_AREAS,
	// Copy (#4655): the card's name is Late night, so its line ends "last one", not "next: Late night is the last one";
	// the phase cards have no caption under their names, as the icon and the name say it. Right now and the phase's
	// neon word are read, not shown, as the pressed card names the phase (#4788).
	'C-07': {
		...ROOM_AREAS,
		protoCopy: [['.phnow:has(b[data-t="Late night"]) small', 'next: Late night is the last one', 'last one']],
		protoDrop: ['.phb > small', '.phnow > .lab2', '.phnow > .neon']
	},
	// A screen's sheet (C-08) and Add a screen (C-09) are the sheet alone, as H-10's: the page under them is C-08's own
	// Default pair's to compare (the prototype opens Add a screen over the hub, the app over Screens).
	// Copy (#4655): the sheet has no subtitle and What it shows no helper, as its selected segment says what it shows.
	'C-08': {
		proto: [...ROOM_AREAS.proto, 'body:has(.sheet) .scr > *'],
		app: [...ROOM_AREAS.app, 'body:has([data-region="sheet"], [role="dialog"]) .room[data-screen]'],
		protoDrop: ['.sheet:has([data-scroll="sb-scr1"]) .sh p.sub', '#sr-scr-shows-h']
	},
	// The QR is the live invite's URL, the prototype's a fixed sample, so the codes differ; the plate keeps its box.
	// Copy (#4655): no "Scan this on the other TV or tablet." over it, as the QR and its caption say it.
	'C-09': {
		proto: ['body:has(.sheet) .scr > *', '.qrplate > svg'],
		app: ['body:has([data-region="sheet"], [role="dialog"]) .room[data-screen]', '.qrb .qr'],
		protoDrop: ['[data-scroll="sb-scr"] > p.muted']
	},
	// C-03 §5, §11: the test sound plays between songs, so mid-song its Play is off and says why; the prototype's is on.
	// The two Plays are masked, and the app's reason line leaves its layout, so the groups under the section line up.
	// The prototype's Song intro row leaves its layout too: the app has no such row, as nothing plays it (#3564).
	'C-03': {
		proto: [...ROOM_AREAS.proto, 'section[aria-labelledby="sndt"] [data-act="sndPlay"]'],
		app: [...ROOM_AREAS.app, '[data-region="sound-test"] [data-act="play"]'],
		appDrop: ['[data-region="sound-test"] [data-act="play"] + span'],
		protoDrop: ['.setr:has(#sr-cr-intro)']
	},
	// G-21: Mine's ⋯ has Surprise song (#1463) and Everyone sings (D-12 `forRoom`), which the prototype predates: out of
	// the layout. Copy (#4656): Swap song, and Wait a turn as everywhere else.
	'G-21': {
		...MINE_AND_DISCOVER,
		protoCopy: [
			...MINE_AND_DISCOVER.protoCopy!,
			['[role="menuitem"][data-act="pswap"]', 'Swap for another song', 'Swap song'],
			['[role="menuitem"][data-act="later"]', 'Let others go first', 'Wait a turn']
		],
		appDrop: [
			...MINE_AND_DISCOVER.appDrop!,
			'[role="menu"] > [role="menuitem"]:is([data-act="surprise"], [data-act="for-room"])'
		]
	},
	// The place's glow: the prototype's is a copy of "3rd" at the number's size, with no superscript, so it wraps under
	// the number in the number's box; the app's glows behind the number.
	'G-22': {
		proto: ['.place .n3 .neon::before'],
		app: ['[data-region="turn-place"] .num::before'],
		// Copy: the app names people by first name (rows, the Now pill); "packed" gives two of them surnames. Keyed by
		// their singer slots (7, 10), which only "packed" draws, so the other states have no part to swap.
		protoCopy: [
			['.qi .who i[style*="singer-7)"] + .n, .nowbar:has([style*="singer-7)"]) .l1', ' Kowalczyk', ''],
			['.qi .who i[style*="singer-10)"] + .n, .nowbar:has([style*="singer-10)"]) .l1', ' Okonkwo', '']
		]
	},
	// Copy: "so Ruth, the box's admin, fixes it" closes the aside with a comma the prototype drops. Less text beats the
	// prototype: the split view's areas and the hub's Host row carry no hint line (AREA_HINTS). H-03's
	// first-run page is also C-01's.
	'H-03': { proto: ['.boxjob'], app: ['[data-region="checks"] .why'], protoDrop: [AREA_HINTS], protoCopy: CHECK_NAMES },
	'H-05': H05,
	'H-05 Room sheet: no host / host / other host': roomOver(H05),
	'H-06': { proto: ROOM_AREAS.proto, app: ROOM_AREAS.app },
	// Jo's row sheet (#4819): its buttons are H-07 §4's (Play next secondary, Remove from line danger, Remove from room
	// quiet, no icons), where the prototype's are ghost buttons with icons and red words, so the two stacks differ in
	// height too; and a disabled Play next says why under it (C-BTN-02, "It's already next."), a line the prototype
	// predates. Both stacks come out, with the prototype's empty note (§5 "no note", lean). The head, chips and place
	// compare.
	'H-07 Deep-link sheet': {
		proto: [],
		app: [],
		protoDrop: ['.sheet .hacts', '.sheet .hacts + p.small.muted:empty'],
		appDrop: ['[data-region="row-sheet"] .acts']
	},
	'C-01': { proto: ['.boxjob'], app: ['[data-region="checks"] .why'], protoDrop: [AREA_HINTS], protoCopy: CHECK_NAMES },
	// Less text beats the prototype: no hint lines in the areas, and in the split view the page title already reads
	// Ready for tonight, so the list's own heading is for screen readers.
	'H-04': {
		proto: ['.grp:has(#chkh) > .lbl'],
		app: ['[data-region="checks"] > .lbl'],
		protoDrop: [AREA_HINTS],
		protoCopy: CHECK_NAMES
	},
	// G-02: Back shows only when this phone came from another page of the app (§3), and a pair loads the page
	// directly. The code is C5's six boxes with no visible label (less text: the heading says Room code), not the
	// prototype's one field, label and prototype note.
	'G-02': {
		proto: ['.bd > .top > .ibtn', '.bd > .field'],
		app: ['[data-region="code-form"]']
	},
	// A-04: the key form's note is the prototype-only "Prototype key: …" (§8: MUST NOT ship), so it goes; the guest
	// panel's names the admin, and the parity box has no admin login (Ruth's is the prototype's).
	'A-04': {
		proto: ['.door .card > p.note'],
		app: ['[data-region="admin-sign-in"] > p.note'],
		protoDrop: ['.door .card > p.note:has(> code)']
	},
	'A-05': {
		proto: [...ADMIN_WHO],
		app: [...ADMIN_WHO]
	},
	// Copy: the sub is the platform alone; the prototype's leads with the OS hostname, which is never sent (DL-OWN-09),
	// so it drops it and wraps the same. And each last job's line ends with its time, and the offline banner's "Offline since" its clock, both on the
	// box's clock (A-23's).
	'A-08': {
		proto: ['.phead > p', '[aria-labelledby="lj"] .tx > small', '.banner.warn b', ...ADMIN_WHO],
		app: ['.phead > p.sub', '[aria-labelledby="w-jobs"] .tx > small', '.banner b', ...ADMIN_WHO],
		protoCopy: [
			...NO_HOST('.phead > p', true),
			// A model is named as the worker catalogue names it (separators.ts), as A-09's.
			['#s-stemsModel option', 'Roformer bs-1297', 'BS-RoFormer']
		]
	},
	// A-10 is the sheet alone: the A-08 page under it is A-08's own pairs' (its known differences: pairs.spec's A10_SHEET).
	'A-10': {
		proto: ['#top', '#top *', '#layout', '#layout *', '#dock', '#dock *'],
		app: ['[data-region="admin-shell"]', '[data-region="admin-shell"] *']
	},
	// G-24 §2: the countdown digit, the singing timer, progress fill, lyric lines and the cheers line. The fill's
	// whole bar is masked, so both boxes are one size whatever the clock.
	'G-24': {
		proto: [
			'#cd',
			'#sgT',
			'.prog:has(#sgProg)',
			'#lyCur',
			'#lyNxt',
			'#sgCh',
			// The search icon after the tag (#2966; the prototype has none) moves the tag along the row.
			'.top > .tag',
			// Partner not ready has no bloom (FRONTEND G-24); the prototype keeps You're up's.
			'.bloom:has(+ .bd .warnplate)'
		],
		app: [
			'[data-mask="count"]',
			'[data-mask="time"]',
			'[data-mask="progress"]',
			'[data-mask="lyric"]',
			'[data-region="turn-cheers"]',
			'[data-region="turn-top"] .tag'
		],
		// Singing is full screen, with no Now bar (G-18 R10); the prototype docks its singer row, which wide takes
		// its own height off the page the column centres in.
		protoDrop: ['.nb.solo']
	},
	// The dock's own screens: Singing is full screen, with no Now bar (G-18 R10), so neither side draws a pill or a tab
	// bar there; the prototype docks its singer row (`.nb.solo`, app.js:620's `notabs`, drawn only while you sing).
	'G-18': { proto: [], app: [], protoDrop: ['.nb.solo'] },
	// #4079 (#4101): the empty panel's now card says the bar's own words, "Nobody's singing", with no "Be first.": Find
	// a song says it. The prototype's says "Nothing's on yet" over "Be first.".
	'G-18 Nobody singing, empty': {
		proto: [],
		app: [],
		protoDrop: ['.nb.solo', '#ds-now + p.muted'],
		protoCopy: [['#ds-now', "Nothing's on yet", "Nobody's singing"]]
	},
	// DL-BLD-82 (#3869): no invites is the sheet's title alone; the prototype's body repeats it ("No invites").
	'G-28 No invites': { proto: [], app: [], protoDrop: ['[data-scroll="sb-inv"]'] },
	'G-19': { proto: [], app: [], protoDrop: ['.nb.solo'] },
	// #5806: at 320 the pill's line 1 is cut where it runs out ("Theo · Mr Bright…"); the prototype's one-line clamp
	// cuts at its last space ("Theo · Mr…") and leaves the line's end empty. The line is masked, its box kept, on the
	// pairs where the title runs past 320.
	...Object.fromEntries(
		[
			'G-13 gone',
			'G-18 Browsing, a song plays',
			'G-18 In line, 3rd',
			'G-19 Discover current',
			'G-19 Playlists current',
			'G-19 Playlists current 2',
			'G-19 You current (also Room settings pages)',
			'G-19 You current (also Room settings pages) 2',
			'G-19 You current (also Room settings pages) 3',
			'G-27 Pill Clap',
			'G-33 Default (3 nights, switch on)'
		].map((k) => [
			k,
			{
				proto: ['.nowbar .tx > .l1'],
				app: ['[data-region="nowbar"] .l1'],
				...(/^G-1[89] /.test(k) && { protoDrop: ['.nb.solo'] })
			}
		])
	),
	'A-07': {
		// Copy: the empty state's ENCORE_CORE_URL, the box's own address: the app's comes from its join URL (wss on the
		// fixture's https box), the prototype's is its Wi-Fi address. It takes the app's, so the line wraps the same.
		proto: ['p.note > code:first-of-type', ...ADMIN_WHO],
		app: ['p.note > code:first-of-type', ...ADMIN_WHO],
		protoCopy: [
			[
				'p.note > code:first-of-type',
				'ws://192.168.1.20:3000/ws?role=worker',
				'wss://encore.example.local/ws?role=worker'
			]
		]
	},
	// Copy: a model is named as the worker catalogue names it (separators.ts), in the one state that names it.
	// Masked: the glance's Failed today count, which the prototype draws from its random attempts (admin-data.js).
	// Masked: a hidden warning's line, which names the room as each side's seed does and the time by each side's clock
	// (the app's fixture is hidden 9 min before now, the prototype's before its fixed 22:05).
	'A-06': {
		proto: ['.setr[href="#metrics/fails"] .status', '[aria-labelledby="hid"] .setr small', ...ADMIN_WHO],
		app: ['.glance a[href*="#fails"] .tag', '.hid .item small', ...ADMIN_WHO],
		protoCopy: [
			['.ck .bd > p', 'Roformer bs-1297', 'BS-RoFormer', 'dev=missing'],
			// The pill names the missing worker, where the prototype's counts it as one to check.
			['.spill .tx > b', '1 to check', 'No worker connected', 'dev=first']
		],
		// #4082: on a first run the app has no helper note, and no Needs you when its one row would repeat step 1.
		protoDrop: ['[aria-labelledby="fr"] > p.note', '[aria-labelledby="fr"] ~ [aria-labelledby="needs"]']
	},
	// A-11. Masked: each song's art colour (the prototype's own per-song `--c`; the app's art reads the song's cover);
	// a report's kind, in the phone's own words (the report sheet's), and its age, on each side's clock. The songs are
	// in the app's title order on both sides.
	'A-11': {
		proto: ['.list .item .art', '.list .item span.tx > b', '.list .item .inrow small', ...ADMIN_WHO],
		app: [
			'[data-region="library"] .art',
			'[data-region="reports"] .art',
			'[data-region="reports"] .tx > b',
			'[data-region="reports"] .who small',
			...ADMIN_WHO
		],
		protoSort: [['.list:has(> .item > a.tx)', 'a.tx > b', '#library']],
		// Banned songs (A-26), which the prototype predates, as the nav's (ADMIN_NAV).
		appDrop: ['[data-region="admin-page"] header a[href$="/admin/banned-songs"]'],
		// #4202 (#4203): the Library / Processing switch above names the page, so its h1 is for readers only.
		protoDrop: [SWITCH_TITLE]
	},
	// A-12. A re-make row's helper is masked: on a box with no worker online the app's says why it waits (the fixture
	// door names the prototype's two).
	'A-12': {
		// And the head's sub, whose model is named as the worker catalogue names it (separators.ts: HT-Demucs, not
		// "Demucs htdemucs"); hidden, so its wrap still counts.
		proto: ['.phead > p', ...ADMIN_WHO],
		// Make it again is the right column's first group.
		app: ['.cols > .sect:last-child > :first-child small[id$="-h"]', '.phead > p.sub', ...ADMIN_WHO]
	},
	// A-09: a setting's "N of M workers use this", which counts the box's workers (the parity core has none). And a
	// phone's model row: C13's select row (SettingsRow) ends in its value, as every phone Settings row does, where the
	// prototype's puts the value under the name.
	'A-09': {
		proto: ['.setr .tx > .chg', 'button.setr[data-pickm]', ...ADMIN_WHO],
		app: ['.cards .line', '.cards .phone', ...ADMIN_WHO],
		// Copy: a model is named as the worker catalogue names it (separators.ts), with no note: the slider's Faster and
		// Better already rank them (less text).
		protoCopy: [
			['#s-stemsModel option', 'Demucs htdemucs · Fast, good', 'HT-Demucs'],
			['.qs output, .setr .val', 'Demucs htdemucs', 'HT-Demucs'],
			['.setr .tx > small', 'Roformer bs-1297', 'BS-RoFormer'],
			// The workers that set their own value, which can equal this one (#3703): not "changed". Only a wide model row
			// counts them; the phone's model rows are buttons with no count.
			['.setr.stack:has(select) .tx > .chg', ' changed', ' set their own']
		]
	},
	// A-23: a failure's or a queue job's time, which reads the box's clock (fixture-metrics.ts ends the log at the box's
	// now, the prototype at its own; §10.10 masks live clock values). The whole line, not the app's <time>: the
	// prototype draws worker and clock as one text node.
	'A-23': {
		proto: ['.list .item .tx > small:not(.rule)', ...ADMIN_WHO],
		app: ['.list .tx > small:not(.rule)', ...ADMIN_WHO],
		// #4202 (#4203), as A-11's: the switch above names the page.
		protoDrop: [SWITCH_TITLE]
	},
	// A-24: the lean fail line ends "…kept their spot"; the prototype's adds the song they swapped to. And a run's start,
	// on the box's clock (A-23's).
	'A-24': {
		proto: ['.banner.no p:first-of-type', 'h2[id^="run"]'],
		app: ['[data-part="cant"] p:first-of-type', 'h2[id^="run-"]']
	},
	// A-13: Clear space is a danger confirm, which C13 draws without the prototype's chevron.
	// The app's copy sets a typographic apostrophe.
	'A-13': { proto: ['#clear .end'], app: [], protoCopy: [['#su', "What's", 'What’s']] },
	// A-14: the check's clock is the prototype's mock 22:05; the QR is a sample there, and its words under the less-text
	// ruling are the code alone (#3134). The join-address footnote went the same way; the Room code group is not in
	// the prototype (§10.6, R21). Each check's fix is masked with it.
	'A-14': {
		proto: ['.checks > .ck:first-child p', '.qrplate', '.qrplate *', '.card .inrow > div', '.ck .fx > *'],
		app: [
			'.checks > li:first-child .line',
			'.qr .plate',
			'.qr .plate *',
			'.qr .text',
			'[data-region="room-code"]',
			'.checks .actions > *'
		]
	},
	// A-16: the model names are the core's own registry labels ("BS-RoFormer", "HT-Demucs"), where the prototype has
	// its sample ones. Better copies takes the app's name; the re-make row's names the whole profile.
	'A-16': {
		proto: ['#bulk .tx > b'],
		app: ['.setgrp:has([aria-haspopup="dialog"]) .tx > b'],
		protoCopy: [['.setgrp:has([data-pt]) .val', 'Roformer bs-1297', 'BS-RoFormer']]
	},
	// G-32 (docs/FRONTEND.md G-32): a first password picks its username too, which the prototype's sheet has no field
	// for, and a password is 8 or more (PASSWORD_MIN), where the prototype says 6. The username field leaves the app's
	// layout, so the sheet is the prototype's height and its head lines up.
	'G-32': { proto: ['#pwH'], app: ['#pwH'], appDrop: ['[data-field="username"]'] },
	// Less text (#3685 review): the plate already says "Password set", so Change password shows no "Set" value.
	'G-31 has login': { proto: [], app: [], protoDrop: ['a[data-go="password"] .val'] },
	// The page under the sheet; both draw the can't-make plate (DL-OWN-20, #5415).
	"G-10 Can't make tonight": { proto: ['#view'], app: ['.page', '[data-region="nowbar"]'] },
	'C-24': C24,
	'C-24 Locked ⋯ items / Room sheet 2': roomOver(C24)
};

/** Masked in every admin pair, on top of the screen's own. A deliberate difference: the app's admin nav lists areas
 *  the prototype predates (Banned songs, TV extras), so its entries and their order differ on every admin screen. And
 *  ‹ Party is at the bar's far right on both widths (ADM-SH-04, #3875), where the prototype's phone bar draws it after
 *  the brand. */
export const ADMIN_MASKS = {
	proto: ['#nav', '#nav *', '.top > a.btn', '.top > a.btn *'],
	app: ['[data-region="admin-nav"]', '[data-region="admin-nav"] *', '.top > a.party', '.top > a.party *']
};

/** ADM-SH-05: the admin nav's own pair, the one place it is compared. Its rows that differ by ruling go from both
 *  sides: Banned songs (A-26) and TV extras (A-25), which the prototype predates, and Rooms, under People since A-19
 *  was built (#3097, as the More hub's People group) where the prototype keeps it under Later. */
export const ADMIN_NAV = {
	name: 'Admin nav',
	proto: '#nav',
	app: '[data-region="admin-nav"]',
	protoDrop: ['#nav a[href="#rooms"]'],
	appDrop: ['banned-songs', 'tv-extras', 'rooms'].map((r) => `[data-region="admin-nav"] a[href$="/admin/${r}"]`)
};

/** Why a pair's app side can't be compared yet, or null once its new screen serves (QA-01: skipped, not failed).
 *  Only a missing route or an old screen skips: any other error response throws, so a broken new screen fails. */
export async function appSkipReason(page: Page, url: string, screen?: string): Promise<string | null> {
	// S-04's `state=loading` streams a load that never settles, so the page never fires `load`: it is read once drawn.
	const held = new URL(url).searchParams.get('state')?.split(',').includes('loading');
	const res = await page.goto(url, held ? { waitUntil: 'commit' } : undefined);
	if (held) await page.locator('main').first().waitFor();
	// A 404 is S-03's own screen, and a phone pair's on purpose when it opens something that isn't there (the
	// prototype's `nobody` / `nope`, as C-11's Unknown); for any other pair it is a route not served yet.
	const path = new URL(url).pathname;
	const missing = !path.startsWith('/admin') && /\/(nobody|nope)$/.test(path);
	if (res?.status() === 404 && screen !== 'S-03' && !missing) return `app route 404: ${url}`;
	// Those 404s and S-02's asked-for 500 (`state=error`) are the screen under test, so they go on to the new-screen
	// check (on /tv the old page still draws, and the pair skips).
	const asked =
		(res?.status() === 404 && (screen === 'S-03' || missing)) ||
		(res?.status() === 500 && new URL(url).searchParams.get('state') === 'error');
	if (res && !res.ok() && !asked) throw new Error(`app route ${url} answered ${res.status()}`);
	// A TV screen is drawn once its scene (TvApp's `main.scene`) has rendered over the socket. Every other route is the
	// new design (no old screen is left, ENC-CLN-004), so it never skips as an old one.
	if (screen?.startsWith('T-')) {
		const tv = page.locator('main.scene[data-screen]');
		const drawn = await tv.waitFor({ timeout: 10_000 }).then(
			() => true,
			() => false
		);
		return drawn ? null : `not the new screen yet: ${url}`;
	}
	return null;
}

export interface CssSource {
	path: string;
	css: string;
}

export interface AppFonts {
	/** Every `@font-face` rule the app ships, with its font files inlined as data: URLs. */
	faces: string;
	sign: string;
	body: string;
}

const FONT_MIME: Record<string, string> = {
	'.woff2': 'font/woff2',
	'.woff': 'font/woff',
	'.ttf': 'font/ttf',
	'.otf': 'font/otf'
};

/** The app's CSS: its copied tokens first, then everything under src/, so the app's own declarations win. */
export function appCssSources(root = coreRoot): CssSource[] {
	const src = join(root, 'src');
	const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
		.filter((f) => f.endsWith('.css'))
		.sort()
		.map((f) => join(src, f));
	const tokens = join(root, 'design', 'tokens', 'tokens.css');
	return [...(existsSync(tokens) ? [tokens] : []), ...files].map((path) => ({ path, css: readFileSync(path, 'utf8') }));
}

const uncomment = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

function lastValue(sources: CssSource[], re: RegExp): string | undefined {
	let found: string | undefined;
	for (const { css } of sources) for (const m of uncomment(css).matchAll(re)) found = m[1].trim();
	return found;
}

/** Fonts are inlined so the prototype's origin needs no CORS from the app's. A missing file throws. */
function inlineUrls(face: string, cssPath: string, staticDir: string): string {
	return face.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (whole, _q, ref: string) => {
		if (/^(data:|https?:)/.test(ref)) return whole;
		const file = ref.startsWith('/') ? join(staticDir, ref) : resolve(dirname(cssPath), ref.split(/[?#]/)[0]);
		const mime = FONT_MIME[extname(file)] ?? 'application/octet-stream';
		return `url("data:${mime};base64,${readFileSync(file).toString('base64')}")`;
	});
}

export function fontsFromCss(sources: CssSource[], staticDir = join(coreRoot, 'static')): AppFonts {
	// `block`, not the app's `optional`: a face injected after first paint would otherwise never be used, and the
	// comparison would be against the fallback.
	const faces = sources.flatMap(({ path, css }) =>
		[...uncomment(css).matchAll(/@font-face\s*\{[^}]*\}/g)].map((m) =>
			inlineUrls(m[0], path, staticDir).replace(/font-display\s*:\s*optional/g, 'font-display: block')
		)
	);
	// shortcut: until the app declares --enc-font-family-* (phase 2), both roles take the app's body stack.
	const bodyStack = lastValue(sources, /(?:^|[}\s])body\s*\{[^}]*?font-family\s*:\s*([^;}]+)/g);
	const sign = lastValue(sources, /--enc-font-family-sign\s*:\s*([^;}]+)/g) ?? bodyStack;
	const body = lastValue(sources, /--enc-font-family-body\s*:\s*([^;}]+)/g) ?? bodyStack;
	if (!sign || !body) throw new Error('the app declares no font family to give the prototype');
	return { faces: faces.join('\n'), sign, body };
}

export const appFonts = (): AppFonts => fontsFromCss(appCssSources());

/** QA-03: the prototype draws in the app's typefaces, so a diff is layout, not font. */
export async function injectAppFonts(page: Page, fonts: AppFonts = appFonts()): Promise<void> {
	await page.addStyleTag({
		content: `${fonts.faces}\n:root{--enc-font-family-sign:${fonts.sign} !important;--enc-font-family-body:${fonts.body} !important}`
	});
	// Chrome keeps a `ch` it resolved on the fallback (the prototype's 65ch measure, 650px not 715px) after the faces
	// load. A custom property nothing reads, set on the root, restyles every element (it inherits), so each length
	// resolves again on the face (nudging the root's font size instead can leave em-based queries unsettled).
	// Each face is loaded by name rather than through `document.fonts.ready`, which Chrome settles from a layout pass: on
	// S-04's loading state (#5432) that wait ran out the 120 s test timeout on a busy runner, and passed on retry.
	await page.evaluate(async () => {
		await Promise.all([...document.fonts].map((face) => face.load().catch(() => null)));
		document.documentElement.style.setProperty('--parity-fonts-in', '1');
		void document.documentElement.offsetWidth;
	});
}

/** The drawer part a prototype URL opens at that scrolls to your row (`#now/line`, `#now/songs`), or null. */
export function protoDrawerPart(url: string): 'line' | 'songs' | null {
	const m = /#now\/(line|songs)$/.exec(url);
	return m ? (m[1] as 'line' | 'songs') : null;
}

/** The prototype scrolls its drawer to your row as it opens (app.js `scrollPart`), measured in its own fonts and its
 *  device frame. Once the app's fonts are in and the frame is gone, rows above yours can wrap differently (at 320 px)
 *  and the body is another height, so that same scroll runs again, on the drawer and the side panel. */
export async function rescrollProtoDrawer(page: Page): Promise<void> {
	if (!protoDrawerPart(page.url())) return;
	await page.evaluate(() => {
		for (const db of document.querySelectorAll<HTMLElement>('.layer .dbody, #panel .dbody')) {
			const r = db.querySelector<HTMLElement>('.dline .qi.mine') ?? db.querySelector<HTMLElement>('.dline');
			if (!r) continue;
			db.scrollTop = 0;
			const top = r.getBoundingClientRect().top - db.getBoundingClientRect().top;
			if (top + r.offsetHeight > db.clientHeight - r.offsetHeight)
				db.scrollTop = Math.max(0, top - db.clientHeight / 2);
		}
	});
}

/** The prototypes' own scaffolding: the Dev toggle and panel on every surface, and the client's device frame,
 *  status bar and side notes. Admin reuses `.page` and `.sbar` as content, so the frame rules key on `figure.device`. */
export const DEV_CHROME_CSS = `
.devt,.devp{display:none!important}
.page:has(>figure.device)>.side,figure.device .sbar{display:none!important}
.page:has(>figure.device){display:block!important;max-width:none!important;margin:0!important;padding:0!important}
figure.device{padding:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;background:transparent!important}
figure.device>.screen{width:100%!important;height:100vh!important;border-radius:0!important}
`;

/** QA-04: hide the Dev chrome before a visual comparison. */
export async function hideDevChrome(page: Page): Promise<void> {
	await page.addStyleTag({ content: DEV_CHROME_CSS });
}

/** Below 64em the app's sheet is BottomSheet, `position: fixed`, which Chromium paints in its own layer; the
 *  prototype's sits in the page and is painted with it. The same boxes then land on pixels differently (a row's text,
 *  a border, a ring), so the prototype's sheet takes a layer too. From 64em both are centred dialogs. */
export async function layerProtoSheet(page: Page): Promise<void> {
	await page.addStyleTag({ content: '@media (width < 64em){.layer .sheet{will-change:transform}}' });
}

/** DL-BLD-75 (#3738) rules out the prototype's `.sheet.half{min-height:50%}`: a half sheet fits its content, up to
 *  90 % of the viewport. The rule applies to every prototype half sheet, so each pair compares the sheet the ruling
 *  draws. */
export async function ruleProtoHalfSheet(page: Page): Promise<void> {
	await page.addStyleTag({ content: '.sheet.half{min-height:0!important;max-height:90%!important}' });
}

/** DL-BLD-88 (#4340): at 360 px and narrower phone page titles keep the sign face's own spacing, since -0.02em closes
 *  "rn" into "m" there (phone.css). The prototype's are `.top h2` and the join and welcome-back h1s (#4462); sheet
 *  titles and the big moment headings keep it. */
const PROTO_PAGE_TITLES = '.top h2,.scr[data-id="join-name"] h1,.scr[data-id="join-back"] h1';
export async function ruleProtoTitleTracking(page: Page): Promise<void> {
	await page.addStyleTag({
		content: `@media (width <= 22.5em){:is(${PROTO_PAGE_TITLES}){letter-spacing:normal!important}}`
	});
}
