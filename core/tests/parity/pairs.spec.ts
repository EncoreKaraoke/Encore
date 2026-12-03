// ENC-FND-007: every pair in pairs.ts, prototype side (QA-04, QA-05) and app side once its new screen exists.
import { test as base, expect, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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

const PROTO = `http://127.0.0.1:${process.env.ENCORE_PARITY_PORT}`;

/** One core per worker, booted only when a test reaches the app side. */
const test = base.extend<object, { core: Core }>({
	core: [
		// Playwright requires a destructured first argument, even when the fixture takes none.
		// eslint-disable-next-line no-empty-pattern
		async ({}, use) => {
			const mediaDir = mkdtempSync(join(tmpdir(), 'enc-parity-media-'));
			const core = await startCore({ mediaDir });
			await use(core);
			await core.stop();
			rmSync(mediaDir, { recursive: true, force: true });
		},
		{ scope: 'worker' }
	]
});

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

		test(`app ${title}`, async ({ page, core }, info) => {
			labelPair(info, reportLabel);
			test.skip(!pair.app, 'no app route for this prototype state in 01 §2');
			await page.setViewportSize(pair.screen.startsWith('T-') ? APP_TV_VIEWPORT : VIEWPORTS[vp]);
			const skip = await appSkipReason(page, core.baseURL + pair.app);
			test.skip(skip !== null, skip ?? '');
			if (!pair.proto) return;

			const proto = await page.context().newPage();
			expect(await openProto(proto, pair, vp)).toEqual([]);
			if (pair.mode === 'visual') {
				// The prototype's screenshot, taken in this run, is the expected file (QA-04).
				const base = `${pair.screen}-${pair.name.replace(/\W+/g, '-')}-${vp}`;
				const match = (name: string, expected: Buffer, actual: Buffer, maxDiffPixelRatio: number) => {
					const path = info.snapshotPath(name);
					mkdirSync(dirname(path), { recursive: true });
					writeFileSync(path, expected);
					expect(actual).toMatchSnapshot(name, { maxDiffPixelRatio, threshold: 0.1 });
				};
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
			} else {
				const map = PROTO_REGIONS[pair.screen];
				expect(map, `no prototype region map for ${pair.screen}`).toBeTruthy();
				const appSel = Object.fromEntries(Object.keys(map).map((r) => [r, `[data-region="${r}"]`]));
				const [protoSnap, appSnap] = [await regionText(proto, map), await regionText(page, appSel)];
				await attachSemantic(info, protoSnap, appSnap);
				expect(appSnap).toEqual(protoSnap);
			}
		});
	}
}
