// 04 §11 TV-59 and TV-69 on the built T-04, each check proved first on a fixture page that breaks it.
// TV-59: the lyric rows are built one line ahead: a row that becomes the sung one was the next one before, never
// built at its own swap, and the stack never holds more than 4 rows. TV-69: the progress fill is one animation per
// song segment, re-created only at a resume or a seek, with no transition and no `style` write; paused, it holds
// still as one inline `scaleX` and no animation (#3800), set at the pause and removed at the resume.
import { expect, type Page } from '@playwright/test';
import { test } from '../../world/fixtures';
import { openTvFixture } from '../../world/tv-fixture-page';
import { openTvRoom } from '../../world/tv-room';
import { songWav } from '../../world/audio';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = 'main.scene[data-screen="T-04"]';
/** TV-49's most rows in the stack. */
const MAX_ROWS = 4;

interface Rows {
	most: number;
	swaps: number;
	cold: string[];
}

/** From now: every swap of the stack at `sel` (a row taking `data-role="cur"`), and the most `.ly` rows it held. */
const watchRows = (page: Page, sel: string) =>
	page.evaluate((sel) => {
		const stack = document.querySelector(sel)!;
		const w: Rows = { most: stack.querySelectorAll('.ly').length, swaps: 0, cold: [] };
		(window as unknown as { __rows: Rows }).__rows = w;
		const role = new Map<Element, string | null>();
		const note = () => stack.querySelectorAll('.ly').forEach((el) => role.set(el, el.getAttribute('data-role')));
		note();
		new MutationObserver((records) => {
			const added = records.flatMap((r) => [...r.addedNodes]);
			w.most = Math.max(w.most, stack.querySelectorAll('.ly').length);
			for (const el of stack.querySelectorAll('.ly[data-role="cur"]')) {
				const was = role.get(el);
				if (was === 'cur') continue;
				w.swaps++;
				const text = el.textContent?.trim().slice(0, 24) ?? '';
				if (added.some((n) => n === el || n.contains(el))) w.cold.push(`"${text}" was built at its own swap`);
				else if (was !== 'next') w.cold.push(`"${text}" became the sung row from ${was ?? 'nothing'}, not next`);
			}
			note();
		}).observe(stack, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-role'] });
	}, sel);

/** TV-59's lines for what `watchRows` saw. */
async function rowFailures(page: Page): Promise<{ swaps: number; failures: string[] }> {
	const w = await page.evaluate(() => (window as unknown as { __rows: Rows }).__rows);
	const failures = w.cold.map((c) => `TV-59: ${c}`);
	if (w.most > MAX_ROWS) failures.push(`TV-59: ${w.most} lyric rows at once, over ${MAX_ROWS}`);
	return { swaps: w.swaps, failures };
}

interface Fill {
	marks: number[];
	/** The marks that were pauses: a held still is good only after one. */
	pauses: number[];
	made: number[];
	counts: number[];
	/** Each `style` write: when, and the attribute after it. */
	writes: { at: number; style: string }[];
	swapped: boolean;
	transition: string;
}

/** A paused fill holds still (#3800): no animation, only an inline `scaleX` where it stopped. */
const STILL = /^(transform: scaleX\([\d.e-]+\);)?$/;

/** From now: the fill at `sel`, sampled every 50 ms: its animations, each time the one it runs is a new one, and its
 *  `style` writes. `markFill` stamps an injected pause, resume or seek. A held still counts as one animation only
 *  while the room is paused: after a pause mark, until `after` ms past the change that follows it. */
const watchFill = (page: Page, sel: string, after = AFTER_MARK_MS) =>
	page.evaluate(
		({ sel, after }) => {
			const el = document.querySelector<HTMLElement>(sel)!;
			const w: Fill = { marks: [], pauses: [], made: [], counts: [], writes: [], swapped: false, transition: '' };
			const paused = (t: number) => {
				const p = w.pauses.at(-1);
				const later = w.marks.filter((m) => p !== undefined && m > p);
				return p !== undefined && (later.length === 0 || (later.length === 1 && t <= later[0]! + after));
			};
			(window as unknown as { __fill: Fill }).__fill = w;
			w.transition = getComputedStyle(el).transitionProperty;
			new MutationObserver((r) =>
				r.forEach(() => w.writes.push({ at: performance.now(), style: el.getAttribute('style') ?? '' }))
			).observe(el, { attributes: true, attributeFilter: ['style'] });
			let last: Animation | null = el.getAnimations()[0] ?? null;
			setInterval(() => {
				if (document.querySelector(sel) !== el) w.swapped = true;
				const anims = el.getAnimations();
				// Held: no animation and the inline scaleX it stopped at, while the room is paused.
				const held = anims.length === 0 && el.style.transform.startsWith('scaleX(') && paused(performance.now());
				if (anims.length !== 1 && !held) w.counts.push(anims.length);
				if ((anims[0] ?? null) !== last) {
					w.made.push(performance.now());
					last = anims[0] ?? null;
				}
			}, 50);
		},
		{ sel, after }
	);

/** Stamps an injected change; `pause` when it pauses the room. */
const markFill = (page: Page, pause = false) =>
	page.evaluate((pause) => {
		const w = (window as unknown as { __fill: Fill }).__fill;
		const at = performance.now();
		w.marks.push(at);
		if (pause) w.pauses.push(at);
	}, pause);

/** How long after an injected change its new animation may first be seen: the snapshot's trip and a frame or two. */
const AFTER_MARK_MS = 3_000;

/** TV-69's lines for what `watchFill` saw. */
async function fillFailures(page: Page): Promise<string[]> {
	const w = await page.evaluate(() => (window as unknown as { __fill: Fill }).__fill);
	const out: string[] = [];
	if (w.transition !== 'none') out.push(`TV-69: the fill's transition-property is ${w.transition}`);
	// The only writes are a pause's still and the resume's removal of it, each at its change.
	const near = (t: number) => w.marks.some((m) => m <= t && t <= m + AFTER_MARK_MS);
	const styles = w.writes.filter((x) => !near(x.at) || !STILL.test(x.style)).length;
	if (styles) out.push(`TV-69: ${styles} style writes on the fill`);
	if (w.swapped) out.push('TV-69: the fill element was replaced');
	const many = w.counts.filter((n) => n !== 1);
	if (many.length) out.push(`TV-69: ${many.length} samples without exactly one animation (${[...new Set(many)]})`);
	// Each re-make belongs to the latest change before it, if it came within AFTER_MARK_MS: one per change at most.
	const per = new Map<number, number[]>();
	let stray = 0;
	for (const t of w.made) {
		const m = w.marks.filter((m) => m <= t).at(-1);
		if (m === undefined || t > m + AFTER_MARK_MS) stray++;
		else per.set(m, [...(per.get(m) ?? []), Math.round(t - m)]);
	}
	if (stray) out.push(`TV-69: the animation was re-created ${stray}× with no pause, resume or seek`);
	for (const [m, after] of per)
		if (after.length > 1)
			out.push(
				`TV-69: re-created ${after.length}× after change ${w.marks.indexOf(m) + 1} (at +${after.join(', +')} ms)`
			);
	return out;
}

const ROWS = ['prev', 'cur', 'next', 'far'].map((r, i) => `<p class="ly" data-role="${r}">line ${i}</p>`).join('');
/** Moves every row's role up one, and builds the new far row: a stack built one line ahead. */
const AHEAD = `let n=4;setInterval(()=>{const s=document.querySelector('.lyrics');s.querySelector('[data-role=prev]').remove();
for(const [a,b] of [['cur','prev'],['next','cur'],['far','next']])s.querySelector('[data-role='+a+']').dataset.role=b;
const p=document.createElement('p');p.className='ly';p.dataset.role='far';p.textContent='line '+n++;s.append(p)},300)`;
/** Rebuilds the whole stack at every swap, with one row too many. */
const COLD = `let n=0;setInterval(()=>{const s=document.querySelector('.lyrics');s.replaceChildren(...['prev','cur','next',
'far','far'].map((r)=>{const p=document.createElement('p');p.className='ly';p.dataset.role=r;p.textContent='line '+n++;
return p}))},300)`;

test('TV-59 check: a stack built one line ahead passes; one rebuilt at each swap, with 5 rows, fails', async ({
	page
}) => {
	await openTvFixture(page, `<div class="lyrics">${ROWS}</div>`, '', AHEAD);
	await watchRows(page, '.lyrics');
	await page.waitForTimeout(1_000);
	const ok = await rowFailures(page);
	expect(ok.failures).toEqual([]);
	expect(ok.swaps).toBeGreaterThanOrEqual(2);

	await openTvFixture(page, `<div class="lyrics">${ROWS}</div>`, '', COLD);
	await watchRows(page, '.lyrics');
	await page.waitForTimeout(1_000);
	const bad = (await rowFailures(page)).failures;
	expect(bad).toContain(`TV-59: 5 lyric rows at once, over ${MAX_ROWS}`);
	expect(bad.some((f) => /was built at its own swap/.test(f))).toBe(true);
});

test('TV-69 check: one animation re-made at a mark, or held still after a pause, passes; a still with no pause, a transition, style writes and a re-made one fail', async ({
	page
}) => {
	const one = `const f=document.querySelector('.fill');let a=f.animate([{transform:'scaleX(0)'},{transform:'scaleX(1)'}],60000);
window.again=()=>{a.cancel();a=f.animate([{transform:'scaleX(.5)'},{transform:'scaleX(1)'}],30000)};
window.hold=()=>{a.cancel();f.style.transform='scaleX(0.5)'};
window.resume=()=>{f.style.removeProperty('transform');window.again()}`;
	const call = (fn: string) => page.evaluate((fn) => (window as unknown as Record<string, () => void>)[fn]!(), fn);
	await openTvFixture(page, '<div class="fill"></div>', '.fill{transition:none}', one);
	await watchFill(page, '.fill');
	await page.waitForTimeout(300);
	// A seek, then a pause held still and its resume.
	for (const fn of ['again', 'hold', 'resume']) {
		await markFill(page, fn === 'hold');
		await call(fn);
		await page.waitForTimeout(500);
	}
	expect(await fillFailures(page)).toEqual([]);

	// The same still at a seek, not a pause: a fill with no animation while the song plays.
	await openTvFixture(page, '<div class="fill"></div>', '.fill{transition:none}', one);
	await watchFill(page, '.fill');
	await markFill(page);
	await call('hold');
	await page.waitForTimeout(500);
	expect(await fillFailures(page)).toEqual([
		expect.stringMatching(/^TV-69: \d+ samples without exactly one animation \(0\)$/)
	]);

	await openTvFixture(page, '<div class="fill"></div>', '.fill{transition:transform .2s}', one);
	await watchFill(page, '.fill');
	await page.evaluate(() => {
		const f = document.querySelector<HTMLElement>('.fill')!;
		f.style.transform = 'scaleX(.6)';
		(window as unknown as { again: () => void }).again();
	});
	await page.waitForTimeout(500);
	expect(await fillFailures(page)).toEqual([
		"TV-69: the fill's transition-property is transform",
		'TV-69: 1 style writes on the fill',
		'TV-69: the animation was re-created 1× with no pause, resume or seek'
	]);

	// One change, then a re-make at each of two line changes inside its window: one too many.
	await openTvFixture(page, '<div class="fill"></div>', '.fill{transition:none}', one);
	await watchFill(page, '.fill');
	await markFill(page);
	for (let i = 0; i < 3; i++) {
		await page.evaluate(() => (window as unknown as { again: () => void }).again());
		await page.waitForTimeout(400);
	}
	expect(await fillFailures(page)).toEqual([expect.stringMatching(/^TV-69: re-created 3× after change 1 \(at \+/)]);
});

test('TV-59: over 30 s at theo each sung row was the next one first, and the stack holds at most 4 rows', async ({
	browser,
	world
}) => {
	test.setTimeout(90_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', motion: 'no-preference', wav: songWav() });
	try {
		await expect(tv.page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
		await watchRows(tv.page, `${STAGE} .lyrics`);
		// theo's lines are 4 s long with a 0.5 s gap: six or seven swaps.
		await tv.page.waitForTimeout(30_000);
		const { swaps, failures } = await rowFailures(tv.page);
		expect(failures).toEqual([]);
		expect(swaps).toBeGreaterThanOrEqual(5);
	} finally {
		await tv.close();
	}
});

test('TV-69: the progress fill is one animation, held still at a pause, re-made only at a resume and a seek', async ({
	browser,
	world
}) => {
	test.setTimeout(90_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', motion: 'no-preference', wav: songWav() });
	const fill = `${STAGE} [data-tv-header] .fill`;
	try {
		await expect(tv.page.locator(fill)).toHaveCount(1);
		await watchFill(tv.page, fill);
		// Each change comes 4 s after the last, so a stray re-make between them shows.
		for (const state of ['T-04/paused', 'T-04', 'T-04/soon']) {
			await tv.page.waitForTimeout(4_000);
			await markFill(tv.page, state === 'T-04/paused');
			await tv.load('theo', state);
		}
		await tv.page.waitForTimeout(4_000);
		// The seek too makes one, where the audio lands (#3640).
		expect(await fillFailures(tv.page)).toEqual([]);
		const made = await tv.page.evaluate(() => (window as unknown as { __fill: Fill }).__fill.made.length);
		expect(made, 'a new animation at each change').toBeGreaterThanOrEqual(3);
	} finally {
		await tv.close();
	}
});
