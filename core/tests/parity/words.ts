// `bun run ui:words` (#5410): the words a person can see on a screen, read on the parity harness's app side.
import type { Page } from '@playwright/test';

/** Set by `bun run ui:words`: pairs.spec.ts then runs each screen's first state, app side only, and counts its words. */
export const UI_WORDS = !!process.env.ENCORE_UI_WORDS;
export const WORDS_ANNOTATION = 'ui-words';
/** Must match scripts/ui-words.mjs's `--grep`. */
export const WORDS_TAG = '@ui-words';

/** Words in rendered, visible text: a token with a letter or digit, so an icon glyph or a "·" is not a word. Not seen,
 *  so not counted: a screen-reader-only label (a 1 px clipped box), and anything under `aria-hidden="true"`, such as
 *  LyricRow's and TurnLyric's highlight layer, which draws the same line a second time. A song's title and artist
 *  (`data-song-meta`) are content, not UI copy, so they aren't counted either (DL-BLD-326). Runs in the page. */
export function countVisibleWords(): number {
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	let words = 0;
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const el = n.parentElement;
		if (!el || el.closest('[aria-hidden="true"], [data-song-meta]')) continue;
		if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
		const box = el.getBoundingClientRect();
		if (box.width <= 1 || box.height <= 1) continue;
		words += (n.textContent ?? '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
	}
	return words;
}

/** The count once it holds for 1.2 s (a TV draws as its snapshot lands and its fit settles), or the last read with
 *  `settled: false` when it never held. */
export async function settledWords(page: Page): Promise<{ words: number; settled: boolean }> {
	let last = await page.evaluate(countVisibleWords);
	let same = 0;
	for (let i = 0; i < 30 && same < 4; i++) {
		await page.waitForTimeout(300);
		const now = await page.evaluate(countVisibleWords);
		same = now === last ? same + 1 : 0;
		last = now;
	}
	return { words: last, settled: same >= 4 };
}
