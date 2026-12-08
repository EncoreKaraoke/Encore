// P34 PR 4 on the new TV: Words only. The host sets a copy to show the words alone (T-14), never smaller, with
// nothing else (no bands, join or cheers); the TV itself always shows everything, and a copy made the TV shows everything.
// `SHOT_DIR=<dir>` writes the frames.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { readySong, queueReady } from '../../world/actors';
import { openScreenSheet, screenAct, screenRows, showsPicker } from '../../world/screens';
import { soundOn } from '../../world/tv-room';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';
import type { Browser, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

async function openScreen(
	browser: Browser,
	world: World,
	real = false,
	viewport = { width: 1920, height: 1080 }
): Promise<Page> {
	const ctx = await browser.newContext({ viewport, baseURL: world.baseURL });
	if (real) await ctx.addCookies([world.tvCookie]);
	const page = await ctx.newPage();
	// Sound already pressed for (world/tv-room.ts), so T-07 never stands in for the screen under test.
	await page.addInitScript(soundOn);
	await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	await expect(page.locator('main.scene')).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	return page;
}
const shot = async (page: Page, name: string) => {
	if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};
const rows = screenRows;
const STAGE = '[data-screen="T-04"]';
const WORDS = '[data-screen="T-14"] [data-words]';
const CUR = '.ly[data-role="cur"]';
const curPx = (p: Page, within = STAGE) =>
	p
		.locator(`${within} ${CUR}`)
		.first()
		.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));

test('Words only: the host sets it, the copy shows the words alone, and the TV never does', async ({
	browser,
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const tv = await openScreen(browser, world, true);
		const copy = await openScreen(browser, world);
		const ana = await world.openPhone('Ana');
		const theo = await world.openPhone('Theo');
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		await readySong(world, ana, 'caroline');
		await readySong(world, theo, 'bohemian');
		await queueReady(ana, 'caroline');
		await queueReady(theo, 'bohemian');
		await expect(copy.locator(`${STAGE} ${CUR}`)).toBeVisible({ timeout: 30_000 });
		const tvPx = await curPx(tv);

		// The host's control (C-08's sheet, #2821): on each copy, not on the TV, whose sheet only says Everything.
		const [tvRow, copyRow] = await rows(host);
		expect(tvRow!.isTv).toBe(true);
		await expect(showsPicker(await openScreenSheet(host, tvRow!.name))).toHaveCount(0);
		const picker = showsPicker(await openScreenSheet(host, copyRow!.name));
		await expect(picker.filter({ hasText: 'Everything' })).toHaveAttribute('aria-checked', 'true');
		await picker.filter({ hasText: 'Words only' }).click();

		// The copy is a singer's monitor: the words, bigger, and nothing else.
		await expect(copy.locator(WORDS)).toBeVisible();
		await expect(copy.locator(`${WORDS} ${CUR}`)).toBeVisible({ timeout: 10_000 });
		await expect(copy.locator('header.band, footer.band')).toHaveCount(0);
		await expect(copy.locator('svg.qr, .join, .code-only')).toHaveCount(0);
		await expect(copy.locator('[data-damage-exempt="cheer-lane"]')).toHaveCount(0);
		// T-14 sets no size of its own (T-04's rows, with no cheer lane to narrow them), so a line the TV steps down to
		// the dim size stays full there: never smaller, and equal for a line that fits both. Polled (#3780): read once,
		// just as T-14 mounts, it once caught the line at the dim size (64 against 96), while no frame drawn in 10 runs
		// ever showed it small. A copy that stays small still fails.
		await expect
			.poll(() => curPx(copy, WORDS), { message: "the words are never smaller than the TV's" })
			.toBeGreaterThanOrEqual(tvPx);
		await expect(picker.filter({ hasText: 'Words only' })).toHaveAttribute('aria-checked', 'true');
		// The TV is untouched.
		await expect(tv.locator(`${STAGE} header.band`)).toBeVisible();
		await shot(copy, 'words-1920');
		await host.setViewportSize({ width: 390, height: 844 });
		await shot(host, 'screens-words-390');
		await host.setViewportSize({ width: 320, height: 568 });
		await shot(host, 'screens-words-320');

		// The API refuses words only on the TV, and anything that is not a layout.
		const onTv = await screenAct(host, 'show', tvRow!.id, { shows: 'words' });
		expect(onTv.status()).toBe(409);
		const bad = await screenAct(host, 'show', copyRow!.id, { shows: 'lyrics' });
		expect(bad.status()).toBe(400);
		// A Party setting since the settings split: a joined guest may pick it too.
		const guest = await screenAct(ana, 'show', copyRow!.id, { shows: 'words' });
		expect(guest.status()).toBe(200);

		// Made the TV (between songs), the copy shows everything: the room's stage always shows the whole night.
		// Each skip names the song on, once the last one has moved on: a skip sent before the probe socket hears the
		// change names the old song, and the server drops it as stale (#3534).
		const on = async () => (await serverPlayback(world.baseURL)).state.currentEntryId;
		for (let i = 0; i < 2; i++) {
			const entry = await on();
			expect(entry, `song ${i + 1} is on`).toBeTruthy();
			await sendPlayerCommand(ana, { cmd: 'skip', entryId: entry });
			await expect.poll(on).not.toBe(entry);
		}
		expect(await on()).toBeNull();
		expect((await screenAct(host, 'make-tv', copyRow!.id)).status()).toBe(200);
		await expect.poll(async () => (await rows(host)).find((r) => r.id === copyRow!.id)?.show).toBe('all');
		await expect(copy.locator(WORDS)).toHaveCount(0);
		await expect(copy.locator('main.scene')).toHaveAttribute('data-screen', /^T-0[127]$/);
	} finally {
		await worker.stop();
	}
});

/** Where a Words only screen's lines sit: the sung line and the next each wholly inside the window, none cut. Each
 *  line's laid-out box, not its drawn one: a line change glides the rows (#3678), and the next line enters from its
 *  old place below, faded out, so its drawn box leaves the window for the glide's first frames by design. With no glide
 *  running the two boxes are the same. */
function fitOf(p: Page) {
	return p.evaluate((sel) => {
		const lines = [...document.querySelectorAll<HTMLElement>(`${sel} .ly`)];
		const cur = lines.findIndex((r) => r.dataset.role === 'cur');
		if (cur < 0) return null;
		const inside = (r: HTMLElement) => {
			// The rows' offset parent is the lyric region, `.lyrics`: its `contain: layout paint` makes it their
			// containing block, and no transform moves it. `offset*` are whole pixels, so the 0.5 px slack below is
			// about 1 px in practice.
			const parent = r.offsetParent as HTMLElement;
			const at = parent.getBoundingClientRect();
			const top = at.top + parent.clientTop + r.offsetTop;
			const left = at.left + parent.clientLeft + r.offsetLeft;
			const bottom = top + r.offsetHeight;
			const right = left + r.offsetWidth;
			return top >= -0.5 && bottom <= innerHeight + 0.5 && left >= -0.5 && right <= innerWidth + 0.5;
		};
		const clipped = lines.filter((r) => r.scrollWidth > r.clientWidth + 1 || r.scrollHeight > r.clientHeight + 1);
		const next = lines[cur + 1];
		return {
			cur: inside(lines[cur]!),
			next: next ? inside(next) : null,
			clipped: clipped.map((r) => r.textContent?.trim() ?? ''),
			px: parseFloat(getComputedStyle(lines[cur]!).fontSize)
		};
	}, '[data-screen="T-14"]');
}

// The review of #1268 (M1): real-length lines wrapped, and the sung line was cut and the next one lost.
test('Words only fits the sung line and the next, real-length, at 1280 and 1920, on the song offset', async ({
	browser,
	world
}) => {
	test.setTimeout(240_000);
	// Every line is 42 characters, the longest the TV keeps whole.
	const worker = await startFakeWorker(world, { seconds: 60, longLyricLines: true, lineChars: 42 });
	try {
		const tv = await openScreen(browser, world, true);
		const small = await openScreen(browser, world, false, { width: 1280, height: 720 });
		const large = await openScreen(browser, world, false, { width: 1920, height: 1080 });
		const ana = await world.openPhone('Ana');
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		for (const r of (await rows(host)).filter((s) => !s.isTv))
			expect((await screenAct(host, 'show', r.id, { shows: 'words' })).status()).toBe(200);
		await readySong(world, ana, 'caroline');
		const mediaId = (await world.awaitDemoTrack('caroline')).id;
		await queueReady(ana, 'caroline');
		for (const p of [small, large]) await expect(p.locator(`${WORDS} ${CUR}`)).toBeVisible({ timeout: 30_000 });

		const seen: Record<string, NonNullable<Awaited<ReturnType<typeof fitOf>>>[]> = {};
		await sendPlayerCommand(ana, { cmd: 'restart' });
		for (let i = 0; i < 30; i++) {
			for (const [name, p] of [
				['1280', small],
				['1920', large]
			] as const) {
				const f = await fitOf(p);
				if (f) (seen[name] ??= []).push(f);
			}
			await small.waitForTimeout(200);
		}
		for (const name of ['1280', '1920']) {
			const fits = seen[name] ?? [];
			expect(fits.length, `${name}: the words were sampled`).toBeGreaterThanOrEqual(8);
			expect(fits.filter((f) => !f.cur).length, `${name}: the sung line left the window`).toBe(0);
			expect(fits.filter((f) => f.next === false).length, `${name}: the next line left the window`).toBe(0);
			expect(fits.filter((f) => f.next === true).length, `${name}: a next line was seen`).toBeGreaterThanOrEqual(2);
			expect([...new Set(fits.flatMap((f) => f.clipped))], `${name}: a line was cut`).toEqual([]);
		}
		if (process.env.SHOT_DIR) {
			await shot(small, 'words-long-1280');
			await shot(large, 'words-long-1920');
		}

		// The song's offset (Earlier, #1286) moves the words on Words only exactly as on the TV: half a second early,
		// most of a line, so a copy that ignored it would show another line much of the time.
		const nudge = await host.request.put(`/api/admin/library/${mediaId}/lyrics`, { data: { offsetMs: -500 } });
		expect(nudge.ok(), await nudge.text()).toBe(true);
		await sendPlayerCommand(ana, { cmd: 'restart' });
		await small.waitForTimeout(400);
		// D-21: a copy may run up to 300 ms off the TV before it says Catching up, so each line the TV moves to must
		// reach the copy within 300 ms. Timed per line change, both pages on the one browser clock: sampling both
		// screens at once instead counted a copy 100-190 ms behind, inside D-21, as on another line. A copy that ignored
		// the offset would move 500 ms late on every line and match none.
		const LAG_MS = 300;
		const watch = (p: Page, sel: string) =>
			p.evaluate((s) => {
				const log: [number, string][] = [];
				const read = () => document.querySelector(s)?.textContent?.trim() ?? '';
				let last = read();
				new MutationObserver(() => {
					const now = read();
					if (now !== last) log.push([Date.now(), (last = now)]);
				}).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
				(window as unknown as { p34Sung: typeof log }).p34Sung = log;
			}, `${sel} ${CUR}:not(.instrumental)`); // not the instrumental row, whose count ticks each second
		const changes = (p: Page) => p.evaluate(() => (window as unknown as { p34Sung: [number, string][] }).p34Sung);
		await Promise.all([watch(tv, STAGE), watch(small, '[data-screen="T-14"]')]);
		await small.waitForTimeout(20_000);
		const [onTv, onCopy] = await Promise.all([changes(tv), changes(small)]);
		const moves = onTv.filter(([, text]) => text);
		// Each TV change against the copy's nearest change to the same line (a line's words can recur in the song).
		// Signed, the copy's change less the TV's: positive is the copy late, so a miss names the screen off the offset.
		const lags = moves.map(([at, text]) =>
			onCopy
				.filter(([, t]) => t === text)
				.map(([bt]) => bt - at)
				.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a), Infinity)
		);
		const same = lags.filter((ms) => Math.abs(ms) <= LAG_MS).length;
		const total = moves.length;
		console.log(`P34WORDSOFFSET same line ${same}/${total}, copy - TV ms ${JSON.stringify(lags)}`);
		// The fake song has 9 lines, 0.8 s apart: after the restart's 400 ms wait the TV moves 7 more times.
		expect(total).toBeGreaterThanOrEqual(6);
		expect(same / total, 'Words only shows the line the TV shows, on the song offset').toBeGreaterThanOrEqual(0.85);
	} finally {
		await worker.stop();
	}
});
