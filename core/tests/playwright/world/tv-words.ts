// The TV's text as a viewer sees it, for 04 §9's Words on screen and Contrast gates: every fixture state of a screen
// (the parity pair list's app URLs, 05 §4.1), and the words on screen in one of them.
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { PAIRS } from '../../parity/pairs';
import { soundOn } from './sound-on';

/** A 960 × 540 TV page past its first tap (as the parity pairs open it), for `tvStates`' URLs. */
export async function tvStatePage(
	browser: Browser,
	baseURL: string,
	dpr = 1
): Promise<{ ctx: BrowserContext; page: Page }> {
	const ctx = await browser.newContext({ baseURL, viewport: { width: 960, height: 540 }, deviceScaleFactor: dpr });
	const page = await ctx.newPage();
	await page.addInitScript(soundOn);
	return { ctx, page };
}

/** Each distinct app URL the parity pairs open for `screen`, on the new TV. One without a moment gets `jo`, the
 *  peak between-songs room ("Next up (peak)"), as the room otherwise keeps the moment the URL before it loaded. */
export function tvStates(screen: string): string[] {
	const urls = PAIRS.filter((p) => p.screen === screen).flatMap((p) =>
		p.app?.startsWith('/tv?')
			? [p.app.replace('/tv?', p.app.includes('at=') ? '/tv?ui=next&' : '/tv?ui=next&at=jo&')]
			: []
	);
	return [...new Set(urls)];
}

/** The visible words in the TV root, leaving out what `skip` matches. Self-ruled per RoT: an aria-hidden glyph is
 *  not a word. A word is seen when its element is drawn
 *  (no `display: none`, `visibility: hidden` or a 0 opacity anywhere up its tree, as BottomBand paints its looks ahead
 *  at 0), is not a 1 px screen-reader box (TvBubbles' names), and is on the screen. A `::before` or `::after` string
 *  is text on screen too (an idea card's artist is its title's `::after`). */
export function wordsOn(page: Page, skip: string[] = []): Promise<string[]> {
	return page.evaluate((skip) => {
		const root = document.querySelector('[data-tv-root]') ?? document.body;
		const drawn = (el: Element) => {
			// A decorative glyph (an avatar's initial, aria-hidden) is a picture, not a word.
			if (skip.some((s) => el.closest(s)) || el.closest('[aria-hidden="true"]')) return false;
			if (!el.checkVisibility({ visibilityProperty: true })) return false;
			for (let e: Element | null = el; e; e = e.parentElement)
				if (parseFloat(getComputedStyle(e).opacity) < 0.01) return false;
			const r = el.getBoundingClientRect();
			return r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
		};
		const text: string[] = [];
		const seen = new Map<Element, boolean>();
		const shown = (el: Element) => {
			if (!seen.has(el)) seen.set(el, drawn(el));
			return seen.get(el)!;
		};
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const s = node.textContent!.trim();
			if (s && node.parentElement && shown(node.parentElement)) text.push(s);
		}
		for (const el of root.querySelectorAll('*'))
			for (const pseudo of ['::before', '::after']) {
				const c = getComputedStyle(el, pseudo).content;
				const attr = /^attr\(([\w-]+)\)$/.exec(c)?.[1];
				const s = (attr ? el.getAttribute(attr) : /^"(.*)"$/.exec(c)?.[1])?.trim();
				if (s && shown(el)) text.push(s);
			}
		// 04 §9 (DL-BLD-175): a token with no letter or digit ("-", "&", "+") is not a word.
		return text
			.join(' ')
			.split(/\s+/)
			.filter((w) => /[\p{L}\p{N}]/u.test(w));
	}, skip);
}
