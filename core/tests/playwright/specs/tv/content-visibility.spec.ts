// TV-57 (04 §11): a part in the DOM but off the screen (outside the 864 × 486 safe area, or wholly outside a box that
// clips it) carries `content-visibility: auto` with a `contain-intrinsic-size`; a part on show never does. Today the
// TV renders no off-screen part at all (folded rows are sliced or display:none, Rotator draws one child), so the walk
// holds that: any part that starts rendering off-screen without them fails here. The check is proved on fixture pages
// first, so a red walk is the screen's, not the helper's.
import { expect, type Page } from '@playwright/test';
import { test } from '../../world/flow-room';
import { soundOn } from '../../world/sound-on';
import { TV_SAFE } from '../../world/tv';
import { openTvFixture } from '../../world/tv-fixture-page';
import { PAIRS } from '../../../parity/pairs';

/** TV-57's failures on the page, one line each. */
function offScreen(page: Page): Promise<string[]> {
	return page.evaluate((safe) => {
		const root = document.querySelector('[data-ui="enc-tv"]');
		if (!root) return ['no [data-ui="enc-tv"] root'];
		const frame = { l: safe.x, t: safe.y, r: innerWidth - safe.x, b: innerHeight - safe.y };
		const outside = (r: DOMRect, c: { l: number; t: number; r: number; b: number }) =>
			r.right <= c.l || r.left >= c.r || r.bottom <= c.t || r.top >= c.b;
		const name = (e: Element) =>
			`<${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/)[0]}` : ''}>`;
		const off = new Set<Element>();
		const out: string[] = [];
		for (const el of root.querySelectorAll('*')) {
			// Inside a part already counted off-screen: its own skip covers it (its boxes are not laid out).
			if ([...off].some((o) => o.contains(el))) continue;
			const cs = getComputedStyle(el);
			// shortcut: visibility:hidden parts are skipped with display:none ones; none is off-screen on the TV today.
			if (cs.display === 'none' || cs.display === 'contents' || cs.visibility === 'hidden') continue;
			// The lyric wipe's sung copy is clipped on purpose (TV-21) and is on show as the wipe crosses it.
			if (el.closest('[data-clip-ok]')) continue;
			const auto = cs.contentVisibility === 'auto';
			const r = el.getBoundingClientRect();
			// An empty box paints nothing; a skipped one with no contain-intrinsic-size is empty too, so it is still read.
			if ((!r.width || !r.height) && !auto) continue;
			let away = outside(r, frame);
			for (let a = el.parentElement; a && a !== root.parentElement && !away; a = a.parentElement) {
				const o = getComputedStyle(a);
				// A box clips by overflow, or by paint containment (`contain: paint`, `content`, `strict`; TV-55's bands).
				if (o.overflowX === 'visible' && o.overflowY === 'visible' && !/paint|strict|content/.test(o.contain)) continue;
				const c = a.getBoundingClientRect();
				away = outside(r, { l: c.left, t: c.top, r: c.right, b: c.bottom });
			}
			if (away) {
				off.add(el);
				if (!auto) out.push(`TV-57: ${name(el)} is off-screen without content-visibility: auto`);
				// Chromium computes `content-visibility: auto` alone as `auto none`: no length, no size; 0px is none either.
				else if (!(cs.containIntrinsicSize.match(/[\d.]+(?=px)/g) ?? []).some((n) => Number(n) > 0))
					out.push(`TV-57: ${name(el)} is off-screen with no contain-intrinsic-size`);
			} else if (auto) out.push(`TV-57: ${name(el)} is on show with content-visibility: auto`);
		}
		return out;
	}, TV_SAFE);
}

test('TV-57 check: off-screen parts need content-visibility: auto and a size; parts on show must not have it', async ({
	page
}) => {
	const box = '.box{height:60px;overflow:hidden}.row{height:60px;margin:0}';
	const rows = '<div class="box"><p class="row" id="shown">one</p><p class="row" id="past">two</p></div>';
	await openTvFixture(page, rows, box);
	expect(await offScreen(page)).toEqual(['TV-57: <p#past.row> is off-screen without content-visibility: auto']);

	await openTvFixture(page, rows, `${box}#past{content-visibility:auto;contain-intrinsic-size:auto 60px}`);
	expect(await offScreen(page)).toEqual([]);

	await openTvFixture(page, rows, `${box}#past{content-visibility:auto}`);
	expect(await offScreen(page)).toEqual(['TV-57: <p#past.row> is off-screen with no contain-intrinsic-size']);

	await openTvFixture(page, rows, `${box}.row{content-visibility:auto;contain-intrinsic-size:auto 60px}`);
	expect(await offScreen(page)).toEqual(['TV-57: <p#shown.row> is on show with content-visibility: auto']);

	await openTvFixture(page, rows, `${box}#past{content-visibility:auto;contain-intrinsic-size:auto 0px}`);
	expect(await offScreen(page)).toEqual(['TV-57: <p#past.row> is off-screen with no contain-intrinsic-size']);

	await openTvFixture(page, '<p id="low" style="position:absolute;top:520px">low</p>');
	expect(await offScreen(page)).toEqual(['TV-57: <p#low> is off-screen without content-visibility: auto']);

	// Paint containment clips as overflow does.
	const paint = '.box{height:60px;contain:paint}.row{height:60px;margin:0}';
	await openTvFixture(page, rows, paint);
	expect(await offScreen(page)).toEqual(['TV-57: <p#past.row> is off-screen without content-visibility: auto']);

	// The lyric wipe's clipped copy is skipped.
	await openTvFixture(page, rows.replace('id="past"', 'id="past" data-clip-ok'), box);
	expect(await offScreen(page)).toEqual([]);

	// A part inside an off-screen part is that part's, so it is named once.
	await openTvFixture(page, rows.replace('>two<', '><span id="inner">two</span><'), box);
	expect(await offScreen(page)).toEqual(['TV-57: <p#past.row> is off-screen without content-visibility: auto']);
});

// Every TV state the parity pairs name, at the TV's size, in one page: each is a fixture door load (#2587).
const urls = [...new Set(PAIRS.flatMap((p) => (p.screen.startsWith('T-') && p.app ? [p.app] : [])))];

test('TV-57: on every TV pair state, no off-screen part renders without content-visibility: auto', async ({
	browser,
	world
}) => {
	test.setTimeout(240_000);
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 960, height: 540 } });
	await ctx.addCookies([world.tvCookie]);
	await ctx.addInitScript(soundOn);
	const page = await ctx.newPage();
	const failures: string[] = [];
	for (const url of urls) {
		// A state alone loads no room (fixture-route): the pairs' bare states are on ?at=theo, as the parity run's are.
		await page.goto(url.includes('at=') ? url : url.replace('?', '?at=theo&'));
		await page.evaluate(() => document.fonts.ready);
		await page.waitForTimeout(1000);
		failures.push(...(await offScreen(page)).map((f) => `${url}: ${f}`));
	}
	await ctx.close();
	expect(failures, failures.join('\n')).toEqual([]);
});
