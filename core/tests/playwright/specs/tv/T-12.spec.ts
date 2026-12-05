// T-12 Finale (#2122, screens/tv/T-12 §11): the layout at 960 × 540, the text fit of every card over each crowd, host
// and font scale, the finale's totals, the cards each moment has, privacy, the reel's timing and a reload, the D-pad,
// the §12.1a row through a card change, and the words against the prototype. The 30 s trace is tv-perf/T-12.perf.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { screenBudget } from '../../world/tv-budgets';
import { openTvRoom, type TvRoom } from '../../world/tv-room';
import type { Moment } from '$lib/server/dev/fixture-registry';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const T12 = TV_SCREENS.find((s) => s.id === 'T-12')!;
const CARD_MS = 5_000;
const card = (page: Page) => page.locator('.reel .slot:not([data-leaving]) .card');
const kindNow = (page: Page) => page.locator('.fin').getAttribute('data-reel-card');
const pips = (page: Page) => page.locator('.pips span');

/** Every card of the reel in order: the fixture's `card=k` ends the night k − 1 cards ago, so each load shows card k. */
async function walk(
	tv: TvRoom,
	at: Moment,
	state: string,
	each: (kind: string) => Promise<void>,
	overrides: Record<string, string> = {}
): Promise<string[]> {
	await tv.load(at, state, overrides);
	const n = Number((await pips(tv.page).textContent())!.split(' of ')[1]);
	const seen: string[] = [];
	for (let k = 1; k <= n; k++) {
		await tv.load(at, state, { ...overrides, card: String(k) });
		await expect(pips(tv.page)).toHaveText(`${k} of ${n}`);
		const kind = (await kindNow(tv.page))!;
		seen.push(kind);
		await each(kind);
	}
	return seen;
}

test('T-12 layout: the card 595 wide and centred, the title at 48 px; no corner QR, no host chip', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'finale', state: 'T-12' });
	try {
		await tv.load('finale', 'T-12', { host: 'alex' });
		await expect(tv.root).toHaveAttribute('data-screen', 'T-12');
		const box = (await card(tv.page).boundingBox())!;
		expect(Math.abs(box.width - 595.2)).toBeLessThanOrEqual(1);
		expect(Math.abs(box.x + box.width / 2 - 480)).toBeLessThanOrEqual(1);
		const title = tv.page.locator('.fin .title .word');
		expect(await title.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(48, 1);
		expect((await title.boundingBox())!.y).toBeGreaterThanOrEqual(27 - 0.5);
		await expect(tv.page.locator('[data-tv-root] svg.qr, [data-tv-root] .qr')).toHaveCount(0);
		await expect(tv.page.locator('[data-tv-root] .host, [data-host-chip]')).toHaveCount(0);
		// AT-10: each card is its own layout and paint.
		expect(await card(tv.page).evaluate((el) => getComputedStyle(el).contain)).toBe('layout paint');
		await tv.page.screenshot({ path: testInfo.outputPath('t12-songs-960.png') });
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-12 text fit at ×${scale}: every card of every crowd fits, with or without a host`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(240_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'finale', state: 'T-12', scale });
		await watchQuality(tv.page);
		try {
			const failures: string[] = [];
			for (const { state, at, c } of tvRuns(T12).filter((r) => r.c.scale === scale && r.state.name !== 'thanks')) {
				await walk(
					tv,
					at,
					state.state!,
					async (kind) => {
						const where = `${kind} at ${at} ${caseName(c)}`;
						for (const f of await tvQuality(tv.page)) failures.push(`${where}: ${f}`);
						if (at === 'finale' && c.host === 'none')
							await tv.page.screenshot({ path: testInfo.outputPath(`t12-${kind}-x${scale}.png`) });
					},
					{ host: c.host }
				);
			}
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await tv.close();
		}
	});

test("T-12-AT-03, AT-11: at the finale the cards are the prototype's, in order, with the phone's totals", async ({
	world,
	browser
}) => {
	const design = join(import.meta.dirname, '../../../parity/design/prototypes/app/tv/tv.js');
	const js = readFileSync(design, 'utf8');
	const reel = /function reelCards\(\) \{([\s\S]*?)\n {2}\}/.exec(js)![1]!;
	const protoTitles = [...reel.matchAll(/<h2>([^<]+)<\/h2>/g)].map((m) => m[1]!);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'finale', state: 'T-12' });
	try {
		const titles: string[] = [];
		const text: Record<string, string> = {};
		const kinds = await walk(tv, 'finale', 'T-12', async (kind) => {
			// The thanks card has no title of its own.
			titles.push(...(await card(tv.page).locator('h2').allTextContents()));
			text[kind] = (await card(tv.page).innerText()).replace(/\s+/g, ' ');
		});
		expect(kinds).toEqual(['songs', 'loud', 'duet', 'firsts', 'cheers', 'thanks']);
		expect(titles).toEqual(protoTitles);
		// review-4c-fixes › Night saved: 10 songs, 7 singers, 56 cheers; the loudest is 7 people (Valerie ties it).
		expect(text.songs).toContain('10');
		expect(text.songs).toContain('by 7 singers, 8 people here');
		expect(text.cheers).toContain('56');
		expect(text.loud).toContain('Mr Brightside');
		expect(text.loud).toContain('7 people cheered');
		expect(text.loud).toContain('Theo');
		expect(text.duet).toContain('Shallow');
		expect(text.duet).toMatch(/Priya.*Mina/);
		expect(text.firsts).toMatch(/Sam.*Ruth/);
		expect(text.thanks).toContain('Thanks for singing');
		await expect(pips(tv.page)).toHaveText('6 of 6');
	} finally {
		await tv.close();
	}
});

test('T-12-AT-04, AT-05: no duet card without a duet; an opted-out person is never named', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd8', state: 'T-12' });
	try {
		expect(await walk(tv, 'crowd8', 'T-12', async () => {})).not.toContain('duet');
		const shown: string[] = [];
		const kinds = await walk(tv, 'finale', 'T-12/private', async () => {
			shown.push(await tv.page.locator('[data-tv-root]').innerText());
		});
		expect(kinds).not.toContain('duet');
		for (const s of shown) expect(s).not.toContain('Priya');
		expect(shown.join(' ')).toContain('Theo');
	} finally {
		await tv.close();
	}
});

test('T-12-AT-06, AT-07: a card every 5 s on the real clock; a reload 12 s in shows card 3', async ({
	world,
	browser
}) => {
	test.setTimeout(90_000);
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'finale',
		state: 'T-12/end',
		motion: 'no-preference',
		init: () => {
			const w = window as unknown as { __cards: { kind: string; at: number }[] };
			w.__cards = [];
			new MutationObserver(() => {
				const kind = document.querySelector('.fin')?.getAttribute('data-reel-card');
				if (kind && w.__cards.at(-1)?.kind !== kind) w.__cards.push({ kind, at: Date.now() });
			}).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-reel-card'], childList: true });
		}
	});
	try {
		const loaded = await tv.load('finale', 'T-12');
		await expect(pips(tv.page)).toHaveText('1 of 6');
		await expect(pips(tv.page)).toHaveText('3 of 6', { timeout: 12_000 });
		const cards = await tv.page.evaluate(
			() => (window as unknown as { __cards: { kind: string; at: number }[] }).__cards
		);
		const at = (kind: string) => cards.find((c) => c.kind === kind)!.at;
		// The server starts the reel at the load: each card at 5 s × k (± 200 ms; `loaded` is when the snapshot came).
		expect(Math.abs(at('duet') - at('loud') - CARD_MS)).toBeLessThanOrEqual(200);
		expect(Math.abs(at('loud') - (loaded + CARD_MS))).toBeLessThanOrEqual(400);
		// TV-44: a reload 12 s into the reel resumes on card 3 (the plain page: the socket brings the loaded room back).
		const until = async (ms: number) => {
			const wait = loaded + ms - Date.now();
			if (wait > 0) await tv.page.waitForTimeout(wait);
		};
		await until(12_000);
		await tv.page.goto('/tv?ui=next');
		await expect(tv.root).toHaveAttribute('data-screen', 'T-12');
		await expect(pips(tv.page)).toHaveText('3 of 6');
		// §8: the change at 15 s is one 420 ms opacity fade, inside the row's layers and animations.
		await until(14_600);
		expect(await tvBudget(tv.page, { ...T12.budget, sampleMs: 1_000 })).toEqual([]);
		await expect(pips(tv.page)).toHaveText('4 of 6');
	} finally {
		await tv.close();
	}
});

test('T-12 at rest: nothing runs between changes; nothing to focus (TVS-33); DOM within the row', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'finale', state: 'T-12/end', motion: 'no-preference' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-12');
		await expect(pips(tv.page)).toHaveText('6 of 6');
		await expect(tv.page.locator('.card')).toHaveCount(1);
		expect(await tv.page.evaluate(() => document.getAnimations().length)).toBe(0);
		const focusable = await tv.page.evaluate(
			() =>
				document.querySelectorAll(
					'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
				).length
		);
		expect(focusable).toBe(0);
		await tv.page.keyboard.press('ArrowDown');
		expect(await tv.page.evaluate(() => document.activeElement === document.body)).toBe(true);
		expect(await tvBudget(tv.page, { ...T12.budget, maxAnimations: 0, sampleMs: 300 })).toEqual([]);
	} finally {
		await tv.close();
	}
});

test('#2771: a TV whose clock runs 8 s ahead shows the card the server says, from its tv:ping offset', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'finale',
		state: 'T-12',
		init: () => {
			const real = Date.now;
			Date.now = () => real() + 8_000;
		}
	});
	try {
		// Its own clock alone would put it 8 s into the reel, on card 2.
		await tv.load('finale', 'T-12');
		await expect(pips(tv.page)).toHaveText('1 of 6');
	} finally {
		await tv.close();
	}
});

test('T-12 is registered with its §12.1a row', () => {
	expect(T12.budget).toEqual(screenBudget('T-12'));
});
