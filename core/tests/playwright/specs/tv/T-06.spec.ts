// T-06 Notice band (#2115, screens/tv/T-06 §11): the band's box and row at 960 × 540 with the scene starting at y 87
// under it, the text fit over its kinds at every crowd and scale, a timed band ending at its own `expiresAt`, Connected
// again after T-16, one chip and no "Next up" on a skip, no blur, focus never moved, and its own cost. Which band wins
// (precedence, R4C-12) is notices.test.ts's; the fixture states are band-fixtures.test.ts's.
// shortcut: Paused over T-04 (#2111) mounts with that screen (Last call has no band: T-03's plate says it, #4830);
// AT-03's 60 s pause and its resume, AT-08/09's T-04 layer samples and AT-11's parity wait on T-04, the host's load
// and the T-06 parity pair. AT-10's throttled trace is tv-perf/T-06.perf.ts.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality, TV_BUDGET, TV_SCALES, tvMatrix } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const BAND = '[data-region="band"][data-band]';
const rect = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
		});

test('T-06-AT-01, AT-05: the band 0 → 75 across the frame, its row in the safe frame, the scene from y 87; a skip names one chip', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-06/skipped' });
	try {
		await expect(tv.page.locator(BAND)).toHaveAttribute('data-band', 'skipped');
		const band = await rect(tv.page, BAND);
		expect(Math.abs(band.y)).toBeLessThanOrEqual(1);
		expect(Math.abs(band.bottom - 75)).toBeLessThanOrEqual(1);
		expect(band.w).toBe(960);
		const row = await rect(tv.page, `${BAND} .row`);
		expect(row.x).toBeGreaterThanOrEqual(47.5);
		expect(row.right).toBeLessThanOrEqual(912.5);
		expect(Math.abs(row.y - 27)).toBeLessThanOrEqual(1);
		expect(Math.abs(row.bottom - 69)).toBeLessThanOrEqual(1);
		expect(Math.abs((await rect(tv.page, 'main.scene')).y - 87)).toBeLessThanOrEqual(1);
		// R4C-11: one chip, the sentence, no "Next up" repeated.
		await expect(tv.page.locator(`${BAND} .chip`)).toHaveCount(1);
		await expect(tv.page.locator(BAND)).toContainText('skipped the song');
		await expect(tv.page.locator(BAND)).not.toContainText(/next up/i);
		await tv.page.screenshot({ path: testInfo.outputPath('t06-skipped-960.png') });

		await tv.load('jo', 'T-06/failed');
		await expect(tv.page.locator(BAND)).toHaveAttribute('data-band', 'failed');
		await expect(tv.page.locator(BAND)).toContainText("song couldn't play");
		await expect(tv.page.locator(BAND)).not.toContainText('picking another');
		// With the band gone, the scene is back at the safe frame's top.
		await tv.load('jo', 'T-02');
		await expect(tv.page.locator(BAND)).toHaveCount(0);
		expect(Math.abs((await rect(tv.page, 'main.scene')).y - 27)).toBeLessThanOrEqual(1);
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-06-AT-02 at ×${scale}: skipped, couldn't play and paused fit at every crowd`, async ({ world, browser }) => {
		test.setTimeout(240_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd3', state: 'T-06/skipped', scale });
		await watchQuality(tv.page);
		try {
			const failures: string[] = [];
			const runs = tvMatrix().filter((c) => c.scale === scale && c.host === 'none');
			for (const c of runs)
				for (const [state, kind] of [
					['T-06/skipped', 'skipped'],
					['T-06/failed', 'failed'],
					['paused', 'paused']
				] as const) {
					await tv.load(c.crowd, state);
					await expect(tv.page.locator(BAND)).toHaveAttribute('data-band', kind);
					const where = `${kind} at ${caseName(c)}`;
					// The band, and T-02 under it refitted to what the band leaves, at ×1 and ×1.3 (#2761: at 1.3 the line
					// card may fold to its title and "+ n more"). shortcut: Paused's T-04 isn't mounted yet.
					const ours = (f: string) => kind !== 'paused' || /band/.test(f);
					let found: string[] = [];
					await expect
						.poll(async () => (found = (await tvQuality(tv.page)).filter(ours)).length, { timeout: 2_000 })
						.toBe(0)
						.catch(() => undefined);
					for (const f of found) failures.push(`${where}: ${f}`);
					// The sentence may end in "…" only at 1.3 (§3).
					const cut = await tv.page.locator(`${BAND} .say`).evaluate((el) => el.scrollWidth > el.clientWidth + 1);
					if (cut && scale === 1) failures.push(`${where}: the sentence is cut at ×1`);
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

// #4835: a room notice, row mode (TVS-17, T-02's Who's here row) and top mode (T-04's TopBand), is read from one
// status line mounted before it, whose text alone changes; the rows themselves are no live regions.
for (const [at, state, row, says] of [
	['crowd8', 'T-02/notices', '[data-region="notice"]', "Alex took Kai's song out"],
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
			// What's on screen, the chip as its first name, without "+ n more".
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

test('T-06-AT-03: a skipped band goes at its expiresAt (± 100 ms); Connected again shows after T-16 and goes after 2 s', async ({
	world,
	browser
}) => {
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
		await expect(tv.page.locator(BAND)).toBeVisible();
		await expect.poll(() => expiresAt).toBeGreaterThan(0);
		// Each band's first and last moment on the page, read in the page so no polling lag is counted.
		await tv.page.evaluate(() => {
			const w = window as unknown as { __bands: Record<string, { from?: number; to?: number }> };
			w.__bands = {};
			new MutationObserver(() => {
				const kind = document.querySelector('[data-region="band"][data-band]')?.getAttribute('data-band');
				for (const [k, v] of Object.entries(w.__bands)) if (k !== kind && v.from && !v.to) v.to = Date.now();
				if (kind) (w.__bands[kind] ??= {}).from ??= Date.now();
			}).observe(document.body, { childList: true, subtree: true, attributes: true });
			// The skipped band is already up: only its end is read.
			w.__bands.skipped = { from: Date.now() };
		});
		const bands = () =>
			tv.page.evaluate(
				() => (window as unknown as { __bands: Record<string, { from?: number; to?: number }> }).__bands
			);
		await expect(tv.page.locator(BAND)).toHaveCount(0, { timeout: 7_000 });
		expect(Math.abs((await bands()).skipped!.to! - expiresAt)).toBeLessThanOrEqual(100);

		// Connected again (local): offline past T-16's 3 s, then back, for 2 s.
		await tv.page.context().setOffline(true);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 10_000 });
		await tv.page.context().setOffline(false);
		await expect(tv.page.locator(BAND)).toHaveAttribute('data-band', 'back', { timeout: 15_000 });
		await expect(tv.page.locator(BAND)).toContainText('Connected again');
		await expect(tv.page.locator(BAND)).toHaveCount(0, { timeout: 4_000 });
		const back = (await bands()).back!;
		expect(Math.abs(back.to! - back.from! - 2_000)).toBeLessThanOrEqual(150);
	} finally {
		await tv.close();
	}
});

test('T-06-AT-06, AT-07, AT-08: a flat band (no blur, no shadow), focus never moved, ≤ 15 nodes of its own, the budgets', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd20', state: 'T-02', motion: 'no-preference' });
	try {
		const focused = () => tv.page.evaluate(() => document.activeElement?.outerHTML.slice(0, 60) ?? null);
		const before = await focused();
		await tv.load('crowd20', 'T-06/failed');
		await expect(tv.page.locator(BAND)).toBeVisible();
		expect(await focused()).toBe(before);
		const look = await tv.page.locator(BAND).evaluate((el) => {
			const s = getComputedStyle(el);
			return {
				backdrop: s.backdropFilter,
				filter: s.filter,
				shadow: s.boxShadow,
				nodes: el.querySelectorAll('*').length + 1
			};
		});
		expect(look).toMatchObject({ backdrop: 'none', filter: 'none', shadow: 'none' });
		expect(look.nodes).toBeLessThanOrEqual(15);
		expect(await tvBudget(tv.page, { maxLayers: TV_BUDGET.layers, sampleMs: 400 })).toEqual([]);
		// At rest the band's one fade is over: nothing of it is still animating.
		await tv.page.waitForTimeout(400);
		expect(await tv.page.locator(BAND).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
	} finally {
		await tv.close();
	}
});

// The PR's frames: T06_SHOTS=<dir> writes them; any other run skips this.
test("frames: skipped, couldn't play and paused at ×1 and ×1.3", async ({ world, browser }) => {
	const dir = process.env.T06_SHOTS;
	test.skip(!dir, 'T06_SHOTS not set');
	for (const scale of TV_SCALES) {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-06/skipped', scale });
		try {
			for (const state of ['T-06/skipped', 'T-06/failed', 'paused']) {
				await tv.load('jo', state);
				await tv.page.waitForTimeout(400);
				await tv.page.screenshot({ path: `${dir}/t06-${state.replace('/', '-')}-x${scale}.png` });
			}
		} finally {
			await tv.close();
		}
	}
});
