// CLAIM 9 cold loads in budget, 11 CLS 0 on loads, 12 no flash on loads, 13 gzipped CSS/JS per route.
// Method: docs/E2E.md#speed-gate.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Browser, BrowserContext, Cookie } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { repoRoot } from '../../world/core';
import { BUDGETS_ON } from '../../world/budgets';
import { best, flashes, instrumentScript, readState, report, throttle } from './speed-measure';

// The TV row times the new TV (`/tv?ui=next`, served only with the preview on until the switch).
test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const PHONE = { width: 390, height: 844 };
const TV = { width: 1920, height: 1080 };

interface LoadRow {
	name: string;
	url: (w: World) => string;
	ready: string;
	viewport: { width: number; height: number };
	cpu: number;
	budgetMs: number;
	reps: number;
	cookies?: 'tv' | 'joined';
	/** This row's CLAIM 12 is gated in its own test, named for the issue that fixed it, so a regression says which. */
	flashGate?: string;
}

const ROWS: LoadRow[] = [
	// The join since ENC-JOIN-090: G-02's code boxes at `/join`, G-01's name field at the QR's `/join/CODE` (D-33).
	{
		name: 'open /join cold, code box ready',
		url: () => '/join',
		ready: SEL.codeBoxes,
		viewport: PHONE,
		cpu: 1,
		budgetMs: 1000,
		reps: 5
	},
	{
		name: 'open /join cold, code box ready, CPU 4x',
		url: () => '/join',
		ready: SEL.codeBoxes,
		viewport: PHONE,
		cpu: 4,
		budgetMs: 1000,
		reps: 3
	},
	{
		name: 'open the QR (/join/CODE) cold, name field ready',
		url: (w) => `/join/${w.code}`,
		ready: SEL.nameInput,
		viewport: PHONE,
		cpu: 1,
		budgetMs: 1000,
		reps: 5,
		flashGate: 'no Finding flash on the QR link, #1089'
	},
	{
		name: 'open the QR (/join/CODE) cold, name field ready, CPU 4x',
		url: (w) => `/join/${w.code}`,
		ready: SEL.nameInput,
		viewport: PHONE,
		cpu: 4,
		budgetMs: 1000,
		reps: 3,
		flashGate: 'gated on the 1x row, #1089'
	},
	{
		// The new TV: its room code (T-01's, or T-02's corner) is painted from the server load.
		name: 'TV /tv cold, room code ready',
		url: () => '/tv?ui=next',
		ready: '[data-tv-code]',
		viewport: TV,
		cpu: 1,
		budgetMs: 1000,
		reps: 5,
		cookies: 'tv'
	},
	{
		// `/` is G-05 Discover: its Sing box is the door to /search (C5), a link that looks like the field.
		name: 'a joined phone opens /, Sing door ready',
		url: () => '/',
		ready: SEL.searchDoor,
		viewport: PHONE,
		cpu: 1,
		budgetMs: 500,
		reps: 5,
		cookies: 'joined'
	}
	// The cold /queue row (#1090) went with /queue (the old dock's removal); a cold /line is probe/now-bar.spec.ts's
	// "G-18-AT-04: a cold /line opens the drawer at the line".
];

/** Stamps, from document start, the frame at which `sel` is visible (and not disabled). */
function readyStamp(sel: string) {
	const w = window as unknown as { __readyAt?: number };
	const tick = () => {
		const up = [...document.querySelectorAll<HTMLInputElement>(sel)].some((el) => {
			const r = el.getBoundingClientRect();
			return r.width > 0 && r.height > 0 && el.checkVisibility({ opacityProperty: true }) && !el.disabled;
		});
		if (up) {
			requestAnimationFrame(() => void (w.__readyAt ??= performance.now()));
			return;
		}
		setTimeout(tick, 8);
	};
	tick();
}

async function freshContext(
	browser: Browser,
	world: World,
	row: Pick<LoadRow, 'viewport' | 'cookies'>,
	joined: Cookie[]
) {
	const ctx = await browser.newContext({ viewport: row.viewport, baseURL: world.baseURL });
	if (row.cookies === 'tv') await ctx.addCookies([world.tvCookie]);
	if (row.cookies === 'joined') await ctx.addCookies(joined);
	await ctx.addInitScript(instrumentScript.fn, instrumentScript.arg);
	return ctx;
}

async function coldLoad(browser: Browser, world: World, row: LoadRow, joined: Cookie[]) {
	const ctx: BrowserContext = await freshContext(browser, world, row, joined);
	try {
		await ctx.addInitScript(readyStamp, row.ready);
		const page = await ctx.newPage();
		if (row.cpu > 1) await throttle(page, row.cpu);
		await page.goto(row.url(world), { waitUntil: 'commit' });
		await page
			.waitForFunction(() => (window as unknown as { __readyAt?: number }).__readyAt !== undefined, null, {
				timeout: 20_000
			})
			.catch((e) => {
				throw new Error(`${row.name}: ${row.ready} never became visible on ${page.url()}: ${e}`);
			});
		const readyAt = await page.evaluate(() => (window as unknown as { __readyAt: number }).__readyAt);
		// Room for a late shift or indicator after the control is up.
		await page.waitForTimeout(600);
		const s = await readState(page);
		// In the DOM before the first frame is presented is not yet seen.
		return { ready: Math.max(readyAt, s.fcp ?? 0), cls: s.cls, shifts: s.shifts, flashes: flashes(s.indicators) };
	} finally {
		await ctx.close();
	}
}

async function joinedCookies(browser: Browser, world: World): Promise<Cookie[]> {
	const ctx = await browser.newContext({ viewport: PHONE, baseURL: world.baseURL });
	const page = await ctx.newPage();
	await world.joinAs(page, `Load${Date.now() % 100_000}`);
	const cookies = await ctx.cookies();
	await ctx.close();
	return cookies;
}

// TV first: its room code shows only while the room is empty.
test('CLAIM 9 / 11 / 12 cold loads: primary action within budget, CLS 0, no indicator flash', async ({
	world,
	browser
}) => {
	test.setTimeout(300_000);
	const tvFirst = [...ROWS].sort((a, b) => Number(b.cookies === 'tv') - Number(a.cookies === 'tv'));
	let joined: Cookie[] = [];
	const lines: string[] = [];
	for (const row of tvFirst) {
		if (row.cookies === 'joined' && joined.length === 0) joined = await joinedCookies(browser, world);
		const ready: number[] = [];
		for (let i = 0; i < row.reps; i++) {
			const r = await coldLoad(browser, world, row, joined);
			ready.push(r.ready);
			expect.soft(r.cls, `CLAIM 11 ${row.name}: layout shifts ${JSON.stringify(r.shifts)}`).toBe(0);
			if (row.flashGate) continue; // gated on its own, below
			expect.soft(r.flashes, `CLAIM 12 ${row.name}: an indicator flashed for under 300 ms`).toEqual([]);
		}
		// Reported only: a throttled load swings 2-3x between runs on a loaded host; every load while budgets are off.
		if (row.cpu > 1 || !BUDGETS_ON) {
			lines.push(report(`CLAIM 9 REPORTED ONLY ${row.name}`, ready, row.budgetMs));
			continue;
		}
		lines.push(report(`CLAIM 9 ${row.name}`, ready, row.budgetMs));
		expect
			.soft(best(ready), `CLAIM 9 ${row.name}: the best of ${ready.map(Math.round).join(', ')} ms`)
			.toBeLessThanOrEqual(row.budgetMs);
	}
	console.log(lines.join('\n'));
	await test.info().attach('speed-loads.txt', { body: lines.join('\n'), contentType: 'text/plain' });
});

for (const row of ROWS.filter((r) => r.flashGate && r.cpu === 1)) {
	test(`CLAIM 12 no indicator flash: ${row.flashGate}`, async ({ world, browser }) => {
		const joined = row.cookies === 'joined' ? await joinedCookies(browser, world) : [];
		const seen: unknown[] = [];
		for (let i = 0; i < 3; i++) seen.push(...(await coldLoad(browser, world, { ...row, cpu: 1 }, joined)).flashes);
		expect(seen, `CLAIM 12 ${row.name}: an indicator flashed for under 300 ms`).toEqual([]);
	});
}

// Ceilings on the gzipped bytes, not a margin: headroom differs per route (from about 0.1% to 3%). Only ratchet
// down; raising one needs the owner's ruling.
const BYTES_BUDGET: Record<string, { css: number; js: number }> = {
	// js lowered by 3,000 for #1364: server route resolution dropped the client's manifest of every page. Both lowered
	// again by what #1143 freed, rounded down to 100: the /components stories left the build. / js lowered by 4,400
	// more, about half of the 8,703 the on-demand toaster freed, leaving room for #1392, proposal 41 and build noise.
	// / css and both of /queue lowered by half of what the toaster freed, rounded down to 100, the same way.
	// /tv js lowered by 500, half of the 1,072 the on-demand recap freed (#1424), rounded down to 100.
	// /queue js lowered by 100, half of the 284 the less-text slice freed (#1468), rounded down to 100.
	// / js RAISED by the owner's ruling for #1475: the Library tab became Songs' Ready chip, so /library's bytes moved
	// into / (measured 125,558 js and 17,281 css, against 139,254 and 20,787 for / and /library together before), plus
	// about 200. / css LOWERED: the join screen's styles ride in its own chunk, which a joined phone never loads; then to
	// 17,000 once #1506 moved the More sheet's styles into its chunk (measured 16,784 on c8c9ad6e, plus about 200).
	// /tv js RAISED by 100 by the owner's approval of proposal 47 (#1515): the word fill highlight on the TV.
	// /tv js RAISED by 100 more by the owner's approval (Nov 30) for #1425 with proposals 46, 47 and 48 (the lobby wait).
	// / css and /queue css lowered by 200, half of the 422 the TV tokens' move to screens.css freed (#1648).
	// All three css RAISED, pending the owner's ruling (#1877), by exactly what ENC-DS-002's design-system imports add:
	// / 16,160 -> 19,153 (+2,993), /queue 15,849 -> 18,842 (+2,993), /tv 15,756 -> 18,700 (+2,944).
	// / and /tv css RAISED by the conductor's approval (#2260, until phase 9) by exactly what ENC-DS-008's primitives add
	// on bff63dc9: / 19,239 -> 20,120 (+881), /tv 18,783 -> 19,659 (+876). /queue (+881) had the headroom.
	// All three css RAISED by 8,192 (8 KB) by the owner's ruling (Dec 4) for the rest of the redesign; #2262 lowers them.
	// / and /queue js RAISED by the conductor's ruling (Dec 5) to what they measure, plus about 200: the redesign's
	// phone screens and their copy catalogue grew both past the old ceilings, unseen while gate:measured ran only in
	// advisory Probes. Measured 160,791 and 155,482 on the fix that took the error page's ~44 KB off every route.
	'/': { css: 28_866, js: 161_000 }
	// /queue is retired here (the old dock's removal): the page is gone. Its last ceiling was css 28,785, js 155,700.
	// /tv is retired here (Dec 5): its bytes are tv-budgets.json's `bundle` row, which tv-bundle.mjs holds, counting the
	// error page and lazy chunks /tv loads (04 §8, one budget for one number).
};

test('CLAIM 13 the CSS and JS each route ships stay under budget', async ({ world, browser }) => {
	test.setTimeout(180_000);
	const routes: [string, 'joined'][] = [['/', 'joined']];
	let joined: Cookie[] = [];
	const lines: string[] = [];
	for (const [path, cookies] of routes) {
		if (cookies === 'joined' && joined.length === 0) joined = await joinedCookies(browser, world);
		const ctx = await freshContext(browser, world, { viewport: PHONE, cookies }, joined);
		const bytes = { css: 0, js: 0 };
		const pending: Promise<void>[] = [];
		const page = await ctx.newPage();
		page.on('response', (r) => {
			const t = r.request().resourceType();
			if (t !== 'stylesheet' && t !== 'script') return;
			if (!r.url().startsWith(world.baseURL)) return;
			pending.push(
				r
					.body()
					.then((b) => void (bytes[t === 'stylesheet' ? 'css' : 'js'] += gzipSync(b).length))
					.catch(() => {})
			);
		});
		await page.goto(path, { waitUntil: 'networkidle' });
		await Promise.all(pending);
		await ctx.close();
		const budget = BYTES_BUDGET[path]!;
		lines.push(
			`CLAIM 13 ${path}: css ${bytes.css} B gz (budget ${budget.css}), js ${bytes.js} B gz (budget ${budget.js})`
		);
		if (!BUDGETS_ON) continue;
		expect.soft(bytes.css, `CLAIM 13 ${path}: gzipped CSS bytes`).toBeLessThanOrEqual(budget.css);
		expect.soft(bytes.js, `CLAIM 13 ${path}: gzipped JS bytes`).toBeLessThanOrEqual(budget.js);
	}
	console.log(lines.join('\n'));
});

// Every route in the build adds server and client bytes, so the dev-only /components stories must not be one (#1143).
test('CLAIM 13 the build carries no /components route', async ({ world, request }) => {
	const manifest = readFileSync(join(repoRoot, 'build/server/manifest.js'), 'utf8');
	expect(manifest, 'CLAIM 13: a /components route is in the built server manifest').not.toContain('/components');
	expect((await request.get(`${world.baseURL}/components/spotlight`)).status()).toBe(404);
});
