// T-13 Up next board (#2123, screens/tv/T-13 §11): the board's own parts at 960 × 540 over `role=board` fixtures:
// the copy chip, the columns, the now card and its 2-line title, the mic-free card, the join row, the progress fill,
// no notice / band / host chip, nothing focusable, `contain`, and the §12.1a budget over every state, crowd, host and
// font scale. shortcut: the Up next rows and box line (AT-03, AT-04's order) are T-02's LineCard (#2656); their
// checks land when it is mounted here. The throttled trace is tv-perf/T-13.perf.ts.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { t } from '$lib/copy/en-tv-screens';
import { caseName, tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { openTvRoom } from '../../world/tv-room';
import { needsTvBranch } from '../../world/tv-branches';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const T13 = TV_SCREENS.find((s) => s.id === 'T-13')!;
const BOARD = { role: 'board' };
const rect = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height };
		});

test('T-13-AT-01, AT-09: the chip, two columns 421 wide, the now card contained; the fill runs, nothing else', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', overrides: BOARD, motion: 'no-preference' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
		await expect(tv.page.locator('.board .copychip')).toHaveText('Kitchen');
		const cols = tv.page.locator('.board .cols > *');
		await expect(cols).toHaveCount(2);
		for (const c of [await rect(tv.page, '.board .left'), await rect(tv.page, '.board .right')])
			expect(Math.abs(c.w - 421)).toBeLessThanOrEqual(1);
		const now = tv.page.locator('[data-card="now"]');
		await expect(now.getByRole('heading')).toHaveText(t.tv.t13.nowSinging);
		await expect(now.locator('.title')).not.toBeEmpty();
		for (const sel of ['[data-card="now"]', '[data-line-card]'])
			expect(await tv.page.locator(sel).evaluate((el) => getComputedStyle(el).contain)).toContain('paint');
		// The progress fill: one transform animation, the screen's only one (§8).
		const anims = await tv.page.evaluate(() =>
			document.getAnimations().map((a) => ({
				on: ((a.effect as KeyframeEffect).target as Element).className.toString().split(' ')[0],
				state: a.playState
			}))
		);
		expect(anims).toEqual([{ on: 'fill', state: 'running' }]);
		expect(await tvBudget(tv.page, { ...T13.budget, sampleMs: 300 })).toEqual([]);
		await tv.page.screenshot({ path: testInfo.outputPath('t13-theo-960.png') });
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-13 join row (#4448) x${scale}: the QR plate is 120, as T-02's, and 1.3 doesn't grow it`, async ({
		world,
		browser
	}) => {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd8', overrides: BOARD, scale });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
			if (process.env.SHOT_DIR) await tv.page.screenshot({ path: `${process.env.SHOT_DIR}/t13-crowd-${scale}.png` });
			const plate = await rect(tv.page, '.join [data-size="tv-mid"]');
			expect(Math.abs(plate.w - 120)).toBeLessThanOrEqual(1);
		} finally {
			await tv.close();
		}
	});

/** A card's border: its top colour and width, beside the lit chip's own Ring colour (TvChip). */
const ringOf = (page: Page, card: string) =>
	page.locator(card).evaluate((el) => {
		const s = getComputedStyle(el);
		const chip = el.querySelector('.chip[data-lit]');
		return {
			colour: s.borderTopColor,
			width: parseFloat(s.borderTopWidth),
			chip: chip ? getComputedStyle(chip).borderTopColor : null
		};
	});

for (const scale of TV_SCALES)
	test(`T-13 §3 (#5405) x${scale}: the now card's Ring is the singer's colour; the mic-free card has none`, async ({
		world,
		browser
	}) => {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', overrides: BOARD, scale });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
			const now = await ringOf(tv.page, '[data-card="now"]');
			expect(now.width).toBeGreaterThan(0);
			expect(now.colour).toBe(now.chip!);
			expect(now.colour).not.toBe('rgba(0, 0, 0, 0)');
		} finally {
			await tv.close();
		}
		const free = await openTvRoom(browser, world.baseURL, { at: 'doors', overrides: BOARD, scale });
		try {
			await expect(free.root).toHaveAttribute('data-screen', 'T-13');
			expect((await ringOf(free.page, '[data-card="mic-free"]')).width).toBe(0);
		} finally {
			await free.close();
		}
	});

test('T-13 mic free: nobody on stage shows "The mic is free", no fill, and the join row', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', overrides: BOARD });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
		const card = tv.page.locator('[data-card="mic-free"]');
		await expect(card).toContainText(t.tv.t02.micFree);
		await expect(card).toContainText(t.tv.t13.pickOnPhone);
		await expect(tv.page.locator('.fill')).toHaveCount(0);
		await expect(tv.page.locator('.join [data-tv-code]')).toBeVisible();
		// #3861: the empty line says so inside its card, never under it.
		await expect(tv.page.locator('[data-line-card] [data-line-empty]')).toHaveText(t.tv.t13.nobodyYet);
		await tv.page.screenshot({ path: testInfo.outputPath('t13-doors-960.png') });
	} finally {
		await tv.close();
	}
});

test('T-13-AT-03: at 1.0 a long line shows exactly 5 rows; maker off shows the box line and On hold', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'packed', overrides: BOARD });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
		const rows = tv.page.locator('[data-line-row]:visible');
		await expect(rows).toHaveCount(5);
		await expect(tv.page.locator('[data-line-card]')).toContainText(t.tv.t13.upNext);
		// DL-BLD-74 (#3736): every row is one line, so every row is one height and no song sits under its number.
		const heights = await rows.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
		expect(new Set(heights).size, `row heights ${heights}`).toBe(1);
		// #4218: a song shows at least 3 em of itself, or not at all ("· I..." says nothing).
		const songs = await rows.evaluateAll((els) =>
			els.map((e) => {
				const st = e.querySelector<HTMLElement>('.song .st');
				const shown = !!st && getComputedStyle(st).display !== 'none';
				return shown ? st.getBoundingClientRect().width / parseFloat(getComputedStyle(st).fontSize) : 99;
			})
		);
		expect(
			songs.every((em) => em >= 3),
			`song widths in em ${songs}`
		).toBe(true);
		// The other half: in a narrower card the duet's row has under 3 em left, so its song goes whole, and the rows
		// that keep theirs still show 3 em or more.
		const narrow = await tv.page.locator('[data-line-card]').evaluate((card) => {
			card.style.width = '22rem';
			const out = [...card.querySelectorAll<HTMLElement>('[data-line-row]')].map((e) => {
				const st = e.querySelector<HTMLElement>('.song .st')!;
				return getComputedStyle(st).display === 'none'
					? 99
					: st.getBoundingClientRect().width / parseFloat(getComputedStyle(st).fontSize);
			});
			card.style.width = '';
			return out;
		});
		expect(
			narrow.some((em) => em === 99),
			`narrow song widths in em ${narrow}`
		).toBe(true);
		expect(
			narrow.every((em) => em >= 3),
			`narrow song widths in em ${narrow}`
		).toBe(true);
		await tv.load('packed', undefined, { ...BOARD, maker: 'off' });
		await expect(tv.page.locator('[data-box-line="maker"]')).toHaveText(t.tv.box.maker);
		await tv.page.screenshot({ path: testInfo.outputPath('t13-packed-maker-off-960.png') });
	} finally {
		await tv.close();
	}
});

test('T-13-AT-05, AT-06: no notice, band or host chip even with a host; nothing on the board takes focus', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', overrides: { ...BOARD, host: 'alex' } });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
		for (const sel of ['.host-chip', '.hostchip', '[data-notice]', '[data-band]'])
			await expect(tv.page.locator(sel)).toHaveCount(0);
		const focusable = await tv.page.evaluate(
			() => document.querySelectorAll('main.scene a[href], main.scene button, main.scene [tabindex]').length
		);
		expect(focusable).toBe(0);
		await tv.page.keyboard.press('ArrowDown');
		expect(await tv.page.evaluate(() => document.activeElement === document.body)).toBe(true);
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-13-AT-02, AT-07 at ×${scale}: every state, crowd and host fits; the title is 2 lines at most; the budget`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', overrides: BOARD, scale });
		await watchQuality(tv.page);
		try {
			const failures: string[] = [];
			for (const { state, at, c } of tvRuns(T13).filter((r) => r.c.scale === scale)) {
				await tv.load(at, state.state, { host: c.host, ...state.overrides });
				await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
				const where = `${state.name} at ${caseName(c)}`;
				for (const f of await tvQuality(tv.page)) failures.push(`${where}: ${f}`);
				const title = tv.page.locator('[data-card="now"] .title');
				if (await title.count()) {
					const lines = await title.evaluate((el) => el.scrollHeight / parseFloat(getComputedStyle(el).lineHeight));
					if (lines > 2.5) failures.push(`${where}: the title runs ${lines.toFixed(1)} lines`);
				}
				if (!(await tv.page.locator('.join [data-tv-code]').isVisible())) failures.push(`${where}: the code is hidden`);
				for (const f of await tvBudget(tv.page, { ...T13.budget, sampleMs: 200 })) failures.push(`${where}: ${f}`);
				if (at === 'crowd20' && c.host === 'alex' && state.name === 'default')
					await tv.page.screenshot({ path: testInfo.outputPath(`t13-crowd20-host-x${scale}.png`) });
			}
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await tv.close();
		}
	});

/** Each progress-fill animation the page makes, with the scaleX it starts from, in `window.__fills`. */
function countFills() {
	const w = window as unknown as { __fills: number[] };
	w.__fills = [];
	const animate = Element.prototype.animate;
	Element.prototype.animate = function (this: Element, frames, opts) {
		if (this.classList.contains('fill') && Array.isArray(frames))
			w.__fills.push(Number(/scaleX\(([\d.]+)\)/.exec(String(frames[0]?.transform))?.[1]));
		return animate.call(this, frames, opts);
	};
}

/** The board, at `theo` (mid-song), with `q` on its URL. */
async function board(browser: import('@playwright/test').Browser, baseURL: string, q = '') {
	if (q.includes('drift=')) needsTvBranch('?drift=');
	const ctx = await browser.newContext({ baseURL, viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 });
	await ctx.addInitScript(countFills);
	const page = await ctx.newPage();
	await page.goto(`/tv?ui=next&role=board&at=theo${q}`);
	await expect(page.locator('main.scene')).toHaveAttribute('data-screen', 'T-13');
	const fills = () => page.evaluate(() => (window as unknown as { __fills: number[] }).__fills);
	return { ctx, page, fills };
}

// The jump itself is timed on the real relay (T-13-relay.spec.ts); here, the fill is not re-made check after check.
test('#2863: the fill holds once settled, in step with the main TV and 600 ms behind it (TVS-41)', async ({
	browser,
	world
}) => {
	// The page's first snapshots (its first paint, the socket's hello, the fixture again) each make the fill; count
	// from once they have settled.
	const settle = async (page: Page, fills: () => Promise<number[]>) => {
		await expect(page.locator('main.scene')).toHaveAttribute('data-connection', 'online');
		await page.waitForTimeout(1_500);
		return (await fills()).length;
	};
	const steady = await board(browser, world.baseURL);
	try {
		const n = await settle(steady.page, steady.fills);
		// Two of the fps-1 checks: no relayed clock, nothing to correct, so nothing re-made (TVS-41).
		await steady.page.waitForTimeout(2_500);
		expect(await steady.fills()).toHaveLength(n);
	} finally {
		await steady.ctx.close();
	}
	const behind = await board(browser, world.baseURL, '&drift=600');
	try {
		const n = await settle(behind.page, behind.fills);
		// The first check jumped it once (within the settle); then it holds: the board follows the TV.
		await behind.page.waitForTimeout(2_500);
		expect(await behind.fills()).toHaveLength(n);
		expect(n).toBeGreaterThan(0);
	} finally {
		await behind.ctx.close();
	}
});
