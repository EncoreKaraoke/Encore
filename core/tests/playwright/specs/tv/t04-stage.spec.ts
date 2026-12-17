// ENC-TVS-604 slice 1 (T-04 section 11): the mid-song lyric stage on the new TV, previewed, at fixture moments, on a
// build. The fixture door serves the turn's lyrics (party.js's lines, one every 4.5 s) and plays the song on from the
// load, off the server's playhead. The §8 traces are tests/playwright/specs/tv-perf/t04.perf.ts.
import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import {
	caseName,
	FRAME_USERS_MARK,
	frameUsers,
	tvBudget,
	tvQuality,
	TV_BUDGET,
	TV_SCALES,
	TV_VIEWPORT
} from '../../world/tv';
import { screenBudget } from '../../world/tv-budgets';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { openTvRoom, soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = 'main.scene[data-screen="T-04"]';
const cur = (page: Page) => page.locator(`${STAGE} .ly[data-role="cur"]:not(.instrumental)`);

/** A paused fill holds still where the song stopped (#3800): an inline scaleX in [0, 1), the same a moment later.
 *  The band has no time text to read it against (DL-OWN-24). */
async function expectHeldAtSongTime(page: Page): Promise<void> {
	const held = () =>
		page.evaluate((stage) => {
			const s = /^scaleX\(([\d.e-]+)\)$/.exec(
				document.querySelector<HTMLElement>(`${stage} footer .fill`)?.style.transform ?? ''
			);
			return s ? Number(s[1]) : null;
		}, STAGE);
	const at = await held();
	expect(at, 'a held still scaleX').not.toBeNull();
	expect(at!).toBeGreaterThanOrEqual(0);
	expect(at!).toBeLessThan(1);
	await page.waitForTimeout(500);
	expect(await held(), 'the held fill moved').toBe(at);
}

// #4149: the stage that powers down as the room moves to the next intro shows its own moment to the end: its bottom
// band (time, Next up) never takes the next turn's line.
test('T-04 powering down keeps its own bottom band', async ({ world, browser }) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-04', motion: 'no-preference' });
	try {
		const band = tv.page.locator(`${STAGE} footer`);
		await expect(band).toBeVisible();
		const before = (await band.textContent())?.replace(/\d+:\d\d \//, '');
		await tv.page.evaluate(() => {
			const seen: string[] = [];
			(window as unknown as { __seen: string[] }).__seen = seen;
			const tick = () => {
				const f = document.querySelector('main.scene[data-screen="T-04"] footer');
				if (!f) return;
				seen.push(f.textContent?.replace(/\d+:\d\d \//, '') ?? '');
				requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		});
		await tv.load('jo', 'T-03');
		await expect(tv.page.locator('main.scene[data-screen="T-03"]')).toBeVisible();
		const seen = await tv.page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
		expect(seen.length, 'T-04 painted while it powered down').toBeGreaterThan(2);
		expect([...new Set(seen)]).toEqual([before]);
	} finally {
		await tv.close();
	}
});

async function open(browser: Browser, baseURL: string, q: string, scale = 1, device?: object) {
	const ctx = await browser.newContext({ baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	await ctx.addInitScript(soundOn);
	// This device's own settings (`enc-device`), read by app.html before the first paint.
	if (device) await ctx.addInitScript((d) => localStorage.setItem('enc-device', JSON.stringify(d)), device);
	if (scale !== 1)
		await ctx.addInitScript((s) => {
			document.addEventListener('DOMContentLoaded', () => {
				const st = document.createElement('style');
				st.textContent = `html{font-size:calc(min(100vw / 60, 100vh / 33.75) * ${s}) !important}`;
				document.head.append(st);
			});
		}, scale);
	const page = await ctx.newPage();
	// The stage plays the fixture's song: a tone, so the song clock runs off real audio.
	await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
	await page.goto(`/tv?ui=next&${q}`);
	await expect(page.locator(STAGE)).toBeVisible();
	await resumeStageAudio(page);
	await page.evaluate(() => document.fonts.ready);
	return { ctx, page };
}

const box = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) };
		});

test('T-04-AT-01: at theo the bands, the lane and the rows sit where the layout says', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await expect(cur(page)).toBeVisible();
		// Theo's song has a palette, so this stage (and its budget and paint checks) runs under the Song colours
		// wash, D-44's default: linear layers only (RoT §3.2.3).
		const wash = await page
			.locator('[data-tv-root] > .backdrop')
			.evaluate((el) => getComputedStyle(el).backgroundImage);
		expect(wash).toContain('linear-gradient');
		expect(wash).not.toContain('radial-gradient');
		const top = await box(page, `${STAGE} header`);
		expect(top.t).toBeGreaterThanOrEqual(26);
		expect(top.t).toBeLessThanOrEqual(28);
		// The band is as tall as its singer chip, as the prototype draws it (AT-01 as amended).
		const chip = await box(page, `${STAGE} header .chip`);
		expect(Math.abs(chip.t - top.t), 'the chip starts the band').toBeLessThanOrEqual(1);
		expect(Math.abs(top.b - chip.b), 'the band ends with the chip').toBeLessThanOrEqual(1);
		// #5644: the title and its artist after " - ".
		await expect(page.locator(`${STAGE} header .title .artist`)).toHaveText(/^ - \S/);
		// #3720: the artist's " - " keeps its leading space, which a flex item would strip: the dash is drawn apart.
		const gap = await page.locator(`${STAGE} header .title`).evaluate((el) => {
			const [song, artist] = [el.querySelector('.song')!, el.querySelector('.artist')!.firstChild!];
			const dash = document.createRange();
			dash.setStart(artist, 1);
			dash.setEnd(artist, 2);
			return dash.getBoundingClientRect().left - song.getBoundingClientRect().right;
		});
		expect(gap, 'a space before the dash').toBeGreaterThan(2);
		// A long artist is the one cut, with "…"; the song stays whole (the text is put back after).
		const cut = await page.locator(`${STAGE} header .title`).evaluate((el) => {
			const [song, artist] = [el.querySelector<HTMLElement>('.song')!, el.querySelector<HTMLElement>('.artist')!];
			const was = artist.textContent;
			artist.textContent = ` - ${'The Long Named Orchestra '.repeat(4)}`;
			const r = { song: song.scrollWidth > song.clientWidth, artist: artist.scrollWidth > artist.clientWidth };
			artist.textContent = was;
			return r;
		});
		expect(cut, 'only the artist is cut').toEqual({ song: false, artist: true });
		const row = await box(page, `${STAGE} footer .row`);
		expect(Math.abs(row.b - 513)).toBeLessThanOrEqual(1);
		const lane = await box(page, `${STAGE} .lane`);
		expect([lane.l, lane.r]).toEqual([762, 912]);
		const lyrics = await box(page, `${STAGE} .lyrics`);
		expect(lyrics.r - lyrics.l).toBe(698);
		expect(await cur(page).evaluate((el) => getComputedStyle(el).fontSize)).toBe('48px');
		const dim = page.locator(`${STAGE} .ly[data-role="next"]`);
		expect(await dim.evaluate((el) => getComputedStyle(el).fontSize)).toBe('32px');
		// The default `tvLyrics.lines` is '2': one behind and two ahead (T-04's owner decision, #2558).
		await expect(page.locator(`${STAGE} .ly`)).toHaveCount(4);
		// TVS-36: every text box inside the safe frame (not the wipe's sung copy, which moves under the row's clip).
		const SHOWN = '[data-screen="T-04"] :is(p, span):not(.ly-wipe, .ly-wipe *)';
		const out = await page.evaluate(
			(sel) =>
				[...document.querySelectorAll(sel)]
					.map((el) => el.getBoundingClientRect())
					.filter((r) => r.width > 0 && (r.left < 47.5 || r.right > 912.5 || r.top < 26.5 || r.bottom > 513.5)).length,
			SHOWN
		);
		expect(out).toBe(0);
	} finally {
		await ctx.close();
	}
});

const T04 = TV_SCREENS.find((s) => s.id === 'T-04')!;

for (const scale of TV_SCALES)
	test(`T-04-AT-02 at ×${scale}: every state, crowd and host fits; the lyric lines always show`, async ({
		browser,
		world
	}) => {
		test.setTimeout(240_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', scale });
		await tv.page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
		await watchQuality(tv.page);
		try {
			const failures: string[] = [];
			for (const { state, at, c } of tvRuns(T04).filter((r) => r.c.scale === scale)) {
				await tv.load(at, state.state, { host: c.host });
				await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
				const where = `${state.name} at ${caseName(c)}`;
				for (const f of await tvQuality(tv.page)) failures.push(`${where}: ${f}`);
				const stage = tv.page.locator('[data-screen-part="T-04"]');
				if (
					state.state !== 'T-04/nolyrics' &&
					!(await stage.locator('.ly[data-role="cur"], .ly[data-role="next"]').count())
				)
					failures.push(`${where}: no lyric line`);
				// Whether Next up shows is D-44's `tvOnScreen.next` (tv-onscreen.spec.ts), not the fit's.
			}
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await tv.close();
		}
	});

test('T-04-AT-03: a line over 38 characters is two rows; the lane shows its static foot', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		// #3590: the first line (37 characters) is one row; the next (39) is two. No fixture line is over two rows'
		// width, so none is three (#5641).
		await expect(cur(page).locator('.row')).toHaveCount(1);
		await expect(page.locator(`${STAGE} .ly[data-role="next"] .row`)).toHaveCount(2);
		const rows = await page
			.locator(`${STAGE} .ly`)
			.evaluateAll((ps) => ps.map((p) => p.querySelectorAll('.row').length));
		expect(rows.every((n) => n >= 1 && n <= 2)).toBe(true);
		await expect(page.locator(`${STAGE} .lane .foot svg`)).toHaveCount(1);
		expect(await page.locator(`${STAGE} .lane`).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-03 at 1.3: the far-ahead line gives way first; current and next always stay', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=duet', 1.3);
	try {
		await expect(cur(page)).toBeVisible();
		await expect(page.locator(`${STAGE} .ly[data-role="next"]`)).toBeVisible();
		// At ×1.3 the duet's stack doesn't fit once its lines are in (from the first line change): something gives way.
		const folded = page.locator(`${STAGE} .ly[data-fit="hidden"]`);
		await expect.poll(() => folded.count(), { timeout: 15_000 }).toBeGreaterThan(0);
		const hidden = await folded.evaluateAll((ps) => ps.map((p) => p.getAttribute('data-role')));
		// The far-ahead line went before the previous one.
		if (hidden.includes('prev')) expect(hidden).toContain('far');
		expect(hidden).not.toContain('cur');
		expect(hidden).not.toContain('next');
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-04, AT-17: over 30 s the stack mutates only at the swaps; no custom-property writes', async ({
	browser,
	world
}) => {
	test.setTimeout(90_000);
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await expect(cur(page)).toBeVisible();
		const seen = await page.evaluate(async () => {
			const stack = document.querySelector('[data-screen="T-04"] .lyrics')!;
			const batches: { swap: boolean }[] = [];
			let props = 0;
			const real = CSSStyleDeclaration.prototype.setProperty;
			CSSStyleDeclaration.prototype.setProperty = function (...a: Parameters<typeof real>) {
				if (a[0].startsWith('--')) props++;
				return real.apply(this, a);
			};
			let built = 0;
			const mo = new MutationObserver((records) => {
				const roles = records.some((r) => r.type === 'attributes' && r.attributeName === 'data-role');
				for (const r of records)
					for (const n of r.addedNodes) if (n instanceof HTMLElement && n.matches('p.ly')) built++;
				batches.push({ swap: roles || records.some((r) => r.type === 'childList') });
			});
			mo.observe(stack, { subtree: true, childList: true, attributes: true, characterData: true });
			// AT-17's 30 s: the lines are 4 s long with a 0.5 s gap, so six or seven line changes.
			await new Promise((r) => setTimeout(r, 30_000));
			mo.disconnect();
			CSSStyleDeclaration.prototype.setProperty = real;
			// The fit pass folds in the swap's own task, so its writes are in the swap's batch: no other batch at all. (A
			// window of a frame around each swap let a second fold a frame later pass, and flaked when that frame ran late.)
			const swaps = batches.filter((b) => b.swap).length;
			const stray = batches.filter((b) => !b.swap).length;
			return { swaps, stray, props, built };
		});
		expect(seen.stray, 'nothing changes between line changes').toBe(0);
		expect(seen.props).toBe(0);
		expect(seen.swaps).toBeGreaterThanOrEqual(6);
		// One new far-ahead <p class="ly"> per line entered: 30 s of 4.5 s lines is at most seven, and one more.
		expect(seen.built).toBeLessThanOrEqual(8);
	} finally {
		await ctx.close();
	}
});

// TV-70: no blur on the lyric layers, and no text effect that would paint per frame.
test('T-04-AT-17: every lyric row and its wipe pair has no text shadow, filter, mask or text clip', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await expect(cur(page)).toBeVisible();
		const bad = await page.evaluate(() =>
			[...document.querySelectorAll('[data-screen="T-04"] :is(.ly, .ly-base, .ly-wipe, .ly-fill)')].flatMap((el) => {
				const cs = getComputedStyle(el);
				const clip = cs.getPropertyValue('background-clip') || cs.getPropertyValue('-webkit-background-clip');
				const set = {
					'text-shadow': cs.textShadow,
					filter: cs.filter,
					'mask-image': cs.getPropertyValue('mask-image') || cs.getPropertyValue('-webkit-mask-image')
				};
				const out = Object.entries(set)
					.filter(([, v]) => v && v !== 'none')
					.map(([k, v]) => `${el.className}: ${k} ${v}`);
				return clip.includes('text') ? [...out, `${el.className}: background-clip ${clip}`] : out;
			})
		);
		expect(await page.locator(`${STAGE} .ly-wipe`).count()).toBeGreaterThan(0);
		expect(bad).toEqual([]);
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-04: one clip-and-mirror pair on the lit row, transform only; none on the other rows', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await expect(cur(page)).toBeVisible();
		await page.waitForTimeout(800);
		const anims = await page.evaluate(() =>
			document.getAnimations().map((a) => {
				const e = a.effect as KeyframeEffect;
				const t = e.target as HTMLElement;
				return {
					cls: [...t.classList].find((c) => c.startsWith('ly-') || c === 'fill') ?? '',
					role: t.closest('.ly')?.getAttribute('data-role') ?? null,
					props: [...new Set(e.getKeyframes().flatMap((k) => Object.keys(k)))].filter(
						(k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k)
					)
				};
			})
		);
		const lyric = anims.filter((a) => a.cls.startsWith('ly-'));
		expect(lyric.map((a) => a.cls).sort()).toEqual(['ly-fill', 'ly-wipe']);
		expect(lyric.every((a) => a.role === 'cur' && a.props.join() === 'transform')).toBe(true);
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-05: Next up names Jo at theo; the finale is the last song; the last 20 s say Get ready', async ({
	browser,
	world
}) => {
	// Up next all song (D-44 `next: always`): the states keep the default, near the end (DL-BLD-176).
	const theo = await open(browser, world.baseURL, 'at=theo&next=always');
	try {
		await expect(theo.page.locator(`${STAGE} .next`)).toContainText('Jo');
	} finally {
		await theo.ctx.close();
	}
	// The other moments: Jo's turn is followed by Priya and Mina's duet, and the duet by Sam.
	for (const [at, names] of [
		['jo', ['Priya', 'Mina']],
		['duet', ['Sam']]
	] as const) {
		const o = await open(browser, world.baseURL, `at=${at}&next=always`);
		try {
			for (const n of names) await expect(o.page.locator(`${STAGE} .next`), at).toContainText(n);
		} finally {
			await o.ctx.close();
		}
	}
	const finale = await open(browser, world.baseURL, 'at=finale&next=always');
	try {
		await expect(finale.page.locator(`${STAGE} .next`)).toHaveText('Last song of the night');
	} finally {
		await finale.ctx.close();
	}
	const soon = await open(browser, world.baseURL, 'at=theo&state=T-04/soon');
	try {
		// The brighten is motion: read it with motion on (the project runs reduced, where it doesn't run, #4757).
		await soon.page.emulateMedia({ reducedMotion: 'no-preference' });
		const pill = soon.page.locator(`${STAGE} .next`);
		await expect(pill).toHaveAttribute('data-soon', '');
		// The looks switch by opacity and aria-hidden, not visibility (#3604).
		const ready = pill.locator('.label[data-look="ready"]');
		await expect(ready).toHaveCSS('opacity', '0.999');
		await expect(ready).not.toHaveAttribute('aria-hidden');
		await expect(ready).toHaveText('Get ready');
		// One finite brighten of at most 1.2 s (read off the style, so one that already ran still counts), then none.
		const brighten = await pill.locator('.overlay').evaluate((el) => {
			const s = getComputedStyle(el);
			return {
				names: s.animationName.split(','),
				count: s.animationIterationCount,
				sec: parseFloat(s.animationDuration)
			};
		});
		// Svelte scopes the keyframes' name (`svelte-<hash>-brighten`).
		expect(brighten.names, 'one brighten').toHaveLength(1);
		expect(brighten.names[0]).toMatch(/brighten$/);
		expect(brighten.count).toBe('1');
		expect(brighten.sec).toBeLessThanOrEqual(1.2);
		await soon.page.waitForTimeout(1500);
		expect(await pill.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
	} finally {
		await soon.ctx.close();
	}
	// #4757: reduced motion, from the media query or the TV's own setting, swaps Get ready at once, with no flicker.
	for (const how of ['media', 'setting'] as const) {
		const still = await open(
			browser,
			world.baseURL,
			'at=theo&state=T-04/soon',
			1,
			how === 'setting' ? { v: 1, reduceMotion: true } : undefined
		);
		try {
			if (how === 'media') await still.page.emulateMedia({ reducedMotion: 'reduce' });
			const pill = still.page.locator(`${STAGE} .next`);
			await expect(pill).toHaveAttribute('data-soon', '');
			const overlay = pill.locator('.overlay');
			await expect(overlay, how).toHaveCSS('animation-name', 'none');
			await expect(overlay, how).toHaveCSS('opacity', '0.999');
		} finally {
			await still.ctx.close();
		}
	}
});

test('T-04-AT-05: at crowd8#duet, Next up never names the two on stage', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=crowd8&state=T-04/duet&next=always');
	try {
		// The two are on stage first, so the check below can't pass on a fixture that lost them.
		await expect(page.locator(`${STAGE} header`)).toContainText('Bartholomew');
		await expect(page.locator(`${STAGE} header`)).toContainText('Anne-Marie');
		await expect(page.locator(`${STAGE} .next`)).toBeVisible();
		await expect(page.locator(`${STAGE} .next`)).not.toContainText(/Bartholomew|Anne-Marie/);
	} finally {
		await ctx.close();
	}
});

test('T-04 (#4303, TVS-20, DL-BLD-314): the lock chip sits just before the join mark; no lock, no chip', async ({
	browser,
	world
}) => {
	// Alex holds Skip and the TV look locked (the prototype's preset).
	const hosted = await open(browser, world.baseURL, 'at=theo&host=alex&state=locked-skip');
	try {
		const chip = hosted.page.locator(`${STAGE} footer [data-host]`);
		await expect(chip).toBeVisible();
		// The padlock alone: no name, no "is host"; the lock line is its name.
		await expect(chip).toHaveText('');
		await expect(chip).toHaveAttribute('aria-label', 'Skip, Settings locked');
		await expect(hosted.page.locator(`${STAGE} footer`)).not.toContainText('Alex');
		const [c, j] = [await chip.boundingBox(), await hosted.page.locator(`${STAGE} footer .join`).boundingBox()];
		expect(c!.x + c!.width, 'before the join mark').toBeLessThanOrEqual(j!.x);
		// Its row in the band: the chip and the join mark share a line.
		expect(Math.abs(c!.y + c!.height / 2 - (j!.y + j!.height / 2))).toBeLessThan(j!.height / 2);
	} finally {
		await hosted.ctx.close();
	}
	// R4C-26: at ×1.3 the lock chip shows only while Next up's title keeps 8 em or its whole width; it is ≈ 45 wide, so
	// it gives way only to a long title (T-04 §3 width check).
	const big = await open(browser, world.baseURL, 'at=theo&host=alex&state=locked-skip&next=always', 1.3);
	try {
		await expect(big.page.locator(`${STAGE} .next`)).toBeVisible();
		const fits = await big.page.locator(`${STAGE} footer`).evaluate((f) => {
			const chip = f.querySelector<HTMLElement>('.host-slot');
			const title = f.querySelector<HTMLElement>('.song-copy[data-look="next"]');
			if (!chip || chip.hidden || !title) return true;
			const em = parseFloat(getComputedStyle(title).fontSize);
			return title.scrollWidth <= title.clientWidth + 0.5 || title.clientWidth >= 8 * em;
		});
		expect(fits, 'the lock chip leaves Next up 8 em or its whole title').toBe(true);
	} finally {
		await big.ctx.close();
	}
	// A host with nothing locked, and no host: nothing in the band.
	for (const q of ['at=theo&host=alex', 'at=theo&host=none']) {
		const none = await open(browser, world.baseURL, q);
		try {
			await expect(none.page.locator(`${STAGE} footer .join`)).toBeVisible();
			await expect(none.page.locator(`${STAGE} footer [data-host]`), q).toHaveCount(0);
		} finally {
			await none.ctx.close();
		}
	}
});

test('T-04-AT-06: a cheer wave rises one chip at a time, the rest as +N; the lyrics never move', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	// TVS-40 `reactions=30`: the fixture door sends the song's newest 8 bursts every second, all new each time.
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30');
	try {
		await expect(cur(page)).toBeVisible();
		const lyrics = await box(page, `${STAGE} .lyrics`);
		const seen = await page.evaluate(async () => {
			const lane = document.querySelector('[data-screen="T-04"] .lane')!;
			let most = 0;
			let elements = 0;
			const more = new Set<string>();
			const end = performance.now() + 5_000;
			while (performance.now() < end) {
				const chips = lane.querySelectorAll('.chip');
				elements = Math.max(elements, chips.length);
				most = Math.max(most, lane.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length);
				for (const m of lane.querySelectorAll('.chip .more')) more.add(m.textContent ?? '');
				await new Promise((r) => setTimeout(r, 100));
			}
			return { most, elements, more: [...more] };
		});
		expect(seen.most, 'one chip in flight at base').toBeLessThanOrEqual(1);
		expect(seen.elements, 'reaction elements').toBeLessThanOrEqual(1);
		// A wave merges: a chip carries the cheers that waited as "+N", N at most the buffer's 7 others.
		expect(seen.more.length).toBeGreaterThan(0);
		expect(seen.more.every((m) => /^\+[1-7]$/.test(m))).toBe(true);
		expect(await box(page, `${STAGE} .lyrics`)).toEqual(lyrics);
		// The flight is transform and opacity only, and every chip animation is finite.
		const props = await page.evaluate(() =>
			document
				.querySelector('[data-screen="T-04"] .lane')!
				.getAnimations({ subtree: true })
				.flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k)))
		);
		expect(
			props.filter((p) => !['offset', 'computedOffset', 'easing', 'composite', 'transform', 'opacity'].includes(p))
		).toEqual([]);
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-06 (a): with no cheers the lane is still there, at 762 → 912 with its foot; the lyrics are 698 wide', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=0');
	try {
		await expect(cur(page)).toBeVisible();
		const lane = await box(page, `${STAGE} .lane`);
		expect([lane.l, lane.r]).toEqual([762, 912]);
		await expect(page.locator(`${STAGE} .lane .foot svg`)).toHaveCount(1);
		await expect(page.locator(`${STAGE} .lane .chip`)).toHaveCount(0);
		const lyrics = await box(page, `${STAGE} .lyrics`);
		expect(lyrics.r - lyrics.l).toBe(698);
	} finally {
		await ctx.close();
	}
});

// UI-TENETS: reduced motion, the system's or this device's own (`enc-device`), cuts the motion: the chip appears and
// goes as a static update, with no rise and no fade (T-04 §8, #5006).
for (const source of ['system', 'device'] as const)
	test(`T-04 reduced motion (${source}): a cheer chip appears with no motion`, async ({ browser, world }) => {
		const device = source === 'device' ? { v: 1, reduceMotion: true } : undefined;
		const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30', 1, device);
		try {
			if (source === 'system') await page.emulateMedia({ reducedMotion: 'reduce' });
			await expect(cur(page)).toBeVisible();
			const chip = page.locator(`${STAGE} .lane .flight`).first();
			await expect(chip).toBeVisible({ timeout: 10_000 });
			expect(await chip.evaluate((el) => el.getAnimations().length), 'the chip animates').toBe(0);
			// It still goes after the flight's time (the next one, 30 a second, takes its place).
			const shown = await chip.elementHandle();
			await expect.poll(() => shown!.evaluate((el) => el.isConnected), { timeout: 5_000 }).toBe(false);
		} finally {
			await ctx.close();
		}
	});

// The ledger (TVS-28a): the lit row's wipe pair (one), the progress fill, the one flourish (here Get ready's brighten,
// whose overlay sits under the pill's text, so the text is one more for overlap; the chip waits its turn).

test('T-04-AT-09: a wave, a notice entering and Get ready inside one second stay within 4 layers', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	// The last 20 s (Get ready brightens once), the host's lock notice entering, and 30 cheers a second, all at load,
	// with the lock chip in the band (TVS-20; it shows only while a control is locked, DL-BLD-314).
	const q = 'at=theo&host=alex&state=T-04/soon,T-04/notice,locked-skip&reactions=30';
	const { ctx, page } = await open(browser, world.baseURL, q);
	try {
		await expect(page.locator(`${STAGE} .next`)).toHaveAttribute('data-soon', '');
		await expect(page.locator(`${STAGE} footer [data-host]`)).toBeVisible();
		// Sample the layer tree through the brighten, the notice's fade and the first chips.
		expect(await tvBudget(page, { maxLayers: TV_BUDGET.layers, sampleMs: 3_000 })).toEqual([]);
	} finally {
		await ctx.close();
	}
});

// #3857: the scene's power-down (240 ms) and flicker-on (1.2 s) run on the screen's own layers, so the commonest scene
// change of the night, the stage and the next intro both ways, stays within T-04's row the whole time.
for (const [from, to] of [
	['T-04', 'T-03'],
	['T-03', 'T-04']
] as const) {
	test(`T-04 scene change ${from} → ${to}: within T-04's layers through the power-down and flicker-on`, async ({
		browser,
		world
	}) => {
		// The worst case: D-48 glow-flicker on (T-04's ring and T-03's dot ring flicker as they arrive, #4132) and the
		// cheer wave running through the change. The scene's flicker takes the flourish slot (TVS-28b), so neither the
		// ring's flicker nor a cheer chip is a fifth layer.
		const busy = { extras: 'glow-flicker', reactions: '30' };
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'jo',
			state: from,
			overrides: busy,
			motion: 'no-preference'
		});
		try {
			await expect(tv.page.locator(`main.scene[data-screen="${from}"]`)).toBeVisible();
			// Past the first screen's own arrival (its ring flicker, 1.2 s), so the sample sees only the change.
			await tv.page.waitForTimeout(2_000);
			// The sample starts first and runs past both halves; the change lands inside it.
			const sample = tvBudget(tv.page, { ...screenBudget('T-04'), sampleMs: 2_500 });
			await tv.page.waitForTimeout(300);
			await tv.load('jo', to, busy);
			await expect(tv.page.locator(`main.scene[data-screen="${to}"]`)).toBeVisible();
			expect(await sample).toEqual([]);
		} finally {
			await tv.close();
		}
	});
}

// TVS-27: the beat dots are one loop on one element; with motion on they cost one layer, not four.
test('T-04 beat dots, motion on: one infinite animation, on the group, in place', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		const beat = page.locator(`${STAGE} .beat`);
		await expect(beat).toBeVisible();
		await expect(beat.locator('i')).toHaveCount(4);
		const loops = await beat.evaluate((el) =>
			el.getAnimations({ subtree: true }).map((a) => {
				const effect = a.effect as KeyframeEffect;
				const props = new Set(effect.getKeyframes().flatMap((k) => Object.keys(k)));
				for (const k of ['offset', 'computedOffset', 'easing', 'composite']) props.delete(k);
				return {
					group: effect.target === el,
					iterations: effect.getComputedTiming().iterations,
					props: [...props].sort(),
					// In place: no keyframe translates (a dot moving across the band cost main-thread frames).
					moves: effect.getKeyframes().some((k) => /translate/.test(String(k.transform ?? '')))
				};
			})
		);
		expect(loops).toEqual([{ group: true, iterations: Infinity, props: ['opacity', 'transform'], moves: false }]);
	} finally {
		await ctx.close();
	}
});

// T-04 §8 (#5040 ruling): the dots pulse on the song's beat, so a song with no tempo draws none.
test('T-04 beat dots: a song with no bpm draws no dots', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&state=T-04/no-tempo');
	try {
		await expect(page.locator(`${STAGE} footer .track`)).toHaveCount(1);
		await expect(page.locator(`${STAGE} .beat`)).toHaveCount(0);
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-13: a warm second load paints and starts the first lit wipe in under 1.5 s', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await expect(cur(page)).toBeVisible();
		// Caches primed by the first load; the second is the one TVS-44 times, from its navigation start.
		await page.reload();
		await expect(page.locator(STAGE)).toBeVisible();
		await resumeStageAudio(page);
		const ms = await page.waitForFunction(() => performance.getEntriesByName('enc:first-lyric')[0]?.startTime, null, {
			timeout: 5_000
		});
		expect(await ms.jsonValue()).toBeLessThan(1_500);
	} finally {
		await ctx.close();
	}
});

test('T-04 late at night: the lane keeps its foot and floats no chips', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30&phase=late');
	try {
		await expect(cur(page)).toBeVisible();
		await page.waitForTimeout(2_500);
		await expect(page.locator(`${STAGE} .lane .chip`)).toHaveCount(0);
		await expect(page.locator(`${STAGE} .lane .foot svg`)).toHaveCount(1);
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-07: paused shows the band with who paused, no beat dots, and the wipe held still', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&state=T-04/paused');
	try {
		// T-06's band only: the stage draws no second "Paused by" line.
		const band = page.locator('[data-region="band"][data-band="paused"]');
		await expect(band).toContainText('Paused by');
		// tv.js `actor('sam')`: Sam is here at theo (#2909).
		await expect(band).toContainText('Sam');
		await expect(page.locator(`${STAGE} .stage`).getByText('Paused by')).toHaveCount(0);
		await expect(page.locator(`${STAGE} .beat`)).toHaveCount(0);
		// Held (#3800): no wipe or progress animation, so no layer; the fill stays where it stopped as an inline scaleX.
		const held = () =>
			page.evaluate(() => ({
				anims: document
					.getAnimations()
					.filter((a) => ((a.effect as KeyframeEffect).target as Element).matches('.ly-wipe, .ly-fill, .fill')).length,
				fill: document.querySelector<HTMLElement>('footer .fill')?.style.transform ?? ''
			}));
		await expect.poll(held).toEqual({ anims: 0, fill: expect.stringMatching(/^scaleX\(/) });
		await expect(() => expectHeldAtSongTime(page)).toPass({ timeout: 2_000 });

		// Resume: the band is gone within 250 ms of the room's frame reaching the TV (the server's own time isn't the
		// TV's to count). Every socket frame and the band's removal are stamped on the page's clock.
		await page.addInitScript(() => {
			const w = window as unknown as { frames: number[] };
			w.frames = [];
			const Real = WebSocket;
			window.WebSocket = class extends Real {
				constructor(...a: ConstructorParameters<typeof Real>) {
					super(...a);
					this.addEventListener('message', (e) => w.frames.push(e.timeStamp));
				}
			};
		});
		await page.reload();
		await resumeStageAudio(page);
		await expect(band).toContainText('Paused by');
		const sent = await page.evaluate(() => {
			const w = window as unknown as { gone: number };
			w.gone = 0;
			new MutationObserver(() => {
				if (!w.gone && !document.querySelector('[data-region="band"][data-band="paused"]')) w.gone = performance.now();
			}).observe(document.body, { subtree: true, childList: true });
			return performance.now();
		});
		await page.request.post('/api/dev/fixture', { data: { at: 'theo' } });
		await expect(band).toHaveCount(0);
		const { frames, gone } = await page.evaluate(() => {
			const w = window as unknown as { frames: number[]; gone: number };
			return { frames: w.frames, gone: w.gone };
		});
		expect(gone).toBeGreaterThan(0);
		// The first frame after the resume was sent: the earliest the TV could know (so the bound is never generous).
		const frame = frames.find((f) => f > sent);
		expect(frame, 'a room frame came before the band went').toBeDefined();
		expect(frame!).toBeLessThanOrEqual(gone);
		expect(gone - frame!, 'band gone after the resume frame, ms').toBeLessThanOrEqual(250);
	} finally {
		await ctx.close();
	}
});

test('T-04 paused: the Paused band wins; a notice that came meanwhile waits, then shows for its 5 s on resume', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&state=T-04/paused,T-04/notice');
	try {
		const band = page.locator('[data-region="band"][data-band="paused"]');
		await expect(band).toContainText('Paused by');
		// Under the band the top band shows no notice.
		await expect(page.locator(`${STAGE} header .notice`)).toHaveCount(0);
		// Past the notice's own 5 s, still paused: it was never seen, so it must not be lost.
		await page.waitForTimeout(6_000);
		await page.request.post('/api/dev/fixture', { data: { at: 'theo' } });
		await expect(band).toHaveCount(0);
		await expect(page.locator(`${STAGE} header .notice`)).toBeVisible();
		// Its whole window from the resume, then it goes.
		await expect(page.locator(`${STAGE} header .notice`)).toHaveCount(0, { timeout: 8_000 });
		await expect(page.locator(`${STAGE} header .title`)).toBeVisible();
	} finally {
		await ctx.close();
	}
});

test('T-04 at ×1.3: a TV that loads paused fits again when the song resumes', async ({ browser, world }) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', scale: 1.3 });
	await tv.page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
	await watchQuality(tv.page);
	try {
		await tv.load('crowd3', 'T-04/paused', { host: 'none' });
		await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
		await tv.load('crowd3', undefined, { host: 'none' });
		await expect(tv.page.locator('[data-region="band"][data-band="paused"]')).toHaveCount(0);
		const cut = (await tvQuality(tv.page)).filter((f) => f.includes('clipped-text') || f.includes('overlap'));
		expect(cut, cut.join('\n')).toEqual([]);
	} finally {
		await tv.close();
	}
});

test('T-04-AT-08: no focusable control; the D-pad leaves focus on body and Back is never handled', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		const focusable = await page
			.locator(`${STAGE} :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))`)
			.count();
		expect(focusable).toBe(0);
		for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']) await page.keyboard.press(key);
		expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
		const prevented = await page.evaluate(() =>
			['Escape', 'Backspace'].map((key) => {
				const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
				document.dispatchEvent(e);
				return e.defaultPrevented;
			})
		);
		expect(prevented).toEqual([false, false]);
	} finally {
		await ctx.close();
	}
});

// T-04 §8: nothing is promoted for overlap with the running wipe or progress (it was the track and the middle, as one
// 864×373 layer, while the track's z-index painted it after the middle).
test('T-04 §8: mid-song with motion on, no layer is promoted for overlap', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await expect(cur(page)).toBeVisible();
		await page.waitForTimeout(1_000);
		const cdp = await ctx.newCDPSession(page);
		let layers: { layerId: string }[] = [];
		cdp.on('LayerTree.layerTreeDidChange', (e) => void (e.layers && (layers = e.layers)));
		await cdp.send('LayerTree.enable');
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		await page.waitForTimeout(500);
		const reasons = await Promise.all(
			layers.map((l) =>
				cdp
					.send('LayerTree.compositingReasons', { layerId: l.layerId })
					.then((r) => r.compositingReasonIds ?? [])
					.catch(() => [] as string[])
			)
		);
		expect(reasons.flat().filter((r) => /overlap/i.test(r))).toEqual([]);
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-09: budgets while each row of a two-row line wipes: DOM under 250, at most 4 layers', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		// The second line (39 characters, two rows since #3590) is the first two-row one. Each row is measured while its
		// own wipe runs (a row's pair exists only while it is lit), so a slow load can't shift the samples.
		await expect(cur(page).locator('.row')).toHaveCount(2, { timeout: 15_000 });
		const wiping = (n: number) =>
			cur(page)
				.locator('.row')
				.nth(n)
				.locator('.ly-wipe')
				.evaluate((el) => el.getAnimations().some((a) => a.playState === 'running'));
		for (const n of [0, 1]) {
			await expect.poll(() => wiping(n), { timeout: 10_000 }).toBe(true);
			expect(await page.evaluate(() => document.querySelectorAll('*').length)).toBeLessThanOrEqual(250);
			expect(await tvBudget(page), `row ${n + 1}`).toEqual([]);
		}
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-09: DOM stays under 250 at crowd20 with a 200-long line, and at a duet at 1.3', async ({
	browser,
	world
}) => {
	for (const [q, scale] of [
		['at=crowd20&line=200&host=alex&state=locked-skip', 1],
		['at=duet&host=alex&state=locked-skip', 1.3]
	] as const) {
		const { ctx, page } = await open(browser, world.baseURL, q, scale);
		try {
			await expect(cur(page)).toBeVisible();
			// The lock chip's slot is in the band, shown or given way (TVS-20, DL-BLD-314).
			await expect(page.locator(`${STAGE} footer .host-slot`), q).toHaveCount(1);
			expect(await page.evaluate(() => document.querySelectorAll('*').length), q).toBeLessThanOrEqual(250);
		} finally {
			await ctx.close();
		}
	}
});

test('T-04-AT-09: 2 frame users at base and 3 with beat-visualizer; finite animations ≤ 1.5 s; bands and stack contained', async ({
	browser,
	world
}, testInfo) => {
	const base = await open(browser, world.baseURL, 'at=theo');
	try {
		await expect(cur(base.page)).toBeVisible();
		expect(await frameUsers(base.page), 'frame.ts users at base').toBe(2);
		// With motion on, so the beat dots' loop runs too.
		await base.page.emulateMedia({ reducedMotion: 'no-preference' });
		await expect(base.page.locator(`${STAGE} .beat`)).toBeVisible();
		const anims = await base.page.evaluate(() =>
			document.getAnimations().map((a) => {
				const t = (a.effect as KeyframeEffect).getComputedTiming();
				const el = (a.effect as KeyframeEffect).target as Element | null;
				return {
					el: el?.className ?? '',
					running: a.playState === 'running',
					iter: t.iterations,
					ms: Number(t.duration)
				};
			})
		);
		// TVS-27: the beat dots' loop is the one infinite animation; the lyric wipes and the fill run the song's own
		// segment, so they are left out of the 1.5 s rule.
		const loops = anims.filter((a) => a.iter === Infinity);
		expect(loops.map((a) => a.el)).toEqual([expect.stringMatching(/\bbeat\b/)]);
		const short = anims.filter((a) => a.iter !== Infinity && !/\b(ly-wipe|ly-fill|fill)\b/.test(a.el));
		expect(short.filter((a) => a.ms > 1500)).toEqual([]);
		// Budgets block nothing until the UI is done (#2148): the running count is recorded, against its ≤ 4.
		const running = anims.filter((a) => a.running).length;
		testInfo.annotations.push({ type: 'T-04-AT-09 running animations', description: `${running} (budget ≤ 4)` });
		const contain = await base.page.evaluate(
			(stage) =>
				[`${stage} header.band`, `${stage} footer.band`, `${stage} .lyrics`].map(
					(s) => getComputedStyle(document.querySelector(s)!).contain
				),
			STAGE
		);
		expect(contain).toEqual(['layout paint', 'layout paint', 'layout paint']);
	} finally {
		await base.ctx.close();
	}
	const viz = await open(browser, world.baseURL, 'at=theo&extras=beat-visualizer&behind=viz');
	try {
		await expect(viz.page.locator(`${STAGE} canvas[data-viz="live"]`)).toBeVisible();
		expect(await frameUsers(viz.page), 'frame.ts users with beat-visualizer').toBe(3);
	} finally {
		await viz.ctx.close();
	}
});

test('T-04-AT-17: no frame callback comes and goes at a word boundary over 10 s of theo', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await expect(cur(page)).toBeVisible();
		// frame.ts marks every change in its count (FRAME_USERS_MARK), so a callback registered for a word (a fit pass,
		// a wipe step) shows as a count that comes and goes, even one dropped inside the task that added it. The newest
		// mark is the count at the start.
		const seen = await page.evaluate(
			(name) =>
				new Promise<number[]>((done) => {
					const detail = (e: PerformanceEntry | undefined) => Number((e as PerformanceMark | undefined)?.detail ?? 0);
					const users = new Set<number>([detail(performance.getEntriesByName(name, 'mark').at(-1))]);
					const add = (es: PerformanceEntryList) => es.forEach((e) => e.name === name && users.add(detail(e)));
					const watch = new PerformanceObserver((list) => add(list.getEntries()));
					watch.observe({ type: 'mark' });
					setTimeout(() => {
						add(watch.takeRecords());
						watch.disconnect();
						done([...users]);
					}, 10_000);
				}),
			FRAME_USERS_MARK
		);
		expect(seen).toEqual([2]);
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-18: a pause holds the fill still; a resume and a seek each re-make it once, linear scaleX', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		const fill = page.locator(`${STAGE} .fill`);
		const tag = () =>
			fill.evaluate((el) => {
				const a = el.getAnimations();
				return a.map((x) => ({
					id: x.id,
					state: x.playState,
					easing: (x.effect as KeyframeEffect).getTiming().easing
				}));
			});
		const still = () => fill.evaluate((el) => el.style.transform);
		const mark = (id: string) => fill.evaluate((el, id) => (el.getAnimations()[0]!.id = id), id);
		await expect.poll(async () => (await tag()).length).toBe(1);
		await fill.evaluate((el) => {
			const w = window as unknown as { styleWrites: string[] };
			w.styleWrites = [];
			// Each write's value before it: with the one after the last, every style the fill had.
			new MutationObserver((r) => r.forEach((x) => w.styleWrites.push(x.oldValue ?? ''))).observe(el, {
				attributes: true,
				attributeOldValue: true,
				attributeFilter: ['style']
			});
		});
		const writes = () => page.evaluate(() => (window as unknown as { styleWrites: string[] }).styleWrites);
		const post = (data: object) => page.request.post('/api/dev/fixture', { data });
		await mark('playing');
		// Paused (#3800): no animation, so no layer, and the fill held where it stopped (set again as the clock settles).
		await post({ at: 'theo', state: 'T-04/paused' });
		await expect.poll(async () => (await tag()).length).toBe(0);
		await expect(() => expectHeldAtSongTime(page)).toPass({ timeout: 2_000 });
		// Resume: the room playing again. Seek: the same moment loaded a minute later, so the playhead jumps.
		await post({ at: 'theo' });
		await expect.poll(async () => (await tag())[0]?.state).toBe('running');
		const resumed = await tag();
		expect(resumed).toEqual([expect.objectContaining({ easing: 'linear' })]);
		expect(resumed[0]!.id, 'a resume re-makes it').not.toBe('playing');
		expect(await still(), 'the still goes at the resume').toBe('');
		// Around the pause and the resume, the fill's only styles were a still scaleX and none.
		expect((await writes()).filter((s) => !/^(transform: scaleX\([\d.e-]+\);)?$/.test(s))).toEqual([]);
		await page.evaluate(() => ((window as unknown as { styleWrites: string[] }).styleWrites = []));
		await mark('resumed');
		await page.waitForTimeout(1500);
		expect((await tag())[0]!.id, 'nothing between the moments').toBe('resumed');
		await post({ at: 'theo', overrides: { clock: String(Date.now() + 60_000) } });
		await expect.poll(async () => (await tag())[0]?.id).not.toBe('resumed');
		expect(await tag()).toEqual([expect.objectContaining({ state: 'running', easing: 'linear' })]);
		expect(await writes(), 'playing, through the seek, no style write').toEqual([]);
	} finally {
		await ctx.close();
	}
});

test('T-04-AT-18: progress is one linear scaleX, no transition, never written while it plays; a pause holds it still', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		const fill = page.locator(`${STAGE} .fill`);
		const one = () =>
			fill.evaluate((el) =>
				el.getAnimations().map((a) => ({
					id: a.id,
					state: a.playState,
					easing: (a.effect as KeyframeEffect).getTiming().easing,
					props: (a.effect as KeyframeEffect).getKeyframes().map((k) => String(k.transform))
				}))
			);
		const [first] = await one();
		expect(first).toMatchObject({ state: 'running', easing: 'linear' });
		expect(first!.props.every((p) => p.startsWith('scaleX('))).toBe(true);
		expect(await fill.evaluate((el) => getComputedStyle(el).transitionProperty)).toBe('none');
		await fill.evaluate((el) => {
			el.getAnimations()[0]!.id = 'segment-1';
			(window as unknown as { styleWrites: number }).styleWrites = 0;
			new MutationObserver((r) => ((window as unknown as { styleWrites: number }).styleWrites += r.length)).observe(
				el,
				{ attributes: true, attributeFilter: ['style'] }
			);
		});
		await page.waitForTimeout(2500);
		const [same] = await one();
		expect(same!.id, 'the same animation over the segment').toBe('segment-1');
		expect(await page.evaluate(() => (window as unknown as { styleWrites: number }).styleWrites)).toBe(0);
		// The host pauses: the fixture door sends the paused room to the open TV. The segment ends: no animation, the
		// fill held as one inline scaleX (#3800).
		await page.request.post('/api/dev/fixture', { data: { at: 'theo', state: 'T-04/paused' } });
		await expect.poll(async () => (await one()).length).toBe(0);
		await expect(() => expectHeldAtSongTime(page)).toPass({ timeout: 2_000 });
	} finally {
		await ctx.close();
	}
});

test('T-04 no lyrics: Sing your heart out and the no-lyrics line, the title once: the top band, or here while it is covered', async ({
	browser,
	world
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&state=T-04/nolyrics');
	try {
		await expect(page.locator(`${STAGE} .none-title`)).toHaveCount(0);
		await expect(page.locator(`${STAGE} .none-sing`)).toHaveText('Sing your heart out');
		await expect(page.locator(`${STAGE} .none-line`)).toHaveText('No lyrics');
		await expect(page.locator(`${STAGE} .ly`)).toHaveCount(0);
	} finally {
		await ctx.close();
	}
	// While a room notice takes the top band's title place, the middle names the song; the Paused band sits over the
	// top band and leaves its title, so paused it is not repeated (#4788).
	for (const [over, shown] of [
		['T-04/notice', 1],
		['T-04/paused', 0]
	] as const) {
		const { ctx, page } = await open(browser, world.baseURL, `at=theo&state=T-04/nolyrics,${over}`);
		try {
			await expect(page.locator(`${STAGE} .none-line`)).toHaveText('No lyrics');
			await expect(page.locator(`${STAGE} .none-title`), over).toHaveCount(shown);
		} finally {
			await ctx.close();
		}
	}
});

// #5676 (T-04 AT-22 b, c; DL-BLD-196, DL-BLD-197): the fixture's breaks doc has a 27.5 s solo, a 9.5 s break and a 32 s
// outro. The row is the same whether or not the phones offer Skip; the outro has the last line above it and no next.
test('T-04-AT-22: a break reads the same short or long, the outro counts to the end, a skip lands 4 s before a line', async ({
	browser,
	world
}, testInfo) => {
	test.setTimeout(90_000);
	const row = (page: Page) => page.locator(`${STAGE} .ly.instrumental`);
	const ahead = (page: Page) => page.locator(`${STAGE} .ly:is([data-role="next"], [data-role="far"])`);
	const words = (page: Page) => row(page).evaluate((el) => (el.textContent ?? '').replace(/\d/g, '#'));
	const seen: string[] = [];
	for (const [state, name] of [
		['T-04/break', 'solo'],
		['T-04/break-short', 'short']
	] as const) {
		const { ctx, page } = await open(browser, world.baseURL, `at=theo&state=${state}`);
		try {
			// The music icon's row starts with a space.
			await expect(row(page)).toHaveText(
				name === 'solo' ? /^\s*Instrumental - 0:2[0-4]$/ : /^\s*Instrumental - 0:\d\d$/
			);
			seen.push(await words(page));
			await page.screenshot({ path: testInfo.outputPath(`tv-5676-${name}.png`) });
		} finally {
			await ctx.close();
		}
	}
	expect(seen[0], 'no hint and no extra word when Skip is offered').toBe(seen[1]);

	for (const [states, name] of [
		['T-04/outro', 'outro'],
		['T-04/outro,T-04/soon', 'outro-soon']
	] as const) {
		const { ctx, page } = await open(browser, world.baseURL, `at=theo&state=${states}`);
		try {
			await expect(row(page)).toHaveText(
				name === 'outro' ? /^\s*Instrumental - 0:(3[0-2]|29)$/ : /^\s*Instrumental - 0:1\d$/
			);
			await expect(ahead(page), 'nothing is built after the last line').toHaveCount(0);
			const last = page.locator(`${STAGE} .ly[data-role="prev"]`);
			await expect(last).toHaveCount(1);
			expect((await box(page, `${STAGE} .ly.instrumental`)).t).toBeGreaterThan(
				(await box(page, `${STAGE} .ly[data-role="prev"]`)).t
			);
			if (name === 'outro-soon') await expect(page.locator(`${STAGE} .next`)).toHaveAttribute('data-soon', '');
			await page.screenshot({ path: testInfo.outputPath(`tv-5676-${name}.png`) });
		} finally {
			await ctx.close();
		}
	}

	// (c) Just after Jo skipped the solo: the row counts the 4 s lead-in with the next line in view, and the notice
	// takes the song title's place in the top band, inside the stage's budgets.
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&state=T-04/skipped');
	try {
		await expect(row(page)).toHaveText(/^\s*Instrumental - 0:0[1-4]$/);
		await expect(page.locator(`${STAGE} .ly[data-role="next"]`)).toHaveCount(1);
		await expect(page.locator(`${STAGE} header .notice`)).toContainText('Jo');
		await expect(page.locator(`${STAGE} header .notice`)).toContainText('skipped the solo');
		await page.screenshot({ path: testInfo.outputPath('tv-5676-skipped.png') });
		expect(await tvBudget(page, { maxLayers: TV_BUDGET.layers, sampleMs: 1_500 })).toEqual([]);
	} finally {
		await ctx.close();
	}
});

// #3837 (#3936): only a 404 is a song with no lyrics. An error or no answer is a blip, tried again with backoff
// (lyrics-fetch.ts), and the region stays empty meanwhile; tv-lyrics-retry's probe shows the words come up after.
test('T-04: a 404 lyrics document is the no-lyrics state; an error or no answer is tried again, never "No lyrics"', async ({
	browser,
	world
}) => {
	for (const fail of ['404', '500', 'abort'] as const) {
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			let reads = 0;
			await ctx.route('**/api/tv/turns/*/lyrics', (r) => {
				reads++;
				return fail === 'abort' ? r.abort() : r.fulfill({ status: Number(fail), body: '' });
			});
			const page = await ctx.newPage();
			await page.addInitScript(soundOn);
			await page.goto('/tv?ui=next&at=theo');
			if (fail === '404') {
				await expect(page.locator(`${STAGE} .none-line`), fail).toHaveText('No lyrics');
			} else {
				// The first retry waits 1 s (LYRICS_RETRY_MS).
				await expect.poll(() => reads, { message: `${fail}: read again`, timeout: 10_000 }).toBeGreaterThan(1);
				await expect(page.locator(`${STAGE} .none-line`), fail).toHaveCount(0);
			}
			await expect(page.locator(`${STAGE} .ly`)).toHaveCount(0);
		} finally {
			await ctx.close();
		}
	}
});
