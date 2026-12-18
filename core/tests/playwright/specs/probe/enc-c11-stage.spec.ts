// C11 TV lyric stage in the gallery (ENC-DS-115; QA-08, QA-09, DS-25, DL-BLD-08): every state, 960 x 540 only, at
// font scale 1.0 and 1.3, three phases, reduced motion on and off. No overflow, TV text floors (TV-06), contrast,
// nothing focusable (T-04 §6), no blur (TV-14, TV-70), transform/opacity motion only (TV-13), reduced motion.
// shortcut: axe-core is ENC-DS-010's harness (#1885); these checks are the QA-08 floor until it lands.
import { test, expect, type Locator, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { jump, stopClock } from '../../world/clock';
import { FRAMES, PHASES, TEXT_SIZES, frameQuery } from '$lib/gallery/enc/registry';
import { t } from '$lib/copy/en-tv';

const STATES = [
	'live',
	'singing',
	'duet',
	'get-ready',
	'paused',
	'instrumental',
	'no-lyrics',
	'slow-network',
	'reconnecting',
	'room-notice',
	'room-notice-ends',
	'room-notice-late',
	'room-notice-stale',
	'nobody-next',
	'then-again',
	'then-again-duet',
	'next-picking',
	'next-picking-soon',
	'then-again-soon',
	'last-song',
	'words-only',
	'words-duet',
	'cheers-empty',
	'cheers-one',
	'cheers-merged',
	'cheers-dense',
	'cheers-hype',
	'host-locks'
];

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

const url = (text: 100 | 130, phase: (typeof PHASES)[number], reduceMotion: boolean) =>
	`${gallery.baseURL}/components/enc/frame?${frameQuery({ frame: 'tv', text, phase, reduceMotion, section: 'C11' })}`;

async function open(page: Page, text: 100 | 130, phase: (typeof PHASES)[number], reduceMotion: boolean) {
	await page.setViewportSize({ width: FRAMES.tv.width, height: FRAMES.tv.height });
	await page.goto(url(text, phase, reduceMotion), { waitUntil: 'networkidle' });
	await page.locator('[data-section="C11"] [data-case="words-duet"]').waitFor();
	if (text === 130) await expect(page.locator('html')).toHaveAttribute('data-text', '130');
}

/** Every QA-08 finding on the page, as strings: an empty list passes. */
function findings(page: Page) {
	return page.evaluate(() => {
		const out: string[] = [];
		const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
		const lum = ([r, g, b]: number[]) => {
			const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
			return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
		};
		const bgOf = (el: Element | null): number[] => {
			for (; el; el = el.parentElement) {
				const c = rgb(getComputedStyle(el).backgroundColor);
				if (c.length >= 3 && (c[3] ?? 1) === 1) return c;
			}
			return [0, 0, 0];
		};
		if (document.documentElement.scrollWidth > document.documentElement.clientWidth)
			out.push(`page scrolls sideways: ${document.documentElement.scrollWidth}`);
		for (const screen of document.querySelectorAll<HTMLElement>('[data-section="C11"] [data-case]')) {
			const name = screen.dataset.case;
			const cs = getComputedStyle(screen);
			const box = screen.getBoundingClientRect();
			const safe = {
				l: box.left + parseFloat(cs.paddingLeft) - 1,
				r: box.right - parseFloat(cs.paddingRight) + 1,
				t: box.top + parseFloat(cs.paddingTop) - 1,
				b: box.bottom - parseFloat(cs.paddingBottom) + 1
			};
			if (Math.round(box.width) !== 960 || Math.round(box.height) !== 540)
				out.push(`${name}: screen ${box.width}x${box.height}`);
			const walker = document.createTreeWalker(screen, NodeFilter.SHOW_TEXT);
			for (let n = walker.nextNode(); n; n = walker.nextNode()) {
				const el = n.parentElement!;
				if (!n.textContent?.trim() || el.closest('[aria-hidden="true"]')) continue;
				const s = getComputedStyle(el);
				if (s.display === 'none' || s.visibility === 'hidden' || el.closest('[data-fit="hidden"]')) continue;
				const range = document.createRange();
				range.selectNodeContents(n);
				// An ellipsised box shows only its own box; the cut text is not on screen.
				let clip: Element | null = el;
				while (clip && clip !== screen && getComputedStyle(clip).textOverflow !== 'ellipsis') clip = clip.parentElement;
				const rects = clip && clip !== screen ? [clip.getBoundingClientRect()] : [...range.getClientRects()];
				for (const r of rects) {
					if (r.left < safe.l || r.right > safe.r || r.top < safe.t || r.bottom > safe.b)
						out.push(`${name}: "${n.textContent.trim().slice(0, 30)}" outside the safe area`);
				}
				const size = parseFloat(s.fontSize);
				const sentence = /[.!?]$/.test(n.textContent.trim()) && n.textContent.trim().includes(' ');
				if (size < 20 || (sentence && size < 24)) out.push(`${name}: "${n.textContent.trim()}" at ${size}px`);
				// Clipped text: a box narrower than its text that does not end in an ellipsis.
				if (el.scrollWidth > el.clientWidth + 1 && s.textOverflow !== 'ellipsis' && s.overflow === 'hidden')
					out.push(`${name}: "${n.textContent.trim().slice(0, 30)}" clipped`);
				const fg = rgb(s.color);
				const [hi, lo] = [lum(fg), lum(bgOf(el))].sort((a, b) => b - a);
				const ratio = (hi + 0.05) / (lo + 0.05);
				const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
				if (ratio < (large ? 3 : 4.5)) out.push(`${name}: "${n.textContent.trim()}" contrast ${ratio.toFixed(2)}`);
			}
			// The band's parts side by side, never over each other: Up next's pill holds its own content (#5376).
			const parts = [...screen.querySelectorAll<HTMLElement>('.band .row > *')].filter((e) => e.offsetWidth > 0);
			for (let i = 1; i < parts.length; i++)
				if (parts[i - 1].getBoundingClientRect().right > parts[i].getBoundingClientRect().left + 1)
					out.push(`${name}: ${parts[i - 1].className} overlaps ${parts[i].className}`);
			for (const pill of screen.querySelectorAll<HTMLElement>('.band .next'))
				if (pill.scrollWidth > pill.clientWidth + 1) out.push(`${name}: Up next overflows its pill`);
			for (const el of screen.querySelectorAll<HTMLElement>('*')) {
				const s = getComputedStyle(el);
				if (s.filter !== 'none' || s.backdropFilter !== 'none') out.push(`${name}: filter on ${el.className}`);
				if (s.boxShadow !== 'none') out.push(`${name}: box-shadow on ${el.className}`);
				if (el.closest('.ly') && s.textShadow !== 'none') out.push(`${name}: text-shadow on lyric ${el.className}`);
				if (el.tabIndex >= 0 || el.matches('a[href], button, input, select, textarea'))
					out.push(`${name}: focusable ${el.tagName}`);
			}
		}
		return out;
	});
}

for (const text of TEXT_SIZES)
	for (const phase of PHASES)
		for (const reduceMotion of [false, true])
			test(`C11 at ${text === 100 ? '1.0' : '1.3'}, ${phase}, motion ${reduceMotion ? 'reduced' : 'on'}: every state fits and reads`, async ({
				page
			}) => {
				await open(page, text, phase, reduceMotion);
				const shown = await page
					.locator('[data-section="C11"] [data-case]')
					.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.case));
				expect(shown).toEqual(STATES);
				expect(await findings(page)).toEqual([]);
				// The current and next lines are never hidden by the fit (T-04 §3).
				// The song title asks for 12 em (04 §3, checked at 1.0).
				for (const name of ['singing', 'duet']) {
					const [w, em] = await page
						.locator(`[data-case="${name}"] .title`)
						.evaluate((e) => [e.getBoundingClientRect().width, parseFloat(getComputedStyle(e).fontSize)]);
					if (text === 100) expect(w, `${name} title width`).toBeGreaterThanOrEqual(12 * em - 1);
					expect(w, `${name} title is still readable`).toBeGreaterThanOrEqual(6 * em);
				}
				for (const name of ['singing', 'duet', 'words-only']) {
					const screen = page.locator(`[data-case="${name}"]`);
					await expect(screen.locator('.ly[data-role="cur"]')).toBeVisible();
					await expect(screen.locator('.ly[data-role="next"]')).toBeVisible();
				}
				const beat = page.locator('[data-case="singing"] .beat');
				if (reduceMotion || phase === 'late') await expect(beat).toHaveCount(phase === 'late' ? 0 : 1);
				if (reduceMotion) await expect(beat).toBeHidden();
			});

test('C11 motion: transform and opacity only, Get ready brightens once within 1.5 s, reduced motion runs nothing', async ({
	page
}) => {
	await open(page, 100, 'peak', false);
	const motion = await page.evaluate(() => {
		// The brighten runs once for 1.2 s from first paint, and a finished animation leaves getAnimations(): on a page
		// that takes longer than that to settle it was already gone. Replay it, so it is read while it runs.
		for (const el of document.querySelectorAll<HTMLElement>('[data-case="get-ready"] .next[data-soon] .overlay')) {
			el.style.animation = 'none';
			void el.offsetWidth;
			el.style.animation = '';
		}
		return document.getAnimations().map((a) => {
			const effect = a.effect as KeyframeEffect;
			const props = new Set(effect.getKeyframes().flatMap((k) => Object.keys(k)));
			for (const k of ['offset', 'easing', 'composite', 'computedOffset']) props.delete(k);
			const timing = effect.getComputedTiming();
			return {
				name: (a as CSSAnimation).animationName,
				at: (effect.target as Element | null)?.closest('[data-case]')?.getAttribute('data-case'),
				props: [...props],
				iterations: timing.iterations,
				ms: Number(timing.duration)
			};
		});
	});
	expect(motion.length).toBeGreaterThan(0);
	for (const m of motion)
		expect(
			m.props.every((p) => p === 'transform' || p === 'opacity'),
			JSON.stringify(m)
		).toBe(true);
	// The live case's wipes are script animations (ENC-TVF-010), which have no CSS name.
	// (then-again-soon is cued the same way; get-ready's is the one replayed and read.)
	const brighten = motion.filter((m) => m.name?.includes('brighten') && m.at === 'get-ready');
	expect(brighten.length).toBe(1);
	expect(brighten[0].iterations).toBe(1);
	expect(brighten[0].ms).toBeLessThanOrEqual(1500);
	// The ready look is pre-rendered beside the next look (T-04 §5, #2869); the one not said is drawn at 0.001 and
	// aria-hidden, painted ahead so the switch is opacity only (#3604).
	const pill = page.locator('[data-case="get-ready"] .next');
	const said = pill.locator('.label[data-look="ready"]');
	const unsaid = pill.locator('.label[data-look="next"]');
	await expect(said).toHaveCSS('opacity', '0.999');
	await expect(said).not.toHaveAttribute('aria-hidden');
	await expect(unsaid).toHaveCSS('opacity', '0.001');
	await expect(unsaid).toHaveAttribute('aria-hidden', 'true');

	await open(page, 100, 'peak', true);
	// The live case's wipe is the song's clock, not motion: it runs under reduced motion too (c11-engine.spec.ts).
	const running = await page.evaluate(
		() =>
			document
				.getAnimations()
				.filter((a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().duration) > 0)
				.filter((a) => !((a.effect as KeyframeEffect | null)?.target as Element | null)?.closest('[data-case="live"]'))
				.length
	);
	expect(running).toBe(0);
});

test('C11 lyric rows: the TV-20 DOM, duet labels and the sung colour per part', async ({ page }) => {
	await open(page, 100, 'peak', false);
	const cur = page.locator('[data-case="singing"] .ly[data-role="cur"]');
	await expect(cur).toHaveCSS('font-size', '48px');
	await expect(page.locator('[data-case="singing"] .ly[data-role="next"]')).toHaveCSS('font-size', '32px');
	await expect(cur.locator('.ly-base')).toHaveCount(1);
	await expect(cur.locator('.ly-wipe[aria-hidden="true"] .ly-fill')).toHaveCount(1);
	const twoRow = page.locator('[data-case="singing"] .ly[data-role="next"] .ly-base');
	await expect(twoRow).toHaveCount(2);
	const duet = page.locator('[data-case="duet"]');
	await expect(duet.locator('.ly[data-part="both"] .label')).toHaveText('Both');
	await expect(duet.locator('.ly[data-part="a"] .label')).toContainText('Theo');
	await expect(duet.locator('.ly[data-part="b"] .label')).toContainText('Sam');
	const sung = await duet.locator('.ly[data-role="cur"] .ly-fill').evaluate((e) => getComputedStyle(e).color);
	const pink = await page.evaluate(() => {
		const probe = document.createElement('span');
		probe.style.color = 'var(--enc-color-text-sung)';
		document.body.append(probe);
		const c = getComputedStyle(probe).color;
		probe.remove();
		return c;
	});
	// TV-77 (DL-BLD-174): the sung fill is the pink's lighter `text.sung` step.
	expect(sung, 'a "both" line wipes in text.sung').toBe(pink);
});

// PR evidence, not a check: `C11_SHOTS=1` saves every state at 1.0 and 1.3 into the test's output folder.
test('C11 frames for review', async ({ page }, info) => {
	test.skip(!process.env.C11_SHOTS, 'set C11_SHOTS=1 to save the frames');
	for (const text of TEXT_SIZES) {
		await open(page, text, 'peak', true);
		for (const name of STATES) {
			const shot = page.locator(`[data-case="${name}"]`);
			await shot.screenshot({ path: info.outputPath(`c11-${name}-${text === 100 ? '1.0' : '1.3'}.png`) });
		}
	}
});

// PR evidence: `C11_SHOTS=1` also films the Get ready brighten (replayed twice), the beat dots and the spinner.
test('C11 motion recording for review', async ({ browser }, info) => {
	test.skip(!process.env.C11_SHOTS, 'set C11_SHOTS=1 to film the motion');
	const size = { width: FRAMES.tv.width, height: FRAMES.tv.height };
	const context = await browser.newContext({ viewport: size, recordVideo: { dir: info.outputPath('video'), size } });
	const page = await context.newPage();
	await page.goto(url(100, 'peak', false), { waitUntil: 'networkidle' });
	const pill = page.locator('[data-case="get-ready"] .next');
	await pill.scrollIntoViewIfNeeded();
	for (let i = 0; i < 2; i++) {
		await pill.evaluate((e) => e.removeAttribute('data-soon'));
		await page.waitForTimeout(800);
		await pill.evaluate((e) => e.setAttribute('data-soon', ''));
		await page.waitForTimeout(1800);
	}
	await page.locator('[data-case="slow-network"] .tag').scrollIntoViewIfNeeded();
	await page.waitForTimeout(1500);
	await context.close();
});

// #2411 (03 D-21, R23): the TV drops a notice at its own `expiresAt`, with no frame from the server, and the song's
// title comes back in its place. `C11_SHOTS=1` films it for review.
/** "Priya joined" in the title's place, Priya as her chip inside the sentence (SHARED TVS-18). */
async function expectJoined(stage: Locator): Promise<void> {
	await expect(stage.locator('.notice [data-notice] .name')).toHaveText('Priya');
	await expect(stage.locator('.notice')).toContainText(t.tv.notice.join({ by: '' }));
}

// #2465 review: a notice that arrives after the stage sat idle is timed from now, not from the last wake; one already
// expired when it arrives never shows. The gallery hands both in 6 min after load.
test('C11 a notice arriving after an idle stretch leaves at its own expiry; one already expired never shows', async ({
	page
}) => {
	await page.setViewportSize({ width: FRAMES.tv.width, height: FRAMES.tv.height });
	await stopClock(page);
	await page.goto(url(100, 'peak', true), { waitUntil: 'networkidle' });
	const late = page.locator('[data-case="room-notice-late"]');
	const stale = page.locator('[data-case="room-notice-stale"]');
	await expect(late.locator('.notice')).toHaveCount(0);
	await jump(page, 6 * 60_000);
	await expectJoined(late);
	await expect(stale.locator('.notice'), 'expired before it arrived').toHaveCount(0);
	await expect(stale.locator('.title')).toHaveText('Mr Brightside - The Killers');
	await jump(page, 4_000);
	await expect(late.locator('.notice'), 'still up a second before it ends').toHaveCount(1);
	await jump(page, 1_000);
	await expect(late.locator('.notice')).toHaveCount(0);
	await expect(late.locator('.title')).toHaveText('Mr Brightside - The Killers');
});

test('C11 a room notice leaves at its expiry, and the title takes its place again', async ({ browser }, info) => {
	const size = { width: FRAMES.tv.width, height: FRAMES.tv.height };
	const film = process.env.C11_SHOTS ? { recordVideo: { dir: info.outputPath('video'), size } } : {};
	const context = await browser.newContext({ viewport: size, ...film });
	const page = await context.newPage();
	await stopClock(page);
	await page.goto(url(100, 'peak', true), { waitUntil: 'networkidle' });
	const ends = page.locator('[data-case="room-notice-ends"]');
	await ends.scrollIntoViewIfNeeded();
	await expectJoined(ends);
	// A jump, not a run: the stage's own animation timers would replay five minutes of ticks.
	await jump(page, 5 * 60_000 - 1_000);
	await expect(ends.locator('.notice'), 'still up a second before it ends').toHaveCount(1);
	if (film.recordVideo) await page.waitForTimeout(1_000);
	await jump(page, 1_000);
	await expect(ends.locator('.notice')).toHaveCount(0);
	await expect(ends.locator('.title')).toHaveText('Mr Brightside - The Killers');
	// The one that has not ended stays.
	await expect(page.locator('[data-case="room-notice"] .notice')).toHaveCount(1);
	if (film.recordVideo) await page.waitForTimeout(1_000);
	await context.close();
});

test('C11 states: the copy each state shows', async ({ page }) => {
	await open(page, 100, 'peak', false);
	const s = (name: string) => page.locator(`[data-case="${name}"]`);
	await expect(s('instrumental').locator('.instrumental')).toHaveText('Instrumental - 0:14');
	// "Paused by" is T-06's band over the scene, not a line on the stage.
	await expect(s('paused').getByText('Paused by')).toHaveCount(0);
	await expect(s('paused').locator('.beat')).toHaveCount(0);
	await expect(s('no-lyrics')).toContainText('Sing your heart out');
	await expect(s('no-lyrics')).toContainText('No lyrics');
	await expect(s('slow-network').locator('.tag')).toHaveText('Catching up');
	await expect(s('reconnecting').locator('.tag')).toHaveText('Reconnecting...');
	await expectJoined(s('room-notice'));
	await expect(s('room-notice').locator('.title')).toHaveCount(0);
	// #4304: with no turn next the band says nothing (no "Next up: nobody yet").
	await expect(s('nobody-next').locator('.next')).toHaveCount(0);
	await expect(s('then-again').locator('.next .label[data-look="next"]')).toHaveText('Then again');
	await expect(s('then-again').locator('.next')).not.toHaveAttribute('aria-hidden', 'true');
	await expect(s('then-again-duet').locator('.next .label[data-look="next"]')).toHaveText('Then again');
	await expect(s('next-picking').locator('.next .song-copy[data-look="next"]')).toHaveText('Picking another song');
	await expect(s('next-picking').locator('.next .song-copy[data-look="next"]')).toHaveCSS('font-style', 'italic');
	await expect(s('next-picking-soon').locator('.next')).not.toHaveAttribute('data-soon');
	await expect(s('next-picking-soon').locator('.next .label[data-look="next"]')).toHaveText('Up next');
	// In the last 20 s the singer's own next turn is cued like anyone's.
	await expect(s('then-again-soon').locator('.next')).toHaveAttribute('data-soon', '');
	await expect(s('then-again-soon').locator('.next .label[data-look="ready"]')).toHaveText('Get ready');
	await expect(s('singing').locator('.next .label[data-look="next"]')).toHaveText('Up next');
	await expect(s('last-song').locator('.next')).toHaveText('Last song of the night');
	// DL-OWN-24: no time, and the join mark is the code alone; the artist stays after the title (#5644).
	await expect(s('singing').locator('.title')).toHaveText('Mr Brightside - The Killers');
	await expect(s('singing').locator('.time')).toHaveCount(0);
	await expect(s('singing').locator('.join')).toHaveText('PINE 42');
	for (const words of ['words-only', 'words-duet']) {
		await expect(s(words).locator('header, footer')).toHaveCount(0);
		await expect(s(words).locator('.ly[data-role="far"]')).toHaveCount(0);
	}
	// DL-BLD-314: mid-song the host chip is the lock chip, the padlock alone, its lock line its name.
	const lock = s('host-locks').locator('[data-host]');
	await expect(lock).toHaveText('');
	await expect(lock).toHaveAttribute('aria-label', 'Playback, Skip locked');
	await expect(lock.locator('svg.icon')).toHaveCount(1);
});

test('C11 cheer lane (#5110): empty is the foot alone; one chip, a merged "+3", the fountain and the meter', async ({
	page
}) => {
	await open(page, 100, 'peak', false);
	const lane = (name: string) => page.locator(`[data-case="${name}"] .lane`);
	for (const name of ['cheers-empty', 'cheers-one', 'cheers-merged', 'cheers-dense', 'cheers-hype'])
		await expect(lane(name).locator('.foot')).toHaveCount(1);
	await expect(lane('cheers-empty').locator('.chip')).toHaveCount(0);
	const send = (name: string) =>
		page.evaluate((c) => (window as unknown as { encCheers: (c: string) => void }).encCheers(c), name);
	// One flourish slot on the page: each lane flies once the one before it has landed.
	await send('cheers-one');
	await expect(lane('cheers-one').locator('.chip.flight .name')).toHaveText('Jo');
	await expect(lane('cheers-one').locator('.chip')).toHaveCount(0, { timeout: 5_000 });
	await send('cheers-merged');
	await expect(lane('cheers-merged').locator('.chip.flight .more')).toHaveText(t.tv.cheer.more(3));
	await expect(lane('cheers-merged').locator('.chip')).toHaveCount(0, { timeout: 5_000 });
	await send('cheers-dense');
	await expect(lane('cheers-dense').locator('[data-fountain="group"]').first()).toBeAttached();
	await send('cheers-hype');
	await expect(lane('cheers-hype').locator('[data-hype="meter"]')).toBeAttached();
});
