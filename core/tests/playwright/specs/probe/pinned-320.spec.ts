// THE PINNED PARTS LEAVE THE PAGE READABLE (#5805): the Now bar, the tab bar and a screen's pinned footer cover none of
// its content once it is scrolled to the end. A sheet whose head and footer outgrow it scrolls as one (#4841, #5189),
// so its footer is not pinned there. Nothing runs past the screen's right edge either (#5822).
// Each screen at 320 x 700, on an ENCORE_FIXTURES=1 build; every frame is saved.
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
	// ENC-NGSET-011: This phone's switches moved to Profile.
	{ id: 'profile', path: '/profile?at=theo' },
	{ id: 'G-30', path: '/you/name?at=theo' },
	{ id: 'G-30-packed', path: '/you/name?at=packed', sel: '[data-screen="G-30"]' },
	{ id: 'S-10', path: '/?at=theo&maker=off&state=cantmake' },
	{ id: 'S-07', path: '/ended?at=finale&state=ended' },
	// ENC-NGSET-003: Room settings for the host before the party (Start in Tonight); End the night asks in its row.
	{ id: 'C-01', path: '/room?at=theo&state=first&host=me' },
	{ id: 'G-10', path: '/song/valerie?at=arrive&state=joined', sel: SHEET },
	{ id: 'G-10-last', path: '/song/hallelujah?at=late', sel: SHEET },
	// ENC-NGSET-011: Account's Log out asks in its row, so S-06's sheet is gone from here (NG-069).
	{ id: 'G-31-logout', path: '/you/account?at=theo&state=confirm-logout', sel: '[data-screen="G-31"]' }
];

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
		const screen = document.querySelector(root);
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
		return { covered, offscreen, wide };
	}, root);

for (const s of SCREENS)
	test(`#5805: ${s.id} at 320 keeps its content clear`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 320, height: 700 });
		await page.goto(s.path);
		const root = s.sel ?? `[data-screen="${s.id}"]`;
		await expect(page.locator(root).first()).toBeVisible({ timeout: 15_000 });
		await page.evaluate(() => new Promise((r) => setTimeout(r, 600)));
		await page.screenshot({ path: test.info().outputPath(`${s.id}-320-top.png`) });
		const m = await measure(page, root);
		await page.screenshot({ path: test.info().outputPath(`${s.id}-320-end.png`) });
		await test.info().attach('measure', { body: JSON.stringify(m), contentType: 'application/json' });
		expect(m.covered, 'content under a pinned part at the end of the scroll').toEqual([]);
		expect(m.offscreen, 'a pinned footer below the screen').toEqual([]);
		expect(m.wide, 'content past the screen edge').toEqual([]);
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
test("#5806: at 320 the Now bar's line 1 is one line, cut where it runs out", async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto('/?at=theo');
	const l1 = page.locator('[data-region="nowbar"] .l1');
	// NG-037: line 1 is the song; its singer leads line 2.
	await expect(l1).toContainText('Mr Brightside');
	const tops = await l1.evaluate((el) => {
		const r = document.createRange();
		r.selectNodeContents(el);
		return [...new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top)))];
	});
	expect(tops, 'line 1 laid out on one line').toHaveLength(1);
	await page.locator('[data-region="nowbar"]').screenshot({ path: test.info().outputPath('G-18-l1.png') });
});
