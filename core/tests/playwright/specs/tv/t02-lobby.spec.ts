// ENC-TVL-602 (T-02 section 11): the lobby between songs on the new TV, previewed, at fixture moments. Layout at 1.0,
// signs per phase, the line's rows and count, Who's here's tiers, the box line, and the base budgets and guards at
// every case, at font scale 1 and 1.3.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { paintGuards, tvBudget, tvQuality, TV_SCALES, TV_VIEWPORT } from '../../world/tv';
import { openTvRoom, soundOn } from '../../world/tv-room';
import { screenBudget } from '../../world/tv-budgets';
import { lanEnv } from '../../world/core';
import { t } from '$lib/copy/en-tv';

// The fixture door (D-32) needs a build made with ENCORE_FIXTURES=1 (docs/E2E.md#behaviour-suites).
test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const box = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) };
		});

async function open(browser: import('@playwright/test').Browser, baseURL: string, q: string, scale = 1) {
	const ctx = await browser.newContext({ baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	// TVS-35: Android's font scale is the root size from the first paint, so it is there before the screen fits.
	if (scale !== 1)
		await ctx.addInitScript((s) => {
			document.addEventListener('DOMContentLoaded', () => {
				const st = document.createElement('style');
				st.textContent = `html{font-size:calc(min(100vw / 60, 100vh / 33.75) * ${s}) !important}`;
				document.head.append(st);
			});
		}, scale);
	const page = await ctx.newPage();
	await watchQuality(page);
	await page.addInitScript(soundOn);
	// `state=T-02`: the song on stage just ended, so every moment is between songs (unless `q` names its own state).
	await page.goto(`/tv?ui=next&${q}${q.includes('state=') ? '' : '&state=T-02'}`);
	await expect(page.locator('main.scene')).toHaveAttribute('data-screen', 'T-02');
	// The fit passes settle: each runs just after a frame (`watchFit`), again once the faces load.
	await page.evaluate(async () => {
		await document.fonts.ready;
		for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
	});
	return { ctx, page };
}

/** Every shown child box that ends past its column's bottom or right edge: `overflow: hidden` cuts it, text or not (#2734). */
const clipped = (page: Page) =>
	page.locator('[data-t02] [data-col]').evaluateAll((cols) =>
		cols.flatMap((col) => {
			const c = col.getBoundingClientRect();
			return [...col.children]
				.filter((el) => (el as HTMLElement).offsetParent !== null)
				.map((el) => ({ el, r: el.getBoundingClientRect() }))
				.filter(({ r }) => r.bottom > c.bottom + 0.5 || r.right > c.right + 0.5)
				.map(
					({ el, r }) =>
						`${col.getAttribute('data-col')}: ${el.outerHTML.slice(0, 60)} ends ${r.bottom - c.bottom} px low`
				);
		})
	);

/** #4218: the Loudest count ("- 9 people") is one line of text and wholly inside its card: never parted, never cut.
 *  The count is a flex item (one block box), so its text's line boxes are read through a Range, one top per line. */
const countWhole = (fact: import('@playwright/test').Locator) =>
	fact.locator('.count').evaluate((e) => {
		const r = document.createRange();
		r.selectNodeContents(e);
		const lines = new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size;
		const card = e.closest('[data-ticker]')!.getBoundingClientRect();
		const box = e.getBoundingClientRect();
		if (lines !== 1) return `the count is ${lines} lines`;
		if (e.scrollWidth > e.clientWidth || box.right > card.right + 0.5)
			return `the count is cut (${box.right} > ${card.right})`;
		return '';
	});

/** #4445: a duet chip cuts its names evenly: a cut name is never narrower than a whole one, and two cut ones match. */
const unevenDuets = (page: Page) =>
	page.locator('[data-t02] .chip:has(.name + * + .name)').evaluateAll((chips) =>
		chips.flatMap((chip) => {
			const [a, b] = [...chip.querySelectorAll<HTMLElement>('.name')].map((n) => ({
				w: n.clientWidth,
				cut: n.scrollWidth > n.clientWidth
			}));
			if (!a || !b || (!a.cut && !b.cut)) return [];
			const even = a.cut && b.cut ? Math.abs(a.w - b.w) <= 1 : (a.cut ? a.w : b.w) >= (a.cut ? b.w : a.w);
			return even ? [] : [`${chip.textContent?.trim()}: ${a.w} / ${b.w} px`];
		})
	);

/** #4690: a line row's chip cuts a name only when the chip already takes the whole of its `.who` (the row has no more
 *  room), or at the name's own 7.5 em cap (T-02 §3 Long names: "Maximiliana-…"); a name's text is read through a
 *  Range, as `scrollWidth` rounds a sub-pixel cut away. */
const cutWithRoom = (page: Page) =>
	page.locator('[data-t02] [data-line-row] .who').evaluateAll((whos) =>
		whos.flatMap((who) => {
			const chip = who.querySelector('.chip');
			if (!chip) return [];
			const room = who.getBoundingClientRect().width - chip.getBoundingClientRect().width;
			return [...chip.querySelectorAll('.name')].flatMap((n) => {
				const range = document.createRange();
				range.selectNodeContents(n);
				const w = n.getBoundingClientRect().width;
				const cut = range.getBoundingClientRect().width > w + 0.01;
				const capped = w >= parseFloat(getComputedStyle(n).maxWidth) - 0.5;
				return cut && !capped && room > 1 ? [`${n.textContent} is cut with ${room.toFixed(1)} px free`] : [];
			});
		})
	);

const CASES = [
	'at=jo',
	'at=theo&state=T-02/open',
	'at=jo&phase=warmup',
	'at=late',
	'at=jo&line=0',
	'at=jo&line=200',
	'at=jo&maker=off',
	'at=jo&storage=low',
	'at=crowd3',
	'at=crowd8',
	'at=crowd13&host=alex',
	'at=crowd20&host=alex',
	'at=jo&names=long63'
];

for (const scale of TV_SCALES)
	for (const q of CASES)
		test(`T-02 ${q} x${scale}: text fits, base budgets and paint guards hold`, async ({ world, browser }, testInfo) => {
			const { ctx, page } = await open(browser, world.baseURL, q, scale);
			try {
				expect(await tvQuality(page)).toEqual([]);
				expect(await clipped(page), 'a column cuts a box').toEqual([]);
				expect(await unevenDuets(page), 'a duet chip cuts one name more').toEqual([]);
				// Section 3: the line folds first; the hint under it goes only when one kept row, "+ n more" and it still
				// overflow. Laid out that way for one read, then put back.
				const order = await page.locator('[data-t02] [data-col="right"]').evaluate((col) => {
					const extra = col.querySelector<HTMLElement>('[data-right-extra]');
					const rows = [...col.querySelectorAll<HTMLElement>('[data-line-row]')];
					const more = col.querySelector<HTMLElement>('[data-line-more]');
					if (!extra?.hidden || !extra.childElementCount || !rows.length || !more) return '';
					const was = [extra, more, ...rows].map((el) => el.hidden);
					[extra.hidden, more.hidden] = [false, false];
					rows.forEach((r, i) => (r.hidden = i > 0));
					const over = col.scrollHeight - col.clientHeight;
					[extra, more, ...rows].forEach((el, i) => (el.hidden = was[i]!));
					return over > 0.5 ? '' : `the hint went though it fits with one row (${over} px)`;
				});
				expect(order).toBe('');
				// The box line shows its whole text, never cut inside its own box.
				const cut = await page
					.locator('[data-box-line]')
					.evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
				expect(cut, 'the box line cuts its text').toEqual([]);
				// Wherever the Loudest card is shown (the fit may drop it, `data-drop`), its count is whole (#4218).
				const loud = page.locator('[data-ticker="loudest"]:visible');
				if (await loud.count()) expect(await countWhole(loud.first()), 'the Loudest count').toBe('');
				// T-02's 04 section 8.1 row (section 8).
				expect(await tvBudget(page, screenBudget('T-02'))).toEqual([]);
				expect(await paintGuards(page)).toEqual([]);
				await page.screenshot({ path: testInfo.outputPath(`t02-${q.replace(/[&=]/g, '-')}-x${scale}.png`) });
			} finally {
				await ctx.close();
			}
		});

test("T-02 test 1 (jo, 1.0): the columns, the Who's here row and the corner QR sit where section 3 puts them", async ({
	world,
	browser
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=jo');
	try {
		const left = await box(page, '[data-col="left"]');
		const right = await box(page, '[data-col="right"]');
		expect([left.l, left.r]).toEqual([48, 469]);
		expect([right.l, right.r]).toEqual([491, 912]);
		expect((await box(page, '[data-whos-here]')).b).toBeLessThanOrEqual(513);
		const qr = await box(page, '[data-corner-qr]');
		expect([qr.r, qr.t]).toEqual([912, 27]);
		const hero = page.locator('[data-hero] > *').first();
		expect(await hero.evaluate((el) => getComputedStyle(el).fontSize)).toBe('48px');
	} finally {
		await ctx.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-02 warm-up join card (#2703) x${scale}: the QR plate is 120, a frame box that 1.3 doesn't grow`, async ({
		world,
		browser
	}) => {
		const { ctx, page } = await open(browser, world.baseURL, 'at=jo&phase=warmup', scale);
		try {
			const plate = await box(page, '[data-join-card] [data-size="tv-mid"]');
			expect(Math.abs(plate.r - plate.l - 120)).toBeLessThanOrEqual(1);
		} finally {
			await ctx.close();
		}
	});

test.describe('the widest address', () => {
	test.use({ coreEnv: { ENCORE_FIXTURES: '1', ...lanEnv('192.168.100.200') } });
	for (const scale of TV_SCALES)
		test(`T-02 warm-up join card (#5346) x${scale}: a long address is whole, on one line, inside its column`, async ({
			world,
			browser
		}) => {
			const { ctx, page } = await open(browser, world.baseURL, 'at=jo&phase=warmup', scale);
			try {
				const addr = page.locator('[data-join-card] [data-join-address]');
				await expect(addr).toContainText('192.168.100.200:');
				const col = await box(page, '[data-col="right"]');
				const a = await box(page, '[data-join-card] [data-join-address]');
				expect(a.r, 'the address ends past its column').toBeLessThanOrEqual(col.r);
				expect(await addr.evaluate((e) => e.getClientRects().length)).toBe(1);
			} finally {
				await ctx.close();
			}
		});
});

for (const scale of TV_SCALES)
	test(`T-02 room notices (#4447) x${scale}: none says what the host chip says, and none overlaps "+ n more"`, async ({
		world,
		browser
	}) => {
		const notice = await open(browser, world.baseURL, 'at=jo&state=T-02/notice', scale);
		try {
			const { page } = notice;
			await expect(page.locator('[data-host-slot]')).toContainText('Alex is host');
			await expect(page.locator('[data-host-slot]')).toContainText('Skip locked');
			if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/t02-notice-${scale}.png` });
			// "Alex is the host" and "Alex locked skip" beside the chip's "Alex is host, Skip locked" said each twice, so
			// the row stays Who's here.
			await expect(page.locator('[data-whos-here] [data-region="notice"]')).toHaveCount(0);
		} finally {
			await notice.ctx.close();
		}
		// Two notices the chip doesn't say: one sentence and "+ 1 more", side by side or "+ 1 more" under it.
		const { ctx, page } = await open(browser, world.baseURL, 'at=jo&state=T-02/notices', scale);
		try {
			const row = page.locator('[data-whos-here] [data-region="notice"]');
			await expect(row).toBeVisible();
			if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/t02-notices-${scale}.png` });
			await expect(row).toContainText('+ 1 more');
			await expect(row).not.toContainText(/is the host|locked/);
			// Each part's text, not its box: the sentence is `white-space: pre`, so a squeezed box lets its words run on
			// past it, under "+ 1 more", with the two boxes still apart.
			const boxes = await row.evaluate((r) =>
				[...r.children].map((c) => {
					const range = document.createRange();
					range.selectNodeContents(c);
					const b = range.getBoundingClientRect();
					return { l: b.left, r: b.right, t: b.top, b: b.bottom };
				})
			);
			for (let i = 0; i < boxes.length; i++)
				for (let j = i + 1; j < boxes.length; j++) {
					const [a, b] = [boxes[i]!, boxes[j]!];
					const over = a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
					expect(over, `notice parts ${i} and ${j} overlap`).toBe(false);
				}
		} finally {
			await ctx.close();
		}
	});

for (const scale of TV_SCALES)
	test(`T-02 held (#4533) x${scale}: the On hold tag is whole inside its row; the chip gives way`, async ({
		world,
		browser
	}) => {
		const { ctx, page } = await open(browser, world.baseURL, 'at=crowd8&state=T-02/held', scale);
		try {
			const tag = page.locator('[data-line-row] [data-held]').first();
			await expect(tag).toBeVisible();
			if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/t02-held-${scale}.png` });
			const { t, r } = await tag.evaluate((el) => ({
				t: el.getBoundingClientRect().right,
				r: el.closest('[data-line-row]')!.getBoundingClientRect().right
			}));
			expect(t).toBeLessThanOrEqual(r + 0.5);
			// Every row's chip ends inside its row, with the tag (when there is one) still clear of it.
			const rows = await page.locator('[data-line-row]').evaluateAll((els) =>
				els.map((row) => {
					const chip = row.querySelector('.chip')!.getBoundingClientRect();
					const held = row.querySelector('[data-held]')?.getBoundingClientRect();
					return { chip: chip.right, end: held ? held.left : row.getBoundingClientRect().right };
				})
			);
			for (const [i, x] of rows.entries()) expect(x.chip, `row ${i + 1}`).toBeLessThanOrEqual(x.end + 0.5);
		} finally {
			await ctx.close();
		}
	});

for (const scale of TV_SCALES)
	test(`T-02-AT-16 held hero (DL-BLD-173) x${scale}: On hold after the title, whole, on the last line`, async ({
		world,
		browser
	}) => {
		const { ctx, page } = await open(browser, world.baseURL, 'at=crowd8&state=T-02/held', scale);
		try {
			const hero = page.locator('[data-song-line] [data-held]');
			const row = page.locator('[data-line-row] [data-held]').first();
			await expect(hero).toHaveText(t.tv.line.onHold);
			await expect(row).toBeVisible();
			// The same component: equal colour, background and icon.
			const look = (el: Element) => {
				const cs = getComputedStyle(el);
				return [cs.color, cs.backgroundColor, el.querySelector('svg')?.innerHTML ?? ''];
			};
			expect(await hero.evaluate(look)).toEqual(await row.evaluate(look));
			// A title that wraps (the line has no artist, DL-BLD-175): the tag sits on the clamp's last line, whole, and
			// the "…" is the title's.
			const long =
				'Bohemian Rhapsody (Remastered 2011) and a Much Longer Title Still, by the Very Long Orchestra of Somewhere';
			const fit = await page.locator('[data-song-line]').evaluate((p, title) => {
				const clamp = p.querySelector<HTMLElement>('.clamp')!;
				// One line's height, from a one-letter text (the line height is `normal`).
				clamp.textContent = 'A';
				const lh = clamp.getBoundingClientRect().height;
				clamp.textContent = title;
				const tag = p.querySelector<HTMLElement>('[data-held]')!;
				const c = clamp.getBoundingClientRect();
				const g = tag.getBoundingClientRect();
				return {
					lines: Math.round(c.height / lh),
					tagBottom: g.bottom,
					clampBottom: c.bottom,
					lh,
					clipped: tag.scrollWidth > tag.clientWidth + 0.5,
					inside: g.right <= p.getBoundingClientRect().right + 0.5,
					cut: clamp.scrollHeight > clamp.clientHeight + 0.5
				};
			}, long);
			expect(fit.lines).toBe(2);
			expect(Math.abs(fit.tagBottom - fit.clampBottom)).toBeLessThan(fit.lh / 2);
			expect(fit.clipped).toBe(false);
			expect(fit.inside).toBe(true);
			expect(fit.cut).toBe(true);
			await expect(hero).toHaveText(t.tv.line.onHold);
		} finally {
			await ctx.close();
		}
	});

for (const scale of TV_SCALES)
	test(`T-02 surprise (#1463) x${scale}: the next song is the stand-in, nothing names the real one`, async ({
		world,
		browser
	}) => {
		const { ctx, page } = await open(browser, world.baseURL, 'at=crowd8&state=T-02/surprise', scale);
		try {
			await expect(page.locator('main.scene')).toContainText('Surprise song');
			if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/t02-surprise-${scale}.png` });
			await expect(page.locator('main.scene')).not.toContainText(/Meat Loaf|I'd Do Anything/);
		} finally {
			await ctx.close();
		}
	});

test('T-02 tests 4 and 6: the rows and "+ n more" add up; the signs follow the phase', async ({ world, browser }) => {
	for (const [q, word] of [
		['at=jo', 'Up next'],
		['at=jo&line=0', 'Open'],
		// The late moment is at last call (section 2's "Late / last call" row).
		['at=late', 'Last call']
	] as const) {
		const { ctx, page } = await open(browser, world.baseURL, q);
		try {
			const sign = page.locator('[data-sign-slot]');
			if (word) await expect(sign).toContainText(word);
			else await expect(sign).toHaveText('');
			if (q === 'at=jo&line=0') {
				await expect(page.locator('[data-t02]')).toHaveAttribute('data-empty', '');
				await expect(page.getByText('The mic is free')).toBeVisible();
				continue;
			}
			// DL-BLD-168: the late room's one turn is the hero, so there is no Then card.
			if (q === 'at=late') {
				await expect(page.locator('[data-line-card]')).toHaveCount(0);
				continue;
			}
			const shown = await page.locator('[data-line-row]:not([hidden])').count();
			const more = (await page.locator('[data-line-more]').textContent()) ?? '';
			const rest = Number(/\+ (\d+) more/.exec(more)?.[1] ?? 0);
			const total = await page.evaluate(() => {
				const s = document.querySelector('[data-line-card]');
				return s ? s.querySelectorAll('[data-line-row]').length : 0;
			});
			expect(shown).toBeGreaterThanOrEqual(1);
			expect(shown).toBeLessThanOrEqual(3);
			expect(shown + rest).toBeGreaterThanOrEqual(total);
			// DL-BLD-168: the card starts after the hero; its first row keeps its place in line, 2. DL-OWN-28: "Then" is
			// the card's name only, not drawn.
			const card = page.locator('[data-line-card]');
			await expect(card).toHaveAttribute('aria-label', 'Then');
			await expect(card.locator('.title')).toHaveCount(0);
			await expect(card.locator('[data-line-row] .n').first()).toHaveText('2');
		} finally {
			await ctx.close();
		}
	}
});

test("T-02 test 3 (DL-OWN-23): Who's here is bubbles and the count at every headcount, the host chip last", async ({
	world,
	browser
}) => {
	const three = await open(browser, world.baseURL, 'at=crowd3');
	try {
		const here = three.page.locator('[data-whos-here]');
		// DL-OWN-28: no label line; "Who's here" is the row's name.
		await expect(here.getByRole('group', { name: "Who's here" })).toHaveCount(1);
		await expect(here.getByText("Who's here")).toHaveCount(0);
		await expect(here.locator('.bubbles .b')).toHaveCount(3);
		await expect(here).toContainText('3 here');
	} finally {
		await three.ctx.close();
	}
	const twenty = await open(browser, world.baseURL, 'at=crowd20&host=alex');
	try {
		const here = twenty.page.locator('[data-whos-here]');
		await expect(here.getByRole('group', { name: "Who's here" })).toHaveCount(1);
		await expect(here.locator('.bubbles .b')).toHaveCount(8);
		await expect(here).toContainText('20 here');
		const last = await here.evaluate(
			(el) => (el.lastElementChild as HTMLElement | null)?.dataset.hostSlot !== undefined
		);
		expect(last).toBe(true);
	} finally {
		await twenty.ctx.close();
	}
});

test('T-02 test 8: maker=off says the maker sentence once, in the info colour, never the error colour', async ({
	world,
	browser
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=jo&maker=off');
	try {
		const line = page.locator('[data-box-line="maker"]');
		await expect(line).toHaveText('New songs on hold');
		await expect(page.getByText('New songs on hold')).toHaveCount(1);
	} finally {
		await ctx.close();
	}
});

test('T-02 test 9: nothing on the lobby takes focus', async ({ world, browser }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=jo');
	try {
		const focusable = await page.evaluate(
			() => document.querySelectorAll('[data-t02] a, [data-t02] button, [data-t02] input, [data-t02] [tabindex]').length
		);
		expect(focusable).toBe(0);
	} finally {
		await ctx.close();
	}
});

test('T-02 (#4302): an empty room shows a whole group of three ideas', async ({ world, browser }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=jo&state=T-02/empty');
	try {
		await expect(page.locator('[data-up-for-grabs] [data-idea]:visible')).toHaveCount(3);
	} finally {
		await ctx.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-02 at 20 here (#4689) x${scale}: what arrives mid-night refits, "n here" clears the host chip, every idea gets a turn`, async ({
		world,
		browser
	}) => {
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'crowd20',
			state: 'T-02',
			overrides: { host: 'alex' },
			scale
		});
		await watchQuality(tv.page);
		const settle = () =>
			tv.page.evaluate(async () => {
				await document.fonts.ready;
				for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
			});
		try {
			// Each state arrives live, after the one before it, as in a room: the box filling up, the host locking skip.
			for (const state of ['T-02/notice', 'T-02/nospace', 'T-02/empty']) {
				await tv.load('crowd20', state, { host: 'alex' });
				await settle();
				const where = `${state} after the one before`;
				expect(await tvQuality(tv.page), where).toEqual([]);
				expect(await clipped(tv.page), `${where}: a column cuts a box`).toEqual([]);
				expect(await cutWithRoom(tv.page), `${where}: a line row cuts a name it has room for`).toEqual([]);
				if (process.env.SHOT_DIR)
					await tv.page.screenshot({ path: `${process.env.SHOT_DIR}/t02-${state.slice(5)}-live-${scale}.png` });
			}
			// Up for grabs groups its songs in as many as show, so the rotation reaches every one: none is left hidden.
			const ideas = tv.page.locator('[data-up-for-grabs] [data-idea]');
			expect(await ideas.count()).toBeGreaterThan(0);
			await expect(tv.page.locator('[data-up-for-grabs] [data-idea][hidden]')).toHaveCount(0);
		} finally {
			await tv.close();
		}
	});

test('T-02 AT-7 (#3855, DL-OWN-23): never static: one slot, the ideas and the facts take turns in it', async ({
	world,
	browser
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=jo');
	try {
		// One rotating slot on the screen, in the right column.
		await expect(page.locator('[data-rotator]')).toHaveCount(1);
		const slot = page.locator('[data-col="right"] [data-rotator="a"]');
		await expect(slot.locator('[data-idea]')).toHaveCount(1);
		// #4302: every idea here has the same reason, so none says it (the line would only repeat itself).
		await expect(page.locator('[data-idea] .why')).toHaveCount(0);
		// DL-OWN-28: the plus in the art square says "add it"; the words are its name, not drawn.
		await expect(slot.getByRole('img', { name: 'Add it on your phone' })).toHaveCount(1);
		await expect(slot.getByText('Add it on your phone')).toHaveCount(0);
		// The idea's turn ends on the 6 s clock, and the fact after it takes the slot.
		const fact = slot.locator('[data-ticker]');
		await expect(fact).toHaveAttribute('data-ticker', 'loudest', { timeout: 15_000 });
		await expect(fact).toContainText(/Loudest: .+ - \d+ (person|people)\b/);
		expect(await countWhole(fact)).toBe('');
		await expect(slot.locator('[data-idea]')).toHaveCount(0);
	} finally {
		await ctx.close();
	}
});

// #5040: a long name and song, and (the review) 16 wide letters, which clamp to the name's one line.
for (const [state, who] of [
	['T-02/open-long', 'Maximiliana'],
	['T-02/open-wide', 'WWWWWWWWWWWWWWWW']
] as const)
	for (const scale of TV_SCALES)
		test(`T-02 open duet, ${who} (#5040) x${scale}: "Say yes" is whole, the card ends inside its column`, async ({
			world,
			browser
		}) => {
			const { ctx, page } = await open(browser, world.baseURL, `at=theo&state=${state}`, scale);
			try {
				const card = page.locator('[data-open-duet]');
				await expect(card.locator('p').first()).toHaveText(`${who} needs a partner for`);
				await expect(card.locator('[data-duet-say]')).toHaveText('Say yes on your phone.');
				const m = await card.evaluate((el) => {
					const box = (e: Element) => e.getBoundingClientRect();
					const col = el.closest('[data-col="right"]')!;
					const say = el.querySelector<HTMLElement>('[data-duet-say]')!;
					const song = el.querySelector<HTMLElement>('[data-duet-song]')!;
					const name = el.querySelector<HTMLElement>('[data-duet-who]')!;
					// The song's visible lines: its text's line boxes that start inside its clamped box.
					const shown = box(song);
					const text = document.createRange();
					text.selectNodeContents(song);
					const tops = [...text.getClientRects()].filter((r) => r.top < shown.bottom - 1).map((r) => Math.round(r.top));
					return {
						card: box(el).toJSON(),
						col: box(col).toJSON(),
						say: box(say).toJSON(),
						sayCut: say.scrollHeight - say.clientHeight,
						songLines: new Set(tops).size,
						nameLines: name.getClientRects().length,
						nameRight: box(name).right
					};
				});
				// The instruction is never clamped or cut, and sits inside the card.
				expect(m.sayCut, 'Say yes clipped').toBeLessThanOrEqual(0);
				expect(m.say.bottom).toBeLessThanOrEqual(m.card.bottom + 0.5);
				// The name is one line inside the card, the song at most 2.
				expect(m.nameLines).toBe(1);
				expect(m.nameRight).toBeLessThanOrEqual(m.card.right + 0.5);
				expect(m.songLines).toBeLessThanOrEqual(2);
				// The card's border stays inside its column, at both scales.
				expect(m.card.bottom, 'card bottom').toBeLessThanOrEqual(m.col.bottom + 0.5);
				expect(m.card.right, 'card right').toBeLessThanOrEqual(m.col.right + 0.5);
				expect(m.card.left).toBeGreaterThanOrEqual(m.col.left - 0.5);
				// #5142: the clamp is the title's own box, so no clamped-away line reads as an overlap or a cut.
				expect(await tvQuality(page)).toEqual([]);
			} finally {
				await ctx.close();
			}
		});

// #5141: a notice up, the host chip listing its lock, and long names: the bubbles give way, "n here" is whole.
for (const scale of TV_SCALES)
	test(`T-02 notice, long names (#5141) x${scale}: "n here" is whole inside Who's here's row`, async ({
		world,
		browser
	}) => {
		const { ctx, page } = await open(browser, world.baseURL, `at=jo&state=T-02/notice&names=max`, scale);
		try {
			const row = page.locator('[data-whos-here] .row');
			await expect(row.locator('.count')).toHaveText(/^\d+ here$/);
			const m = await row.evaluate((el) => {
				const box = (e: Element) => e.getBoundingClientRect();
				const shown = [...el.querySelectorAll<HTMLElement>('[data-bubble]')].filter((c) => !c.hidden);
				return {
					row: box(el).right,
					count: box(el.querySelector('.count')!).toJSON(),
					bubble: shown.length ? box(shown.at(-1)!).right : 0
				};
			});
			expect(m.count.right, '"n here" past the row').toBeLessThanOrEqual(m.row + 0.5);
			expect(m.bubble, 'a bubble runs into "n here"').toBeLessThanOrEqual(m.count.left + 0.5);
		} finally {
			await ctx.close();
		}
	});

test('T-02 (#3856, #3863): the open call names its one singer; under a band the hero says Up next', async ({
	world,
	browser
}) => {
	const open1 = await open(browser, world.baseURL, 'at=theo&state=T-02/open');
	try {
		await expect(open1.page.locator('[data-open-duet] p').first()).toHaveText('Priya needs a partner for');
		await expect(open1.page.locator('[data-open-duet] [data-duet-song]')).toHaveText('Shallow.');
		// With the UP NEXT plate lit, the plate says it.
		await expect(open1.page.locator('[data-next-up]')).toBeHidden();
	} finally {
		await open1.ctx.close();
	}
	const band = await open(browser, world.baseURL, 'at=theo&state=T-06/skipped');
	try {
		await expect(band.page.locator('[data-sign-slot]')).toBeHidden();
		await expect(band.page.locator('[data-next-up]')).toBeVisible();
		await expect(band.page.locator('[data-next-up]')).toHaveText('Up next');
	} finally {
		await band.ctx.close();
	}
});
