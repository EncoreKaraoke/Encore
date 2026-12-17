// AT 200 % TEXT THE PINNED PARTS LEAVE THE PAGE READABLE (#5805): the Now bar, the tab bar and a screen's pinned
// footer cover none of its content once it is scrolled to the end, and at 200 % they take at most 40 % of a page.
// A sheet whose head and footer outgrow it scrolls as one (#4841, #5189), so its footer is not pinned there. Nothing
// runs past the screen's right edge either (#5822).
// Each screen at 320 x 700 with root text at 100, 130 and 200 %, on an ENCORE_FIXTURES=1 build; every frame is saved.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';

const SHEET = ':is([role="dialog"], [role="alertdialog"])';
const SCREENS: { id: string; path: string; sel?: string }[] = [
	{ id: 'G-18-next', path: '/?at=duet', sel: '[data-region="nowbar"]' },
	{ id: 'G-22', path: '/turn?at=theo' },
	{ id: 'G-22-packed', path: '/turn?at=packed', sel: '[data-screen="G-22"]' },
	{ id: 'G-24', path: '/turn?at=theo&state=singing' },
	{ id: 'G-24-up', path: '/turn?at=theo&state=youre-up', sel: '[data-screen="G-24"]' },
	{ id: 'G-25', path: '/turn?at=theo&state=failed' },
	{ id: 'G-33', path: '/you/nights?at=theo' },
	{ id: 'G-34', path: '/you/nights/n-oct?at=theo' },
	{ id: 'G-35', path: '/you/phone?at=theo' },
	{ id: 'G-30', path: '/you/name?at=theo' },
	{ id: 'G-30-packed', path: '/you/name?at=packed', sel: '[data-screen="G-30"]' },
	{ id: 'S-10', path: '/?at=theo&maker=off&state=cantmake' },
	{ id: 'S-07', path: '/ended?at=finale&state=ended' },
	{ id: 'H-03', path: '/room?at=theo&state=first', sel: '[data-screen="C-01"]' },
	{ id: 'H-09', path: '/room?at=late&state=confirm-endnight', sel: SHEET },
	{ id: 'G-10', path: '/song/valerie?at=arrive&state=joined', sel: SHEET },
	{ id: 'G-10-last', path: '/song/hallelujah?at=late', sel: SHEET },
	{ id: 'S-06', path: '/you?at=theo&state=confirm-leave', sel: SHEET }
];
const SCALES = [100, 130, 200];

/** Scrolls the page and every scroller in it to the end, then names each piece of content whose centre a pinned part
 *  (fixed or sticky, other than its own) covers, and each pinned footer that sits below the screen's bottom edge. */
const measure = (page: Page, root: string) =>
	page.evaluate((root) => {
		const pinOf = (el: Element | null): Element | null => {
			for (let e = el; e && e !== document.body; e = e.parentElement) {
				const p = getComputedStyle(e).position;
				if (p === 'fixed' || p === 'sticky') return e;
			}
			return null;
		};
		const vh = innerHeight;
		const clipped = (el: Element, y: number) => {
			for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
				if (getComputedStyle(e).overflowY === 'visible') continue;
				const c = e.getBoundingClientRect();
				if (y < c.top || y > c.bottom) return true;
			}
			return false;
		};
		// Before any scroll: how much of the screen's height, from the bottom up, the pinned parts take. A part counts
		// once it reaches the band below it: the dock at the screen's foot, then a footer pinned above it (#5813).
		// The screen itself may be fixed (S-10 is a layer over the page), so it and its ancestors are not parts.
		const screen = document.querySelector(root);
		const pinned = [...document.querySelectorAll('body *')]
			.filter((e) => {
				if (screen && e.contains(screen)) return false;
				const s = getComputedStyle(e);
				if (s.position !== 'fixed' && !(s.position === 'sticky' && s.bottom !== 'auto')) return false;
				const r = e.getBoundingClientRect();
				// Under 60 % of the screen: a taller one is a layer (a scrim, the toaster's region), not a part.
				return r.height > 0 && r.height < vh * 0.6 && r.top < vh && r.bottom > 0;
			})
			.map((e) => e.getBoundingClientRect())
			.sort((a, b) => b.bottom - a.bottom);
		let pinTop = vh;
		// 48 px of slack: S-10's footer sticks inside its layer's bottom padding, just above the dock.
		for (const r of pinned) if (r.bottom >= pinTop - 48 && r.top < pinTop) pinTop = r.top;
		const share = Math.round(((vh - pinTop) / vh) * 100);
		const scrollers = [document.scrollingElement!, ...document.querySelectorAll('*')].filter(
			(e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)
		);
		for (const e of [document.scrollingElement!, ...scrollers]) e.scrollTop = e.scrollHeight;
		const leaves = [...document.querySelectorAll<HTMLElement>(`${root} *`)].filter((el) => {
			if (el.closest('[aria-hidden="true"], [hidden]')) return false;
			const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
			return own || el.matches('button, a, input, img, [role="switch"]');
		});
		const covered: string[] = [];
		for (const el of leaves) {
			const r = el.getBoundingClientRect();
			if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= vh) continue;
			const x = r.left + r.width / 2;
			const y = Math.min(r.top + r.height / 2, vh - 1);
			// Scrolled out of its own scroller (a sheet's title once the sheet scrolls), so nothing covers it.
			if (clipped(el, y)) continue;
			const hit = document.elementFromPoint(x, y);
			if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
			const by = pinOf(hit);
			if (by && by !== pinOf(el)) covered.push(`${(el.textContent ?? el.tagName).trim().slice(0, 40)}`);
		}
		const offscreen = [...document.querySelectorAll(`${root} *`)]
			.filter((e) => getComputedStyle(e).position === 'sticky' && getComputedStyle(e).bottom !== 'auto')
			.filter((e) => e.getBoundingClientRect().bottom > vh + 1)
			.map((e) => (e.textContent ?? '').trim().slice(0, 40));
		// Anything that runs past the screen's right edge (#5822), other than what a box inside the screen clips or
		// scrolls sideways (G-34's cards, a line cut to fit). The screen itself never scrolls sideways.
		const sideways = (el: Element) => {
			for (let e = el.parentElement; e && e !== screen && !e.contains(screen); e = e.parentElement)
				if (getComputedStyle(e).overflowX !== 'visible') return true;
			return false;
		};
		const wide = [...document.querySelectorAll<HTMLElement>(`${root} *`)]
			.filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > innerWidth + 1)
			.filter((e) => !sideways(e))
			.map(
				(e) => `${e.tagName.toLowerCase()}.${e.className.split(' ')[0]} ${Math.round(e.getBoundingClientRect().right)}`
			);
		return { share, covered, offscreen, wide };
	}, root);

/** The text size is in place before the page first lays out, as a phone's own setting is. */
const textAt = (page: Page, scale: number) =>
	page.addInitScript((size) => {
		const put = () => {
			if (!document.head) return false;
			const css = document.createElement('style');
			css.textContent = `html { font-size: ${size}% !important; }`;
			document.head.append(css);
			return true;
		};
		if (put()) return;
		const watch = new MutationObserver(() => put() && watch.disconnect());
		watch.observe(document, { childList: true, subtree: true });
	}, scale);

for (const s of SCREENS)
	for (const scale of SCALES)
		test(`#5805: ${s.id} at 320 with ${scale} % text keeps its content clear`, async ({ world }) => {
			const page = await world.openPhone('Sam');
			await page.setViewportSize({ width: 320, height: 700 });
			await textAt(page, scale);
			await page.goto(s.path);
			const root = s.sel ?? `[data-screen="${s.id}"]`;
			await expect(page.locator(root).first()).toBeVisible({ timeout: 15_000 });
			await page.evaluate(() => new Promise((r) => setTimeout(r, 600)));
			await page.screenshot({ path: test.info().outputPath(`${s.id}-320-${scale}-top.png`) });
			const m = await measure(page, root);
			await page.screenshot({ path: test.info().outputPath(`${s.id}-320-${scale}-end.png`) });
			await test.info().attach('measure', { body: JSON.stringify(m), contentType: 'application/json' });
			expect(m.covered, 'content under a pinned part at the end of the scroll').toEqual([]);
			expect(m.offscreen, 'a pinned footer below the screen').toEqual([]);
			expect(m.wide, 'content past the screen edge').toEqual([]);
			// At 200 % a page's pinned parts (Now bar, tab bar, footer) leave it most of the screen: 31 %, 37 % with a
			// two-line "You're next", where they took 44 to 50 % before #5805. A sheet covers the screen by design.
			if (scale === 200 && s.sel !== SHEET) expect(m.share).toBeLessThanOrEqual(40);
			// Every control on the screen, and on a page the Now bar's, still takes a tap where it is drawn.
			const scope = s.sel === SHEET ? root : `${root}, [data-region="nowbar"]`;
			const controls = await page.locator(`:is(${scope}) :is(button, a[href], [role="switch"]):visible`).all();
			const names: string[] = [];
			for (const c of controls) {
				names.push(await c.evaluate((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 30)));
				if (await c.isEnabled()) await c.click({ trial: true, timeout: 5_000 });
			}
			await test.info().attach('controls', { body: JSON.stringify(names), contentType: 'application/json' });
			expect(controls.length).toBeGreaterThan(0);
		});

// #5806: the pill's line 1 is cut where the line runs out. A line clamp wrapped "Brightside" onto a hidden second line
// and drew "Theo · Mr…" with a third of the line empty; one laid-out line is what lets "…" fall mid-word.
for (const scale of [100, 200])
	test(`#5806: at 320 with ${scale} % text the Now bar's line 1 is one line, cut where it runs out`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 320, height: 700 });
		await textAt(page, scale);
		await page.goto('/?at=theo');
		const l1 = page.locator('[data-region="nowbar"] .l1');
		await expect(l1).toContainText('Theo · Mr Brightside');
		const tops = await l1.evaluate((el) => {
			const r = document.createRange();
			r.selectNodeContents(el);
			return [...new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top)))];
		});
		expect(tops, 'line 1 laid out on one line').toHaveLength(1);
		await page.locator('[data-region="nowbar"]').screenshot({ path: test.info().outputPath(`G-18-l1-${scale}.png`) });
	});
