// T-03 Singer intro (#2112, screens/tv/T-03 §11): the layout at 960 × 540, the text fit over the four states, every
// crowd, host and font scale, the duet's two-line sign, the Then row without the stage's singers (R4C-19), the count
// stepping each second to "Here we go" on its own deadlines, the glow rules, nothing focusable, and the budgets with
// no loop and no frame user. shortcut: AT-04's 3 s stall is not forced here (dropping the socket resyncs the TV);
// AT-05's atlas spill and the `glow-flicker` arrival wait on the glow atlas (ENC-TVF-012) and D-48; AT-08's throttled
// traces are not run yet (tv-perf); AT-09's lyric prefetch is T-04's (#2111); AT-10's parity waits on the T-03 pair.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { openTvRoom } from '../../world/tv-room';
import { resumeStageAudio, tone } from '../../world/audio';
import { handOver, markHandOver } from '../../world/hand-over';
import { needsTvBranch } from '../../world/tv-branches';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const T03 = TV_SCREENS.find((s) => s.id === 'T-03')!;
const KIND: Record<string, string> = {
	'one singer': 'solo',
	duet: 'duet',
	"everyone's up": 'room',
	'last song': 'solo',
	calling: 'solo'
};
const intro = (page: Page) => page.locator('.intro');
const rect = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height };
		});

test('T-03-AT-01, AT-03: the dot centred, the sign 96 px, the count pill, the corner QR; Then starts with Priya & Mina', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-03' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-03');
		await expect(intro(tv.page)).toHaveAttribute('data-kind', 'solo');
		const dot = await rect(tv.page, '.ring');
		expect(Math.abs(dot.x + dot.w / 2 - 480)).toBeLessThanOrEqual(2);
		const sign = tv.page.locator('[data-region="sign"] .word').first();
		expect(await sign.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(96, 1);
		await expect(sign).toHaveText('Jo');
		expect((await rect(tv.page, '.pill')).h).toBeGreaterThanOrEqual(37);
		const qr = await rect(tv.page, '[data-corner-qr]');
		expect(Math.abs(qr.x + qr.w - (960 - 48))).toBeLessThanOrEqual(1);
		expect(Math.abs(qr.y - 27)).toBeLessThanOrEqual(1);
		// AT-03 (R4C-19): the line after Jo, in order.
		await expect(tv.page.locator('[data-then-chip]').first()).toContainText('Priya');
		await expect(tv.page.locator('[data-then-chip]').first()).toContainText('Mina');
		await tv.page.screenshot({ path: testInfo.outputPath('t03-theo-960.png') });
	} finally {
		await tv.close();
	}
});

test('T-03-AT-02, AT-03: at crowd8 the duet sign is "Bartholomew &" / "Anne-Marie", and neither is in the Then row', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd8', state: 'T-03/duet' });
	try {
		await expect(intro(tv.page)).toHaveAttribute('data-kind', 'duet');
		const lines = tv.page.locator('[data-region="sign"] .line');
		await expect(lines).toHaveText(['Bartholomew &', 'Anne-Marie']);
		const [a, b] = await Promise.all([
			rect(tv.page, '.sign .line:nth-child(1)'),
			rect(tv.page, '.sign .line:nth-child(2)')
		]);
		expect(b.y).toBeGreaterThan(a.y + a.h / 2);
		await expect(tv.page.locator('.kicker')).toBeInViewport({ ratio: 1 });
		await expect(tv.page.locator('.song')).toBeInViewport({ ratio: 1 });
		const then = await tv.page.locator('[data-region="then"]').innerText();
		expect(then).not.toMatch(/Bartholomew|Anne-Marie/);
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-03-AT-02 at ×${scale}: the four states fit at every crowd and host`, async ({ world, browser }) => {
		test.setTimeout(300_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd3', state: 'T-03', scale });
		await watchQuality(tv.page);
		try {
			const failures: string[] = [];
			for (const { state, at: crowd, c } of tvRuns(T03).filter((r) => r.c.scale === scale)) {
				await tv.load(crowd, state.state!, { host: c.host });
				await expect(intro(tv.page)).toHaveAttribute('data-kind', KIND[state.name]!);
				const where = `${state.name} at ${caseName(c)}`;
				// The fit passes run a frame after the state lands: read until they have, for at most 2 s.
				let found: string[] = [];
				await expect
					.poll(async () => (found = await tvQuality(tv.page)).length, { timeout: 2_000 })
					.toBe(0)
					.catch(() => undefined);
				for (const f of found) failures.push(`${where}: ${f}`);
				// The sign, kicker, song and count never drop (§3).
				for (const sel of ['.kicker', '[data-region="sign"]', '.song', '.pill'])
					if (!(await tv.page.locator(sel).first().isVisible())) failures.push(`${where}: ${sel} hidden`);
				// fitCorner: the long duet's sign folds the corner's "Join" at 1.3 only, and the room code always stays, clear
				// of the sign's lines; nor does any line run under the plate, which the sign steps down to clear (#3721, as #4566).
				const folded = await tv.page.locator('[data-corner-word]').isHidden();
				if (state.name === 'duet' && folded !== (scale === 1.3)) failures.push(`${where}: "Join" folded=${folded}`);
				if (!(await tv.page.locator('[data-tv-code]').isVisible())) failures.push(`${where}: the room code is hidden`);
				// Polled, as the quality check is: the sign moves or steps down over the fit's last passes, after the fonts load.
				const underCorner = () =>
					tv.page.evaluate(() => {
						const c = document.querySelector('[data-corner-qr]')?.getBoundingClientRect();
						if (!c) return 0;
						return [...document.querySelectorAll('[data-region="sign"] .line')]
							.map((l) => l.getBoundingClientRect())
							.filter((r) => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top).length;
					});
				let under = 0;
				await expect
					.poll(async () => (under = await underCorner()), { timeout: 2_000 })
					.toBe(0)
					.catch(() => undefined);
				if (under) failures.push(`${where}: ${under} sign line(s) under the corner`);
			}
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await tv.close();
		}
	});

test('T-03-AT-04: the count reads 5, 4, 3, 2, 1 a second apart, then "Here we go", on core\'s clock', async ({
	world,
	browser
}) => {
	test.setTimeout(60_000);
	// Counts the TV's `tv:ping`s out and `tv:pong`s back, from the page's first socket.
	const init = () => {
		const w = window as unknown as { __clock: { pings: number; pongs: number } };
		w.__clock = { pings: 0, pongs: 0 };
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.includes('"tv:ping"')) w.__clock.pings++;
			if (!(this as { __heard?: boolean }).__heard) {
				(this as { __heard?: boolean }).__heard = true;
				this.addEventListener('message', (m) => {
					if (typeof m.data === 'string' && m.data.includes('"tv:pong"')) w.__clock.pongs++;
				});
			}
			return send.call(this, data);
		};
	};
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-03', init });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-03');
		// The page times its offset to core on connect: a burst of pings, each answered.
		await expect
			.poll(() => tv.page.evaluate(() => (window as unknown as { __clock: { pongs: number } }).__clock.pongs))
			.toBeGreaterThan(0);
		await tv.page.evaluate(() => {
			const w = window as unknown as { __count: { text: string; at: number }[] };
			const pill = document.querySelector('.pill')!;
			w.__count = [{ text: pill.textContent ?? '', at: performance.now() }];
			const read = () => w.__count.push({ text: pill.textContent ?? '', at: performance.now() });
			new MutationObserver(read).observe(pill, { subtree: true, characterData: true, childList: true });
		});
		// The count steps on its own deadlines: no frame drives it, so frames that do arrive (the fixture room's resyncs)
		// neither step nor reset it. Past the end the server's next frame is `singing` (T-04 takes over), so
		// "Here we go" may be brief here.
		const seen = () =>
			tv.page.evaluate(() => (window as unknown as { __count: { text: string; at: number }[] }).__count);
		await expect.poll(async () => (await seen()).map((s) => s.text), { timeout: 7_000 }).toContain('Starting in 1');
		await tv.page.waitForTimeout(1_200);
		// One reading per change: a text swap can report as more than one mutation.
		const log = (await seen()).filter((s, i, a) => s.text && s.text !== a[i - 1]?.text);
		const texts = log.map((s) => s.text);
		const all = ['Starting in 5', 'Starting in 4', 'Starting in 3', 'Starting in 2', 'Starting in 1', 'Here we go'];
		// The first reading may land a second in; every reading after it is the next one, a second (± 100 ms) apart.
		const from = all.indexOf(texts[0]!);
		expect(texts).toEqual(all.slice(from, from + texts.length));
		expect(texts.length).toBeGreaterThanOrEqual(4);
		for (let i = 2; i < log.length; i++) expect(Math.abs(log[i]!.at - log[i - 1]!.at - 1000)).toBeLessThanOrEqual(100);
	} finally {
		await tv.close();
	}
});

test('T-03-AT-05, AT-06, AT-07: text glow only, nothing focusable, no loop or frame user; the budgets', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd20', state: 'T-03/duet', motion: 'no-preference' });
	try {
		await expect(intro(tv.page)).toHaveAttribute('data-kind', 'duet');
		// AT-05: no blurred box-shadow, no filter, no radial gradient; the sign's text-shadow at most 4 px; the ring
		// and dots still.
		const glow = await tv.page.evaluate(() => {
			const bad: string[] = [];
			for (const el of document.querySelectorAll<HTMLElement>('.intro, .intro *')) {
				const s = getComputedStyle(el);
				if (s.filter !== 'none') bad.push(`${el.className}: filter`);
				if (/\d+px \d+px [1-9]/.test(s.boxShadow)) bad.push(`${el.className}: box-shadow blur`);
				if (s.backgroundImage.includes('radial-gradient')) bad.push(`${el.className}: radial-gradient`);
			}
			const sign = document.querySelector('[data-region="sign"] .word')!;
			const blur = Math.max(
				...[...getComputedStyle(sign).textShadow.matchAll(/(\d+(?:\.\d+)?)px/g)].map((m) => +m[1]!)
			);
			const still = [...document.querySelectorAll('.ring, .dot')].every((el) => el.getAnimations().length === 0);
			return { bad, blur, still };
		});
		expect(glow.bad).toEqual([]);
		expect(glow.blur).toBeLessThanOrEqual(4);
		expect(glow.still).toBe(true);
		// AT-06 (TVS-33): no focus stop.
		const focusable = await tv.page.evaluate(
			() =>
				document.querySelectorAll('.intro a[href], .intro button, .intro input, .intro [tabindex]:not([tabindex="-1"])')
					.length
		);
		expect(focusable).toBe(0);
		await tv.page.keyboard.press('Tab');
		expect(await tv.page.evaluate(() => document.activeElement?.closest('.intro') ?? null)).toBeNull();
		// AT-07: no infinite animation, and no frame asked for while the count runs (its steps are deadlines).
		const loops = await tv.page.evaluate(() => {
			const timing = (a: Animation) => (a.effect as KeyframeEffect).getComputedTiming();
			return document.getAnimations().filter((a) => timing(a).iterations === Infinity).length;
		});
		expect(loops).toBe(0);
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
		await expect(tv.page.locator('[data-region="count"]')).toHaveCount(0);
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
		await expect(plain.page.locator('[data-region="count"]')).toBeVisible();
	} finally {
		await plain.close();
	}
});

test('T-03 test 12: Calling reads "Calling" over a 0.4 dot, the count unchanged; answered, it is back in one frame', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-03/calling' });
	try {
		const kicker = tv.page.locator('.kicker');
		await expect(kicker).toHaveText('Calling');
		await expect(tv.page.locator('[data-region="count"]')).toHaveText('Starting in 5');
		const ring = tv.page.locator('.ring').first();
		expect(await ring.evaluate((el) => getComputedStyle(el).opacity)).toBe('0.4');
		const counts = () =>
			tv.page.evaluate(() => ({
				nodes: document.querySelectorAll('.intro *').length,
				animations: document.getAnimations().length
			}));
		const before = await counts();
		// The moment the kicker changes, the dot has already returned: one update, no fade.
		await kicker.evaluate((el) => {
			const w = window as unknown as { seen?: string[] };
			w.seen = [];
			new MutationObserver(() => {
				const o = getComputedStyle(document.querySelector('.ring')!).opacity;
				w.seen!.push(`${el.textContent}|${o}`);
			}).observe(el, { childList: true, characterData: true, subtree: true });
		});
		await tv.load('theo', 'T-03');
		await expect(kicker).toHaveText('Now singing');
		const seen = await tv.page.evaluate(() => (window as unknown as { seen: string[] }).seen);
		expect(seen.length).toBeGreaterThan(0);
		for (const x of seen) expect(x).toBe('Now singing|1');
		expect(await counts()).toEqual(before);
	} finally {
		await tv.close();
	}
});

// The PR's frames: T03_SHOTS=<dir> writes them; any other run skips this.
test('frames: the five states at ×1 and ×1.3, with a host', async ({ world, browser }) => {
	const dir = process.env.T03_SHOTS;
	test.skip(!dir, 'T03_SHOTS not set');
	const shots: [string, string][] = [
		['theo', 'T-03'],
		['crowd8', 'T-03/duet'],
		['theo', 'T-03/room'],
		['late', 'T-03/last'],
		['theo', 'T-03/calling']
	];
	for (const scale of TV_SCALES) {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-03', scale });
		try {
			for (const [at, state] of shots) {
				await tv.load(at as 'theo', state, { host: 'alex' });
				await tv.page.waitForTimeout(400);
				await tv.page.screenshot({ path: `${dir}/t03-${at}-${state.replace('/', '-')}-x${scale}.png` });
			}
		} finally {
			await tv.close();
		}
	}
});
