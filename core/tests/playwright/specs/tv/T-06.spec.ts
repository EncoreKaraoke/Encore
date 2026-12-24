// T-06 Notice band (#2115, screens/tv/T-06 §11): the band's box and row at 960 × 540 with the scene starting at y 87
// under it, the text fit over its kinds at every crowd, a timed band ending at its own `expiresAt`, Connected
// again after T-16, one chip and no "Next up" on a skip, no blur, focus never moved, and its own cost. Which band wins
// (precedence, R4C-12) is notices.test.ts's; the fixture states are band-fixtures.test.ts's. Since #6052 the room's
// TV says Skipped and Couldn't play in Between's header (as Singing's, #6054), so the plate's own checks run on the
// board (T-13), which still draws it; the status line reads the band either way.
// shortcut: Paused over T-04 (#2111) mounts with that screen (Last call has no band: T-03's plate says it, #4830);
// AT-03's 60 s pause and its resume, AT-08/09's T-04 layer samples and AT-11's parity wait on T-04, the host's load
// and the T-06 parity pair. AT-10's throttled trace is tv-perf/T-06.perf.ts.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality, TV_BUDGET, tvMatrix } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const BAND = '[data-region="band"][data-band]';
/** Between's header in a state: T-06's skipped and couldn't-play bands fold into it (#6052, tv.md §1). */
const STATE = (state: string) => `main.scene[data-screen="T-02"] [data-tv-header][data-state="${state}"]`;
const rect = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
		});

test("T-06-AT-01, AT-05 (#6052): Between's header says Skipped with one chip, then Couldn't play; no plate, the scene doesn't move", async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02' });
	try {
		const top = (await rect(tv.page, 'main.scene')).y;
		await tv.load('jo', 'T-06/skipped');
		await expect(tv.page.locator(STATE('skipped'))).toContainText('Skipped');
		// R4C-11: one chip, no "Up next" repeated.
		await expect(tv.page.locator(`${STATE('skipped')} [data-slot="left"] .chip`)).toHaveCount(1);
		await expect(tv.page.locator(`${STATE('skipped')} [data-slot="left"]`)).not.toContainText(/up next/i);
		await expect(tv.page.locator(BAND)).toHaveCount(0);
		expect((await rect(tv.page, 'main.scene')).y).toBe(top);
		await tv.page.screenshot({ path: testInfo.outputPath('t06-skipped-960.png') });

		await tv.load('jo', 'T-06/failed');
		await expect(tv.page.locator(STATE('couldnt-play'))).toContainText("Couldn't play");
		await expect(tv.page.locator(BAND)).toHaveCount(0);
	} finally {
		await tv.close();
	}
});

// Paused is T-04's, where it is now the header's Paused state (#6054; problem-states.spec.ts reads it there).
test("T-06-AT-02: skipped and couldn't play fit at every crowd", async ({ world, browser }) => {
	test.setTimeout(240_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd3', state: 'T-06/skipped' });
	await watchQuality(tv.page);
	try {
		const failures: string[] = [];
		const runs = tvMatrix().filter((c) => c.host === 'none');
		for (const c of runs)
			for (const [state, kind] of [
				['T-06/skipped', 'skipped'],
				['T-06/failed', 'couldnt-play']
			] as const) {
				await tv.load(c.crowd, state);
				await expect(tv.page.locator(STATE(kind))).toBeVisible();
				const where = `${kind} at ${caseName(c)}`;
				// Between's header in that state, and the rest of the screen (#2761).
				let found: string[] = [];
				await expect
					.poll(async () => (found = await tvQuality(tv.page)).length, { timeout: 2_000 })
					.toBe(0)
					.catch(() => undefined);
				for (const f of found) failures.push(`${where}: ${f}`);
			}
		expect(failures, failures.join('\n')).toEqual([]);
	} finally {
		await tv.close();
	}
});

test('#4756: the band is read from one status line, there before any band, whose text alone changes', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02' });
	try {
		const status = tv.page.locator('[data-region="band-status"]');
		await expect(status).toHaveAttribute('role', 'status');
		await expect(status).toHaveText('');
		// The same node all along: a region inserted with its words isn't reliably read.
		const node = await status.elementHandle();
		await tv.load('jo', 'T-06/skipped');
		await expect(status).toHaveText(/^\S.* skipped the song$/);
		await tv.load('jo', 'T-06/failed');
		await expect(status).toHaveText(/song couldn't play$/);
		expect(await node!.evaluate((n) => n.isConnected)).toBe(true);
		// The plate has no role of its own, so the sentence is read once.
		await expect(tv.page.locator(`${BAND}[role]`)).toHaveCount(0);
		await tv.load('jo', 'T-02');
		await expect(status).toHaveText('');
		expect(await node!.evaluate((n) => n.isConnected)).toBe(true);
	} finally {
		await tv.close();
	}
});

test('#4756: a new band with the same sentence is read again: the status line clears, then says it on the next frame', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-06/skipped' });
	try {
		const status = tv.page.locator('[data-region="band-status"]');
		await expect(status).toHaveText(/^\S.* skipped the song$/);
		const sentence = (await status.textContent())!;
		// Every text the line holds from here on, in order.
		await status.evaluate((el) => {
			const w = window as unknown as { said: string[] };
			w.said = [];
			new MutationObserver(() => w.said.push(el.textContent ?? '')).observe(el, {
				childList: true,
				characterData: true,
				subtree: true
			});
		});
		// A second skip by the same person: a new event (its own `at`), the same words.
		await tv.load('jo', 'T-06/skipped');
		await expect
			.poll(() => tv.page.evaluate(() => (window as unknown as { said: string[] }).said))
			.toEqual(['', sentence]);
		await expect(status).toHaveText(sentence);
	} finally {
		await tv.close();
	}
});

// #4835: a room notice, in Between's and Singing's one header (#6052, #6054), is read from one status line mounted
// before it, whose text alone changes; the header itself is no live region.
for (const [at, state, row, says] of [
	['crowd8', 'T-02/notices', 'header.band .notice', 'Alex is the host'],
	['theo', 'T-04/notice', 'header.band .notice', 'Alex locked everything']
] as const)
	test(`#4835: ${state}'s notice is read from the notice status line, mounted empty before it`, async ({
		world,
		browser
	}) => {
		const tv = await openTvRoom(browser, world.baseURL, { at, state: at === 'crowd8' ? 'T-02' : undefined });
		try {
			const status = tv.page.locator('[data-region="notice-status"]');
			await expect(status).toHaveAttribute('role', 'status');
			await expect(status).toHaveText('');
			const node = await status.elementHandle();
			await tv.load(at, state);
			await expect(tv.page.locator(row)).toBeVisible();
			// What's on screen: the header's one notice, the newest, its actor as their first name.
			await expect(status).toHaveText(says);
			expect(await node!.evaluate((n) => n.isConnected)).toBe(true);
			const live = await tv.page
				.locator(row)
				.evaluate(
					(el) => el.closest('[aria-live],[role=status],[role=alert],[role=log]')?.outerHTML.slice(0, 80) ?? null
				);
			expect(live).toBeNull();
		} finally {
			await tv.close();
		}
	});

// #6052: Between says the skip in its header, and keeps its screen offline (no T-16, so no Connected again: as
// mid-song since #4954 ruling 2). The plate's Connected again after T-16 is the intro's and T-05's.
test("T-06-AT-03: a skip in Between's header goes at its expiresAt (± 100 ms)", async ({ world, browser }) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02' });
	try {
		// The band's own end, as the server sent it.
		let expiresAt = 0;
		tv.page.on('websocket', (ws) =>
			ws.on('framereceived', ({ payload }) => {
				const m = typeof payload === 'string' ? /"id":"fx-band".*?"expiresAt":"([^"]+)"/.exec(payload) : null;
				if (m) expiresAt = Date.parse(m[1]!);
			})
		);
		await tv.page.reload();
		await expect(tv.root).toHaveAttribute('data-connection', 'online');
		await tv.load('jo', 'T-06/skipped');
		await expect(tv.page.locator(STATE('skipped'))).toBeVisible();
		await expect.poll(() => expiresAt).toBeGreaterThan(0);
		// The state's end, read in the page so no polling lag is counted.
		await tv.page.evaluate(() => {
			const w = window as unknown as { __ended?: number };
			new MutationObserver(() => {
				const up = document.querySelector('[data-tv-header][data-state="skipped"]');
				if (!up && !w.__ended) w.__ended = Date.now();
			}).observe(document.body, { childList: true, subtree: true, attributes: true });
		});
		await expect(tv.page.locator(STATE('skipped'))).toHaveCount(0, { timeout: 7_000 });
		const ended = await tv.page.evaluate(() => (window as unknown as { __ended?: number }).__ended ?? 0);
		expect(Math.abs(ended - expiresAt)).toBeLessThanOrEqual(100);
	} finally {
		await tv.close();
	}
});

// #6052: Couldn't play is Between's header state, so the flat, still, focus-free checks read the header.
test("T-06-AT-06, AT-07, AT-08: Between's Couldn't play header is flat (no blur, no shadow), focus never moved, the budgets", async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd20', state: 'T-02', motion: 'no-preference' });
	try {
		const focused = () => tv.page.evaluate(() => document.activeElement?.outerHTML.slice(0, 60) ?? null);
		const before = await focused();
		await tv.load('crowd20', 'T-06/failed');
		const header = tv.page.locator(STATE('couldnt-play'));
		await expect(header).toBeVisible();
		expect(await focused()).toBe(before);
		const look = await header.evaluate((el) => {
			const s = getComputedStyle(el);
			return { backdrop: s.backdropFilter, filter: s.filter, shadow: s.boxShadow };
		});
		expect(look).toMatchObject({ backdrop: 'none', filter: 'none', shadow: 'none' });
		expect(await tvBudget(tv.page, { maxLayers: TV_BUDGET.layers, sampleMs: 400 })).toEqual([]);
	} finally {
		await tv.close();
	}
});

// The PR's frames: T06_SHOTS=<dir> writes them; any other run skips this.
test("frames: skipped, couldn't play and paused", async ({ world, browser }) => {
	const dir = process.env.T06_SHOTS;
	test.skip(!dir, 'T06_SHOTS not set');
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-06/skipped' });
	try {
		for (const state of ['T-06/skipped', 'T-06/failed', 'paused']) {
			await tv.load('jo', state);
			await tv.page.waitForTimeout(400);
			await tv.page.screenshot({ path: `${dir}/t06-${state.replace('/', '-')}.png` });
		}
	} finally {
		await tv.close();
	}
});
