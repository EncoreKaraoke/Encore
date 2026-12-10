// `bun run ui:words` (#5410): the words a person can see on a screen, read on the parity harness's app side.
import type { Page } from '@playwright/test';

/** Set by `bun run ui:words`: pairs.spec.ts then runs each screen's first state, app side only, and counts its words. */
export const UI_WORDS = !!process.env.ENCORE_UI_WORDS;
export const WORDS_ANNOTATION = 'ui-words';
/** Must match scripts/ui-words.mjs's `--grep`. */
export const WORDS_TAG = '@ui-words';

/** Words in rendered, visible text: a token with a letter or digit, so an icon glyph or a "·" is not a word. A
 *  screen-reader-only label (a 1 px clipped box) is not seen, so it is not counted. */
function visibleWords(page: Page): Promise<number> {
	return page.evaluate(() => {
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		let words = 0;
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const el = n.parentElement;
			if (!el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
			const box = el.getBoundingClientRect();
			if (box.width <= 1 || box.height <= 1) continue;
			words += (n.textContent ?? '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
		}
		return words;
	});
}

/** The count once it holds for 1.2 s (a TV draws as its snapshot lands and its fit settles), or the last read. */
export async function settledWords(page: Page): Promise<number> {
	let last = await visibleWords(page);
	for (let i = 0, same = 0; i < 30 && same < 4; i++) {
		await page.waitForTimeout(300);
		const now = await visibleWords(page);
		same = now === last ? same + 1 : 0;
		last = now;
	}
	return last;
}
