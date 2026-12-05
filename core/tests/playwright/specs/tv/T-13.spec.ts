// T-13 Up next board (#2123, screens/tv/T-13 §11): the board's own parts at 960 × 540 over `role=board` fixtures:
// the copy chip, the columns, the now card and its 2-line title, the mic-free card, the join row, the progress fill,
// no notice / band / host chip, nothing focusable, `contain`, and the §12.1a budget over every state, crowd, host and
// font scale. shortcut: the Up next rows and box line (AT-03, AT-04's order) are T-02's LineCard (#2656); their
// checks land when it is mounted here.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { t } from '$lib/copy/en-tv';
import { caseName, tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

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
		await expect(tv.page.locator('.board .copychip')).toHaveText(t.tv.copy.board('Kitchen'));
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
			() =>
				document.querySelectorAll(
					'[data-ui="enc-tv"] a[href], [data-ui="enc-tv"] button, [data-ui="enc-tv"] [tabindex]'
				).length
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
