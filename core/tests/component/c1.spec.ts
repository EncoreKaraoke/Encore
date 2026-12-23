// C1 on the gallery (02 C1, C-NOW-01..05; QA-08, QA-09): every Now bar state at 390 and 1280, in every phase with reduced motion on and off, under quality(page) and axe; then the lines, Clap, --dock-h and the keyboard.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { PHASES, frameQuery, type FrameParams } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';
import { SEP } from '$lib/copy/sep';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 800 } } as const;
const n = en.nowbar;

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=C1', '[data-state-name="browsing"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function openC1(page: Page, p: Partial<FrameParams> = {}): Promise<void> {
	const frame = p.frame ?? 'phone';
	await page.setViewportSize(SIZES[frame === 'wide' ? 'wide' : 'phone']);
	await page.emulateMedia({ reducedMotion: p.reduceMotion ? 'reduce' : 'no-preference' });
	await watchQuality(page);
	const q = frameQuery({
		frame,
		phase: p.phase ?? 'peak',
		reduceMotion: !!p.reduceMotion,
		section: 'C1'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('[data-state-name]').first().waitFor();
}

const state = (page: Page, id: string) => page.locator(`[data-state-name="${id}"]`);
/** A pill line as seen: without the zero-size joins that only the button's name reads. */
const seen = (page: Page, id: string, line: 'l1' | 'l2') =>
	state(page, id)
		.locator(`.${line}`)
		.evaluate((el) => {
			const copy = el.cloneNode(true) as Element;
			copy.querySelectorAll('.join').forEach((j) => j.remove());
			return copy.textContent;
		});

/** `walk`: the focus walk reaches every stop (#2203), so it runs once per frame size, at peak, motion on. */
async function check(page: Page, frame: 'phone' | 'wide', walk = false): Promise<string[]> {
	const q = await quality(page, { surface: frame, ...(walk ? {} : { skip: ['focus'] as const }) });
	const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
	return [
		...(q.length ? [formatFailures(q)] : []),
		...axe.violations.map((v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((x) => x.target.join(' ')).join(', ')}`)
	];
}

for (const frame of ['phone', 'wide'] as const)
	test(`QA-08, QA-09: every Now bar state passes quality and axe at ${frame}`, async ({ page }) => {
		await openC1(page, { frame });
		expect(await state(page, 'browsing').count()).toBe(1);
		const found = await check(page, frame, true);
		expect(found, found.join('\n')).toEqual([]);
	});

test('QA-08: every Now bar state passes in every phase with reduced motion on and off', async ({ page }) => {
	test.setTimeout(120_000);
	const found: string[] = [];
	for (const phase of PHASES)
		for (const reduceMotion of [false, true]) {
			await openC1(page, { phase, reduceMotion });
			for (const f of await check(page, 'phone')) found.push(`${phase} ${reduceMotion}: ${f}`);
		}
	expect(found, found.join('\n')).toEqual([]);
});

test('C1 line 1 is the song playing now, with " · Paused" while paused, offline and while the TV reconnects', async ({
	page
}) => {
	await openC1(page);
	const want: [string, string][] = [
		['browsing', 'Mr Brightside'],
		['paused', 'Mr Brightside' + n.paused],
		['offline-in-line', 'Mr Brightside' + n.paused],
		['tv-reconnecting', 'Mr Brightside' + n.paused],
		// NG-037: your song is the song playing; You're next never replaces the one that plays.
		['singing', 'Valerie'],
		['next', 'Mr Brightside'],
		['next-song', 'Zombie'],
		['up-gap', 'Purple Rain'],
		['after-mine', 'Toxic'],
		['failed-playing', 'Dancing Queen'],
		['failed-gap', 'Purple Rain'],
		['duet', 'Shallow'],
		['nobody', n.nobody],
		['pre-setup', n.preParty]
	];
	for (const [id, text] of want) expect(await seen(page, id, 'l1'), id).toBe(text);
});

test('C1 line 2 for each state, and each overlapping pair shows the higher one (DL-BLD-09)', async ({ page }) => {
	await openC1(page);
	const theo = (status: string) => `Theo${SEP}${status}`;
	const want: [string, string][] = [
		['browsing', theo(n.notInLine)],
		['in-line', theo(n.inLine(3, 2))],
		['next', theo(n.nextSong(''))],
		['singing', n.singingLeft('2:14')],
		// NG-037's table: the singer, then your status.
		['next-song', `Priya${SEP}${n.nextSong('Purple Rain')}`],
		['up-gap', n.upStarts(8)],
		['after-mine', `Lee${SEP}${n.niceOne('Jolene', 6)}`],
		// A next song that can't be made says the line row's words; "Couldn't play" is the gap's, after it failed on stage.
		['failed-playing', `Maya${SEP}${n.cantMake}`],
		['failed-gap', n.failedKept],
		['duet', `${n.duet('Theo', 'Priya')}${SEP}${n.notInLine}`],
		// #5195: Nobody's singing is the whole bar.
		['nobody', ''],
		['pre-setup', n.setupToFix(2)],
		['pre-ready', n.readyToStart],
		['out', theo(n.outKept)],
		// #4080: the banner says Reconnecting and Connected; the bar keeps only your place.
		['offline', 'Theo'],
		['offline-in-line', theo(en.state.conn.pillPlace(3))],
		['tv-reconnecting', n.tvReconnecting],
		['back', theo(n.inLine(3, 2))],
		['pair-offline-tv', theo(en.state.conn.pillPlace(3))],
		['pair-offline-singing', ''],
		['pair-tv-singing', n.tvReconnecting],
		['pair-tv-next', n.tvReconnecting],
		['pair-singing-next', n.singingLeft('2:14')],
		// G-18 §5: before the party, the setup line wins over your place.
		['pair-in-line-pre', n.setupToFix(2)]
	];
	for (const [id, text] of want) expect(await seen(page, id, 'l2'), id).toBe(text);
});

test('NG-037 rule 5: the bar is highlighted only when its content is your song', async ({ page }) => {
	await openC1(page);
	for (const id of ['singing', 'up-gap', 'failed-gap'])
		await expect(state(page, id).locator('.pill'), id).toHaveAttribute('data-mine', '');
	for (const id of ['browsing', 'next', 'next-song', 'after-mine', 'failed-playing', 'nobody'])
		await expect(state(page, id).locator('.pill'), id).not.toHaveAttribute('data-mine', /.*/);
});

test('AT-SH-04: at 360 a long title ellipsizes and "Couldn\'t play · spot kept" reads in full', async ({ page }) => {
	await openC1(page);
	await page.setViewportSize({ width: 360, height: 780 });
	const s = state(page, 'failed-long');
	await s.scrollIntoViewIfNeeded();
	const l1 = await s.locator('.l1').evaluate((el) => el.scrollWidth > el.clientWidth);
	expect(l1, 'line 1 is cut').toBe(true);
	expect(await seen(page, 'failed-long', 'l2')).toBe(n.failedKept);
	const st = s.locator('.l2 .st');
	expect(await st.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the status is whole').toBe(true);
});

// NG-037's new states, as seen: the gap with your turn starting, Nice one, and the two failed ones at 390; the long
// failed title at 360. The tube moves, so it's masked.
test.describe('NG-037 bar baselines', () => {
	const shot = (page: Page, id: string) =>
		expect(state(page, id).locator('.pill')).toHaveScreenshot(`c1-bar-${id}.png`, {
			animations: 'disabled',
			mask: [state(page, id).locator('.prog')]
		});
	for (const id of ['up-gap', 'after-mine', 'failed-playing', 'failed-gap'])
		test(`${id} at 390`, async ({ page }) => {
			await openC1(page, { reduceMotion: true });
			await state(page, id).scrollIntoViewIfNeeded();
			await shot(page, id);
		});
	test('failed-long at 360', async ({ page }) => {
		await openC1(page, { reduceMotion: true });
		await page.setViewportSize({ width: 360, height: 780 });
		await state(page, 'failed-long').scrollIntoViewIfNeeded();
		await shot(page, 'failed-long');
	});
});

test('C1 right side: Clap while a song plays, Get ready when next, and no Clap while Offline or TV reconnecting', async ({
	page
}) => {
	await openC1(page);
	await expect(state(page, 'browsing').getByRole('button', { name: en.cheer.clapFor('Theo') })).toBeVisible();
	await expect(state(page, 'paused').getByRole('button', { name: en.cheer.clapFor('Theo') })).toBeVisible();
	await expect(state(page, 'next').getByRole('button', { name: n.getReady })).toBeVisible();
	for (const id of [
		'offline',
		'offline-in-line',
		'tv-reconnecting',
		'pair-offline-tv',
		'pair-tv-next',
		'singing',
		'nobody'
	])
		await expect(state(page, id).getByRole('button', { name: /^Clap/ }), id).toHaveCount(0);
	await expect(state(page, 'pair-tv-next').getByRole('button', { name: n.getReady })).toHaveCount(0);
	// NG-037 rule 4: your song has Pause, never End (End stays in the Singing sheet); offline there is none.
	const pause = { name: en.room.playback.pause, exact: true };
	await expect(state(page, 'singing').getByRole('button', pause)).toBeVisible();
	await expect(state(page, 'pair-offline-singing').getByRole('button', pause)).toHaveCount(0);
	await expect(state(page, 'singing').getByRole('button', { name: en.room.playback.endSong })).toHaveCount(0);
	// The gap: your song in its intro or failed has no button; a failed next song over another keeps Clap.
	for (const id of ['up-gap', 'failed-gap'])
		await expect(state(page, id).locator('.end, .ready, .clap'), id).toHaveCount(0);
	await expect(state(page, 'failed-playing').getByRole('button', { name: en.cheer.clapFor('Maya') })).toBeVisible();
	await expect(state(page, 'next-song').getByRole('button', { name: n.getReady })).toBeVisible();
});

test("#2991: at 320 the handle's 44 px target never takes a tap on Get ready or Clap", async ({ page }) => {
	await openC1(page);
	await page.setViewportSize({ width: 320, height: 640 });
	for (const [id, name] of [
		['next', n.getReady],
		['browsing', en.cheer.clapFor('Theo')]
	] as const) {
		const action = state(page, id).getByRole('button', { name });
		await action.scrollIntoViewIfNeeded();
		// Every point where the handle's target and the action overlap must land on the action.
		const { tried, stolen } = await action.evaluate((btn, sel) => {
			const handleEl = document.querySelector(`${sel} .handle`)!;
			const handle = handleEl.getBoundingClientRect();
			const a = btn.getBoundingClientRect();
			const [x0, x1] = [Math.max(a.left, handle.left), Math.min(a.right, handle.right)];
			const [y0, y1] = [Math.max(a.top, handle.top), Math.min(a.bottom, handle.bottom)];
			const bad: string[] = [];
			let n = 0;
			for (let x = x0 + 0.5; x < x1; x += 2)
				for (let y = y0 + 0.5; y < y1; y += 2) {
					n++;
					// The action's rounded corners fall to its own wrapper; what must never answer is the handle.
					if (handleEl.contains(document.elementFromPoint(x, y))) bad.push(`${x},${y}`);
				}
			return { tried: n, stolen: bad };
		}, `[data-state-name="${id}"]`);
		// The pill's top inset is the handle's reach below its edge, so its target ends above the row: no point of
		// the action is under it at all (it once covered 28 × 18 px of Get ready at 320, and the open button's top).
		expect(tried, `${id}: points of ${name} under the handle's target`).toBe(0);
		expect(stolen, `${id}: points of ${name} the handle takes`).toEqual([]);
	}
});

test('C-NOW-05: the pill is one button named by both lines, the handle names a new thing, the tab bar is Main', async ({
	page
}) => {
	await openC1(page);
	const exact = true;
	const inLine = `Theo${SEP}${n.inLine(3, 2)}`;
	await expect(
		state(page, 'in-line').getByRole('button', { name: n.pillAria('Mr Brightside', inLine, n.openNow), exact })
	).toBeVisible();
	await expect(
		state(page, 'paused').getByRole('button', {
			name: n.pillAria('Mr Brightside' + n.paused, inLine, n.openNow),
			exact
		})
	).toBeVisible();
	await expect(
		state(page, 'nobody').getByRole('button', { name: n.pillAria(n.nobody, '', n.openNow), exact })
	).toBeVisible();
	await expect(
		state(page, 'new-dot').getByRole('button', { name: n.handleAria + n.newReason(n.dot.lock('Alex', 1, false)) })
	).toBeVisible();
	await expect(state(page, 'hint').getByRole('button', { name: n.hintLine })).toBeVisible();
	// R4A-06: never over "You're next", whose line 2 stays.
	await expect(state(page, 'hint-next')).not.toContainText(n.hintLine);
	await expect(state(page, 'hint-next').getByRole('button', { name: n.hintLine })).toHaveCount(0);
	const nav = state(page, 'keyboard').getByRole('navigation', { name: en.nav.label });
	await expect(nav.getByRole('link', { name: en.nav.discover })).toHaveAttribute('aria-current', 'page');
	await expect(nav.getByRole('link', { name: en.nav.you })).not.toHaveAttribute('aria-current', /.+/);
	// #5495: the tabs stay while you sing, under the mini-bar.
	await expect(state(page, 'bar-singing').getByRole('navigation')).toHaveCount(1);
});

test('C-NOW-01: line 1 and the singer are one line then "…" (the status never is, NG-056)', async ({ page }) => {
	// One line is cut where it runs out (#5806): laid out on one line, with text-overflow's "…", not a clamp's.
	await openC1(page);
	for (const sel of ['.l1', '.l2 .lead']) {
		const one = await state(page, 'long-name')
			.locator(sel)
			.evaluate((el) => {
				const r = document.createRange();
				r.selectNodeContents(el);
				const tops = new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top)));
				return { lines: tops.size, overflow: getComputedStyle(el).textOverflow };
			});
		expect(one, sel).toEqual({ lines: 1, overflow: 'ellipsis' });
	}
});

test('C-NOW-02, C-NOW-03 (gate claim 3): --dock-h is the bar height, and 0rem while a field has focus on a phone', async ({
	page
}) => {
	await openC1(page);
	const bar = state(page, 'keyboard').locator('[data-dock]');
	const dockH = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--dock-h'));
	const heightRem = await bar.evaluate(
		(el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(document.documentElement).fontSize)
	);
	expect(heightRem).toBeGreaterThan(4);
	await expect.poll(dockH).toBe(`${Number(heightRem.toFixed(3))}rem`);

	await state(page, 'keyboard').getByRole('searchbox').focus();
	await expect(bar).toHaveAttribute('data-keyboard', 'true');
	await expect.poll(dockH).toBe('0rem');
	await expect(bar).toBeHidden();

	await page.keyboard.press('Tab');
	await expect(bar).not.toHaveAttribute('data-keyboard');
	await expect.poll(dockH).toBe(`${Number(heightRem.toFixed(3))}rem`);
});

test('C-NOW-03: on a touch phone a keyboard-sized height loss hides the bar, but rotating does not', async ({
	browser
}) => {
	const ctx = await browser.newContext({ viewport: SIZES.phone, isMobile: true, hasTouch: true });
	const page = await ctx.newPage();
	const q = frameQuery({ frame: 'phone', phase: 'peak', reduceMotion: false, section: 'C1' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	const bar = state(page, 'keyboard').locator('[data-dock]');
	const dockH = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--dock-h'));
	await expect(bar).toBeVisible();

	// The visual viewport loses 244 px with the width kept: a keyboard.
	await page.setViewportSize({ width: SIZES.phone.width, height: 600 });
	await expect(bar).toHaveAttribute('data-keyboard', 'true');
	await expect.poll(dockH).toBe('0rem');
	await page.setViewportSize(SIZES.phone);
	await expect(bar).not.toHaveAttribute('data-keyboard');

	// Turned to landscape: the height drops 454 px, but the width changed, so it is no keyboard (#2356 review).
	await page.setViewportSize({ width: SIZES.phone.height, height: SIZES.phone.width });
	await page.waitForTimeout(300);
	await expect(bar).not.toHaveAttribute('data-keyboard');
	await expect(bar).toBeVisible();
	await expect.poll(dockH).not.toBe('0rem');
	await ctx.close();
});

test('C-NOW-03: a mouse on a wide screen hides nothing', async ({ page }) => {
	await openC1(page, { frame: 'wide' });
	const bar = state(page, 'keyboard').locator('[data-dock]');
	await state(page, 'keyboard').getByRole('searchbox').focus();
	await expect(bar).not.toHaveAttribute('data-keyboard');
	await expect(bar).toBeVisible();
});

test('QA-08 keyboard: Tab goes handle, pill, Clap', async ({ page }) => {
	await openC1(page);
	const s = state(page, 'browsing');
	await s.getByRole('button', { name: n.handleAria }).focus();
	await page.keyboard.press('Tab');
	await expect(
		s.getByRole('button', { name: n.pillAria('Mr Brightside', `Theo${SEP}${n.notInLine}`, n.openNow) })
	).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(s.getByRole('button', { name: en.cheer.clapFor('Theo') })).toBeFocused();
});
