// C3 SHELF in the /components/enc gallery (02 C3, QA-08): every state renders at 390 and 1280, 100 and 130 %, three
// phases and motion on and off, with no page overflow; only the rail scrolls sideways (C-SHELF-02); on wide one row
// shows and a repeat from higher up is hidden (C-SHELF-03); an empty shelf renders nothing and the error line keeps
// its Try again (C-SHELF-01). axe (QA-09) runs over the section in the `component` project.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { FRAMES, PHASES, TEXT_SIZES, frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

type Q = Parameters<typeof frameQuery>[0];
const at = (q: Partial<Q>): Q => ({
	frame: 'phone',
	text: 100,
	phase: 'peak',
	reduceMotion: false,
	section: 'C3',
	...q
});

async function open(page: Page, q: Q) {
	await page.setViewportSize({ width: FRAMES[q.frame].width, height: FRAMES[q.frame].height });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${frameQuery(q)}`, { waitUntil: 'networkidle' });
	await page.locator('section#C3').waitFor();
}

/** The visible cards of one gallery state's rail, with their boxes. */
function cards(page: Page, state: string) {
	return page.locator(`[data-state="${state}"] .rail > li`).evaluateAll((els) =>
		els.map((el) => {
			const r = el.getBoundingClientRect();
			return {
				hidden: (el as HTMLElement).hidden,
				dup: el.hasAttribute('data-dup'),
				top: r.top,
				left: r.left,
				right: r.right
			};
		})
	);
}

test('QA-08: every C3 state, at 390 and 1280, 100 and 130 %, three phases, motion on and off', async ({ page }) => {
	test.setTimeout(300_000);
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	for (const frame of ['phone', 'wide'] as const)
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true]) {
					const q = at({ frame, text, phase, reduceMotion });
					await open(page, q);
					const label = frameQuery(q);
					const page_ = await page.evaluate(() => ({
						width: document.documentElement.clientWidth,
						scroll: document.documentElement.scrollWidth
					}));
					expect(page_.scroll, `${label}: the page itself never scrolls sideways`).toBeLessThanOrEqual(page_.width);
					// A rail's cards run past the edge on purpose; everything else stays inside it.
					const boxes = await page
						.locator('section#C3 :is(h2, .head a, .cap, .err button, .err p)')
						.evaluateAll((els) =>
							els.map((el) => {
								const r = el.getBoundingClientRect();
								return { tag: el.tagName, right: r.right, h: r.height, over: el.scrollWidth > el.clientWidth + 1 };
							})
						);
					for (const b of boxes) {
						expect(b.right, `${label} ${b.tag}`).toBeLessThanOrEqual(page_.width);
						if (b.tag === 'A' || b.tag === 'BUTTON') expect(b.h, `${label} ${b.tag}`).toBeGreaterThanOrEqual(44);
						if (b.tag === 'H2') expect(b.over, `${label} ${b.tag}`).toBe(false);
					}
					await expect(page.locator('[data-state="lead-crate"] section[data-shelf]')).toBeVisible();
				}
	expect(errors).toEqual([]);
});

test('C-SHELF-02: on a phone only the rail scrolls sideways, snapping, with the next card peeking', async ({
	page
}) => {
	await open(page, at({}));
	const rail = page.locator('[data-state="lead-crate"] .rail');
	const css = await rail.evaluate((el) => {
		const s = getComputedStyle(el);
		return {
			overflowX: s.overflowX,
			snap: s.scrollSnapType,
			overscroll: s.overscrollBehaviorX,
			scrolls: el.scrollWidth > el.clientWidth
		};
	});
	// `x proximity` serialises as `x`: proximity is the default strictness.
	expect(css).toEqual({ overflowX: 'auto', snap: 'x', overscroll: 'contain', scrolls: true });
	const width = await page.evaluate(() => document.documentElement.clientWidth);
	const peeking = (await cards(page, 'lead-crate')).filter((c) => c.left < width && c.right > width);
	expect(peeking).toHaveLength(1);
	// Phones keep their repeats (C-SHELF-03): the room-loves shelf shows every card.
	expect((await cards(page, 'neutral-caption')).every((c) => !c.hidden)).toBe(true);
	await expect(page.locator('[data-state="all-repeats"] section[data-shelf]')).toHaveCount(1);
});

test('#4565: Tab onto the card the rail half shows, and the rail brings the whole card in', async ({ page }) => {
	await open(page, at({}));
	const width = await page.evaluate(() => document.documentElement.clientWidth);
	const peek = (await cards(page, 'lead-crate')).findIndex((c) => c.left < width && c.right > width);
	expect(peek).toBeGreaterThan(0);
	const li = page.locator('[data-state="lead-crate"] .rail > li').nth(peek);
	// Tab from the card before it, so the focus is the keyboard's.
	await li.locator('xpath=preceding-sibling::li[1]').locator('button, a').last().focus();
	await page.keyboard.press('Tab');
	await expect(li.locator(':focus')).toHaveCount(1);
	await expect.poll(() => li.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(width);
});

test('C-SHELF-03, R2-11: on wide a shelf shows one row, and a song shown higher on the page is hidden', async ({
	page
}) => {
	await open(page, at({ frame: 'wide' }));
	const row = await cards(page, 'one-row');
	const shown = row.filter((c) => !c.hidden);
	expect(shown.length).toBeGreaterThan(1);
	expect(shown.length).toBeLessThan(row.length);
	expect(new Set(shown.map((c) => Math.round(c.top))).size).toBe(1);
	expect(row.filter((c) => c.dup).every((c) => c.hidden)).toBe(true);
	const loves = await cards(page, 'neutral-caption');
	expect(loves.filter((c) => c.dup)).toHaveLength(3);
	expect(loves.filter((c) => !c.hidden)).toHaveLength(1);
	// A shelf whose songs are all repeats leaves no heading over nothing; the phone keeps it.
	await expect(page.locator('[data-state="all-repeats"] section[data-shelf]')).toHaveCount(0);
	// The caption is a plain meta line on wide.
	const cap = page.locator('[data-state="lead-crate"] .cap .tag');
	expect(await cap.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
});

test('C3: the shelf is a labelled section with a list rail; captions, See all and ⋯ as declared', async ({ page }) => {
	await open(page, at({}));
	const lead = page.locator('[data-state="lead-crate"] section[data-shelf="featured-crate"]');
	await expect(lead).toHaveAccessibleName('Belters');
	await expect(lead.locator('ul[role="list"] > li')).toHaveCount(8);
	await expect(lead.locator('.cap .tag')).toHaveAttribute('data-variant', 'host');
	await expect(lead.getByRole('link', { name: 'See all' })).toHaveAttribute('href', '#C3');
	await expect(lead.getByRole('button', { name: 'More for Belters' })).toHaveAttribute('aria-haspopup', 'menu');
	await expect(page.locator('[data-state="neutral-caption"] .cap .tag')).toHaveAttribute('data-variant', 'neutral');
	const bare = page.locator('[data-state="bare"] section[data-shelf]');
	await expect(bare.locator('.cap, .head a')).toHaveCount(0);
	for (const state of ['loading-rail', 'loading-one-row'])
		await expect(page.locator(`[data-state="${state}"] [role="status"]`)).toHaveCount(1);
});

test('C-SHELF-01: an empty shelf renders nothing; the error line keeps a Try again the keyboard reaches', async ({
	page
}) => {
	await open(page, at({}));
	await expect(page.locator('[data-state="empty"]')).toBeEmpty();
	const err = page.locator('[data-state="error"]');
	await expect(err.locator('[role="status"]')).toContainText("Some ideas didn't load.");
	await expect(err).not.toContainText('still work');
	const before = await page.locator('[data-state="lead-crate"] .cap .tag svg').innerHTML();
	await err.getByRole('button', { name: 'Try again' }).focus();
	await page.keyboard.press('Enter');
	await expect.poll(() => page.locator('[data-state="lead-crate"] .cap .tag svg').innerHTML()).not.toBe(before);
});
