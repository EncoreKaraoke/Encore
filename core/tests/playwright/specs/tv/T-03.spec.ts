// T-03 (#2112; ENC-NGTV-003, next-gen tv.md section 4 You're up): a singer's turn is the You're up splash, hero A: the
// singer's colour flooding the screen, the name at poster scale, Song - Artist and "Starts in N" stepping each second on
// core's clock. A room song has no singer to flood with, and the night's last song has its Last song plate: both keep
// T-03's column. The text fit over every state, crowd and host; nothing focusable; no frame user; the budgets.
// shortcut: AT-04's 3 s stall is not forced here (dropping the socket resyncs the TV); AT-09's lyric prefetch is
// T-04's (#2111). Intended diffs (#6053): the splash has no Then row, no corner QR and no "Calling" kicker (tv.md
// section 4 lists none of them), and its pool and sweep loop on the beat.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { openTvRoom } from '../../world/tv-room';
import { resumeStageAudio, tone } from '../../world/audio';
import { handOver, markHandOver } from '../../world/hand-over';
import { needsTvBranch } from '../../world/tv-branches';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const T03 = TV_SCREENS.find((s) => s.id === 'T-03')!;
const splash = (page: Page) => page.locator('[data-tv-splash]');
const intro = (page: Page) => page.locator('.intro');
const inside = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
		});

test("AT-TV-08: a singer's turn is the You're up splash: no header, the name, the song, the count", async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-03' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-03');
		await expect(splash(tv.page)).toBeVisible();
		await expect(intro(tv.page)).toHaveCount(0);
		await expect(tv.page.locator('header.band')).toHaveCount(0);
		await expect(tv.page.locator('[data-tv-splash] .kick')).toHaveText("You're up");
		await expect(tv.page.locator('[data-tv-splash] .sign')).toHaveText('Jo');
		await expect(tv.page.locator('[data-tv-splash] [data-song-meta]')).toBeVisible();
		await expect(tv.page.locator('[data-starts]')).toContainText('Starts in');
		// The flood covers the whole screen, past the safe frame.
		const flood = await tv.page.locator('[data-tv-ng="splash"]').evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height };
		});
		expect(flood).toEqual({ x: 0, y: 0, w: 960, h: 540 });
		await tv.page.screenshot({ path: testInfo.outputPath('t03-theo-960.png') });
	} finally {
		await tv.close();
	}
});

test('AT-TV-08: at crowd8 the duet reads "Bartholomew & Anne-Marie", two marks, inside the screen', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd8', state: 'T-03/duet' });
	try {
		await expect(tv.page.locator('[data-tv-splash] .sign')).toHaveText('Bartholomew & Anne-Marie');
		await expect(tv.page.locator('[data-tv-splash] .mark')).toHaveCount(2);
		for (const sel of ['.kick', '[data-box="name"]', '[data-song-meta]', '[data-starts]'])
			expect(await inside(tv.page, `[data-tv-splash] ${sel}`), sel).toBe(true);
	} finally {
		await tv.close();
	}
});

test('T-03: every state fits at every crowd and host; a room song keeps the column', async ({ world, browser }) => {
	test.setTimeout(300_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd3', state: 'T-03' });
	await watchQuality(tv.page);
	try {
		const failures: string[] = [];
		for (const { state, at: crowd, c } of tvRuns(T03)) {
			await tv.load(crowd, state.state!, { host: c.host });
			const room = state.name === "everyone's up" || state.name === 'last song';
			await expect(room ? intro(tv.page) : splash(tv.page)).toBeVisible();
			const where = `${state.name} at ${caseName(c)}`;
			// The fit passes run a frame after the state lands: read until they have, for at most 2 s.
			let found: string[] = [];
			await expect
				.poll(async () => (found = await tvQuality(tv.page)).length, { timeout: 2_000 })
				.toBe(0)
				.catch(() => undefined);
			for (const f of found) failures.push(`${where}: ${f}`);
			const keep = room
				? ['.kicker', '[data-region="sign"]', '.song', '.pill']
				: ['.kick', '[data-box="name"]', '[data-song-meta]', '[data-starts]'];
			for (const sel of keep) {
				const el = tv.page.locator(sel).first();
				if (!(await el.isVisible())) failures.push(`${where}: ${sel} hidden`);
				else if (!(await inside(tv.page, sel))) failures.push(`${where}: ${sel} off screen`);
			}
		}
		expect(failures, failures.join('\n')).toEqual([]);
	} finally {
		await tv.close();
	}
});

test("AT-TV-08: the count steps a second apart on core's clock, and goes at 0", async ({ world, browser }) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-03' });
	try {
		await expect(tv.page.locator('[data-starts]')).toBeVisible();
		await tv.page.evaluate(() => {
			const w = window as unknown as { __count: { text: string; at: number }[] };
			const box = document.querySelector('[data-tv-splash] .poster')!;
			const read = () => {
				const text = box.querySelector('[data-starts]')?.getAttribute('data-starts') ?? '';
				w.__count.push({ text, at: performance.now() });
			};
			w.__count = [];
			read();
			const all = { subtree: true, characterData: true, childList: true, attributes: true };
			new MutationObserver(read).observe(box, all);
		});
		const seen = () =>
			tv.page.evaluate(() => (window as unknown as { __count: { text: string; at: number }[] }).__count);
		// Past the end the server's next frame is `singing` (T-04 takes over), so the empty reading may be brief.
		await expect.poll(async () => (await seen()).map((s) => s.text), { timeout: 10_000 }).toContain('1');
		await tv.page.waitForTimeout(1_200);
		// One reading per change: a swap can report as more than one mutation.
		const log = (await seen()).filter((s, i, a) => s.text !== a[i - 1]?.text);
		const texts = log.map((s) => s.text).filter((s) => s !== '');
		const n = texts.map(Number);
		for (let i = 1; i < n.length; i++) expect(n[i]).toBe(n[i - 1]! - 1);
		expect(n.at(-1)).toBe(1);
		expect(n.length).toBeGreaterThanOrEqual(4);
		const steps = log.filter((s) => s.text !== '');
		for (let i = 2; i < steps.length; i++)
			expect(Math.abs(steps[i]!.at - steps[i - 1]!.at - 1000)).toBeLessThanOrEqual(100);
	} finally {
		await tv.close();
	}
});

test('T-03: nothing focusable, no gradient or blur, no frame user; the budgets', async ({ world, browser }) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd20', state: 'T-03/duet', motion: 'no-preference' });
	try {
		await expect(splash(tv.page)).toBeVisible();
		// TV-54: no blurred box-shadow, no filter, no gradient at runtime; the lights are atlas cells.
		const bad = await tv.page.evaluate(() => {
			const out: string[] = [];
			for (const el of document.querySelectorAll<HTMLElement>('[data-tv-splash], [data-tv-splash] *')) {
				const s = getComputedStyle(el);
				if (s.filter !== 'none') out.push(`${el.className}: filter`);
				if (/\d+px \d+px [1-9]/.test(s.boxShadow)) out.push(`${el.className}: box-shadow blur`);
				if (s.backgroundImage.includes('gradient')) out.push(`${el.className}: gradient`);
			}
			return out;
		});
		expect(bad).toEqual([]);
		// TVS-33: no focus stop.
		const focusable = await tv.page.evaluate(
			() =>
				document.querySelectorAll(
					'[data-tv-splash] a[href], [data-tv-splash] button, [data-tv-splash] input, [data-tv-splash] [tabindex]:not([tabindex="-1"])'
				).length
		);
		expect(focusable).toBe(0);
		await tv.page.keyboard.press('Tab');
		expect(await tv.page.evaluate(() => document.activeElement?.closest('[data-tv-splash]') ?? null)).toBeNull();
		// Every motion is CSS on the compositor (the beat's pool and sweep): no frame asked for while the count runs.
		await tv.page.waitForTimeout(300);
		const frames = await tv.page.evaluate(async () => {
			let n = 0;
			const raf = window.requestAnimationFrame;
			window.requestAnimationFrame = (cb) => (n++, raf(cb));
			await new Promise((r) => setTimeout(r, 1_500));
			window.requestAnimationFrame = raf;
			return n;
		});
		expect(frames).toBe(0);
		expect(await tvBudget(tv.page, { ...T03.budget, sampleMs: 300 })).toEqual([]);
	} finally {
		await tv.close();
	}
});

// T-03 test 11 (DL-OWN-22, TV-78): a song whose first line is 8 s in plays from T-03's first frame, with no count; T-04
// takes over at 6 s of song time on the same clock and the same AudioContext. A 2 s line (the plain `T-03`) counts.
// T03_VIDEO=<dir> keeps the hand-over's video, the PR's motion evidence.
test('T-03 test 11: the music is the countdown; T-04 at 6 s of song time, one AudioContext', async ({
	world,
	browser
}, testInfo) => {
	needsTvBranch('encStageAudio');
	test.setTimeout(60_000);
	const wav = tone({ seconds: 30, hz: [440], rate: 22050, amp: 0.4 });
	const video = process.env.T03_VIDEO;
	// One clock for both loads (the page's and the door's after its hello): each stamps the song's start and the
	// intro's end, so a second stamp ~0.3 s on moves the hand-over but not the song already seeked to the first.
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'theo',
		state: 'T-03/lead-in',
		overrides: { clock: String(Date.now()) },
		wav,
		init: markHandOver,
		motion: 'no-preference',
		...(video && { video })
	});
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-03');
		await expect(splash(tv.page)).toBeVisible();
		await expect(tv.page.locator('[data-starts]')).toHaveCount(0);
		await resumeStageAudio(tv.page);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-04', { timeout: 10_000 });
		await expect.poll(async () => (await handOver(tv.page)).audible, { timeout: 5_000 }).not.toBeNull();
		const h = await handOver(tv.page);
		testInfo.annotations.push({
			type: 'hand-over',
			description: `audible ${Math.round(h.audible! - h.t03!)} ms after T-03's first frame; T-04 at ${h.songAtT04?.toFixed(3)} s of song`
		});
		expect(h.oneContext).toBe(true);
		expect(Math.abs(h.songAtT04! - 6)).toBeLessThanOrEqual(0.1);
	} finally {
		await tv.close();
	}
	const plain = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-03' });
	try {
		await expect(plain.page.locator('[data-starts]')).toBeVisible();
	} finally {
		await plain.close();
	}
});

// The PR's frames: T03_SHOTS=<dir> writes them; any other run skips this.
test('frames: the five states, with a host', async ({ world, browser }) => {
	const dir = process.env.T03_SHOTS;
	test.skip(!dir, 'T03_SHOTS not set');
	const shots: [string, string][] = [
		['theo', 'T-03'],
		['crowd8', 'T-03/duet'],
		['theo', 'T-03/room'],
		['late', 'T-03/last'],
		['theo', 'T-03/calling']
	];
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-03' });
	try {
		for (const [at, state] of shots) {
			await tv.load(at as 'theo', state, { host: 'alex' });
			await tv.page.waitForTimeout(400);
			await tv.page.screenshot({ path: `${dir}/t03-${at}-${state.replace('/', '-')}.png` });
		}
	} finally {
		await tv.close();
	}
});
