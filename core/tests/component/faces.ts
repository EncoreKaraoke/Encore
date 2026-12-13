// #5618: DS-19's faces are `optional`, and a spec's `page.route` turns the browser's cache off, so the page fetches
// them again when its text first needs them, after the first paint. Chromium never uses an `optional` face asked
// for that late, so the text kept its fallback at random and the pixel baselines drifted. These are the same faces,
// read from `fonts.css` but on `block`, added before the page loads; a face added from script comes after the
// stylesheet's in the set, so it wins.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const FACES = [...readFileSync('src/lib/design/fonts.css', 'utf8').matchAll(/@font-face\s*{([^}]*)}/g)]
	.map(([, rule]) => Object.fromEntries([...rule.matchAll(/([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()])))
	.filter((d) => d.src.startsWith('url('));

function addFaces(faces: Record<string, string>[]): void {
	for (const d of faces) {
		const face = new FontFace(d['font-family'].replaceAll("'", ''), d.src, {
			weight: d['font-weight'],
			display: 'block',
			unicodeRange: d['unicode-range'],
			ascentOverride: d['ascent-override'],
			descentOverride: d['descent-override'],
			lineGapOverride: d['line-gap-override']
		});
		document.fonts.add(face);
		void face.load();
	}
}

/** The phone's faces on `block` for every page `page` opens, so its screenshots are always in them. */
export const blockingFaces = (page: Page): Promise<void> => page.addInitScript(addFaces, FACES);
