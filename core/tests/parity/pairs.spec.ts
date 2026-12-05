// ENC-FND-007: every pair in pairs.ts, prototype side (QA-04, QA-05) and app side once its new screen exists.
import { test as base, expect, type Page, type TestInfo } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCore, type Core } from '../playwright/world/core';
import {
	APP_TV_VIEWPORT,
	SCREEN_MAX_DIFF,
	SONG_CARD_MAX_DIFF,
	VIEWPORTS,
	appSkipReason,
	hideDevChrome,
	injectAppFonts,
	type Pair
} from './harness';
import { PAIRS } from './pairs';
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

const PROTO = `http://127.0.0.1:${process.env.ENCORE_PARITY_PORT}`;

/** A core on a fresh media dir, stopped and cleaned with the worker. */
const coreFixture = (
	env?: Record<string, string>
): [(args: object, use: (c: Core) => Promise<void>) => Promise<void>, { scope: 'worker' }] => [
	// Playwright requires a destructured first argument, even when the fixture takes none.
	// eslint-disable-next-line no-empty-pattern
	async ({}, use) => {
		const mediaDir = mkdtempSync(join(tmpdir(), 'enc-parity-media-'));
		const core = await startCore({ mediaDir, env });
		await use(core);
		await core.stop();
		rmSync(mediaDir, { recursive: true, force: true });
	},
	{ scope: 'worker' }
];

/** One core per worker, booted only when a test reaches the app side. The TV's pairs get their own, previewed with
 *  the fixture door on (QA-02), so the new TV serves at `?ui=next` while the phone pairs' core stays as it was. */
const test = base.extend<object, { core: Core; tvCore: Core }>({
	core: coreFixture(),
	tvCore: coreFixture({ ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' })
});

/** The TV's app route as served: with no `at`, the prototype's own moment (party.js `at()` falls back to theo), so
 *  both sides show the same night. shortcut: the new TV is `/tv?ui=next` until its switch PR (PH-01); drop that then. */
function tvRoute(app: string): string {
	const url = new URL(app, 'http://x');
	if (!url.searchParams.has('at')) url.searchParams.set('at', 'theo');
	return `/tv?ui=next&${url.searchParams}`;
}

/** Opens the prototype side ready to compare and returns its page and console errors. */
async function openProto(page: Page, pair: Pair, vp: keyof typeof VIEWPORTS): Promise<string[]> {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
	await page.setViewportSize(VIEWPORTS[vp]);
	await page.goto(`${PROTO}/${pair.proto}`);
	await injectAppFonts(page);
	if (pair.mode === 'visual') await hideDevChrome(page);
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

/** Pairs that differ today, each with the issue that owns the fix: expected to fail (`test.fail`), so a fix that
 *  makes one pass fails the run until its line goes. */
const TV_KNOWN: Record<string, string> = {
	'T-03 Duet 2': '#2875 no Then at a crowd duet',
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
	'T-05 Getting ready': "#2889 the song being made is party.js's failing one",
	'T-05 It failed': '#2889',
	'T-05 Crowd': '#2889'
};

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

for (const pair of PAIRS) {
	for (const vp of pair.viewports) {
		const title = `${pair.screen} ${pair.name} @${vp}`;
		// QA-07: both tests of this pair share one report section.
		const { screen, name, mode, proto: protoRoute, app } = pair;
		const reportLabel = { screen, name, viewport: vp, mode, proto: protoRoute, app };

		test(`proto ${title}`, async ({ page }, info) => {
			labelPair(info, reportLabel);
			test.skip(!pair.proto, 'no prototype pair (05 §4.6)');
			expect(await openProto(page, pair, vp)).toEqual([]);
		});

		const tv = pair.screen.startsWith('T-');
		const appSide = async (page: Page, core: Core, info: TestInfo) => {
			labelPair(info, reportLabel);
			test.skip(!pair.app, 'no app route for this prototype state in 01 §2');
			// Marked before either side loads, so a known difference that fails early (a route, a state) is still known.
			const known = tv ? TV_KNOWN[`${pair.screen} ${pair.name}`] : undefined;
			test.fail(!!known, `known difference: ${known}`);
			await page.setViewportSize(tv ? APP_TV_VIEWPORT : VIEWPORTS[vp]);
			// The TV's sound has had its press, so T-07 never stands in for the screen under test (world/tv-room.ts).
			if (tv && pair.screen !== 'T-07') await page.addInitScript(soundOn);
			const skip = await appSkipReason(page, core.baseURL + (tv ? tvRoute(pair.app!) : pair.app), pair.screen);
			test.skip(skip !== null, skip ?? '');
			if (!pair.proto) return;

			const proto = await page.context().newPage();
			expect(await openProto(proto, pair, vp)).toEqual([]);
			if (pair.mode === 'visual') {
				// The prototype's screenshot, taken in this run, is the expected file (QA-04).
				const base = `${pair.screen}-${pair.name.replace(/\W+/g, '-')}-${vp}`;
				const match = (name: string, expected: Buffer, actual: Buffer, max: number) =>
					matchShot(info, name, expected, actual, max);
				const mask = (pair.mask ?? []).map((s) => page.locator(s));
				const [protoShot, appShot] = [await proto.screenshot(), await page.screenshot({ mask })];
				await attachShots(info, protoShot, appShot);
				match(`${base}.png`, protoShot, appShot, SCREEN_MAX_DIFF);
				// DL-BLD-10: song cards card by card, in order (the prototype's `.songcard`, the app's `[data-song-card]`).
				const protoCards = proto.locator('.songcard:not(.ghost)');
				const appCards = page.locator('[data-song-card]');
				expect(await appCards.count()).toBe(await protoCards.count());
				for (let i = 0; i < (await appCards.count()); i++)
					match(
						`${base}-card${i}.png`,
						await protoCards.nth(i).screenshot(),
						await appCards.nth(i).screenshot(),
						SONG_CARD_MAX_DIFF
					);
			} else if (tv && TV_SCREEN_MAPS[pair.screen]) {
				// T-05, T-08, T-09: the same words on both sides, read field by field (tv-semantic-screens.ts).
				const map = TV_SCREEN_MAPS[pair.screen]!;
				const want = await readScreen(proto, pair.screen, map.proto);
				const got = await settledScreen(page, pair.screen, map.app);
				await attachSemantic(info, want, got);
				// A map whose selectors find nothing on the prototype would pass empty against empty. (A field may be
				// null on its own: T-09 has no sign at peak.)
				expect(
					Object.values(want).some((v) => (Array.isArray(v) ? v.length : v !== null)),
					`the prototype side read nothing: ${JSON.stringify(want)}`
				).toBe(true);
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
		if (tv) test(`app ${title}`, ({ page, tvCore }, info) => appSide(page, tvCore, info));
		else test(`app ${title}`, ({ page, core }, info) => appSide(page, core, info));
	}
}
