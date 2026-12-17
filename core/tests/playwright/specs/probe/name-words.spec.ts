// #5804, RoT §3.9.8: a song, artist or playlist name wraps at its spaces and is never split inside a word. At 320 px
// with the page's text at 130 % and 200 %, a word too wide for its line is cut with "…" instead, and the page never
// widens, and no name's text runs past its row or under the row's controls. Measured on the glyphs: a word whose
// letters sit on two drawn lines is a split; letters a clipping box hides (an ellipsis or line-clamp cut) are not drawn.
import { test, expect, type World } from '../../world/fixtures';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

// Fixture moments (parity pairs) whose rows carry the names: search rows, crate picks, line rows, playlists, the
// duet invite, the ended facts and a night's recap cards. Each with a word main split at 200 %, which must show first.
const SCREENS: [string, string, string][] = [
	['G-06 results', '/search?at=arrive&q=valer&state=joined', 'Winehouse'],
	['C-14 add songs', '/room/crates/belters/add?at=theo', 'Brightside'],
	['C-13 crate', '/room/crates/belters?at=theo', 'Somebody'],
	['G-20 packed line', '/line?at=packed', 'Everybody'],
	['G-16 playlist', '/playlists/pl-road?at=theo&state=add-all', 'Wonderwall'],
	['G-28 duet invite', '/duet/islands?at=theo&invite=t-priya&state=invite', 'Islands'],
	['S-07 ended', '/ended?at=finale&state=ended', 'Brightside'],
	['G-34 night', '/you/nights/tonight?at=late', 'Brightside']
];

// The rows that hold the names: SongCard, PickRow, LineRow, PlaylistLine, the duet invite's song, EndFacts, RecapCard.
const ROWS = '[data-song-card], .pick, [data-line-row], .plline, .song, [data-region="ended-facts"] li, [data-card]';

/** Words (2+ letters) whose glyphs sit on more than one line; text in a name row whose drawn extent (after its own
 *  clipping) leaves the row or runs into one of the row's controls; text a box cuts with no "…" (the innermost box
 *  that cuts it must draw one); and how far the page is wider than the screen. */
const measure = (page: Page) =>
	page.evaluate((rows) => {
		const over: string[] = [];
		const cut: string[] = [];
		for (const row of document.querySelectorAll<HTMLElement>(rows)) {
			if (!row.checkVisibility()) continue;
			const box = row.getBoundingClientRect();
			const controls = [...row.querySelectorAll<HTMLElement>('button, a, [role="checkbox"], .box')];
			const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
			for (let n = walk.nextNode(); n; n = walk.nextNode()) {
				const el = n.parentElement;
				if (!el?.checkVisibility({ visibilityProperty: true }) || !n.textContent?.trim()) continue;
				// Text for screen readers only (a 1 px `.vh` box, as a live region's) draws nothing.
				const eb = el.getBoundingClientRect();
				if (eb.width <= 1 || eb.height <= 1) continue;
				const range = document.createRange();
				range.selectNodeContents(n);
				const rs = [...range.getClientRects()].filter((r) => r.width > 0.5);
				if (!rs.length) continue;
				let left = Math.min(...rs.map((r) => r.left));
				let right = Math.max(...rs.map((r) => r.right));
				const top = Math.min(...rs.map((r) => r.top));
				const bottom = Math.max(...rs.map((r) => r.bottom));
				const text = n.textContent.trim().slice(0, 24);
				// What is drawn: cut by each box between the text and the row that clips it (ellipsis lines). The first
				// box that cuts the text must be one that draws "…" (`text-overflow` acts on a box's own lines only).
				let cutBy = false;
				for (let p: HTMLElement | null = el; p && p !== row.parentElement; p = p.parentElement) {
					const s = getComputedStyle(p);
					if (s.overflowX === 'visible') continue;
					const c = p.getBoundingClientRect();
					if (!cutBy && (left < c.left - 0.5 || right > c.right + 0.5)) {
						cutBy = true;
						const by = `${p.tagName.toLowerCase()}.${(p.getAttribute('class') ?? '').split(' ')[0]}`;
						if (s.textOverflow !== 'ellipsis') cut.push(`${text}: cut with no "…" by ${by}`);
					}
					left = Math.max(left, c.left);
					right = Math.min(right, c.right);
				}
				if (left < box.left - 0.5 || right > box.right + 0.5)
					over.push(
						`${text}: past its row (${Math.round(left)}..${Math.round(right)} in ${Math.round(box.left)}..${Math.round(box.right)})`
					);
				// A control laid over the card on purpose (a tile's Add on its art) may cover the rest; its own label is
				// checked against the row only.
				const own = controls.find((c) => c.contains(n));
				if (own && getComputedStyle(own).position === 'absolute') continue;
				for (const c of controls) {
					if (c.contains(n)) continue;
					const r = c.getBoundingClientRect();
					const hit = left < r.right - 0.5 && right > r.left + 0.5 && top < r.bottom - 0.5 && bottom > r.top + 0.5;
					const at = `${Math.round(left)}..${Math.round(right)} × ${Math.round(top)}..${Math.round(bottom)}`;
					const of = `${Math.round(r.left)}..${Math.round(r.right)} × ${Math.round(r.top)}..${Math.round(r.bottom)}`;
					const name = `${c.tagName.toLowerCase()}${c.className ? '.' + c.className.split(' ')[0] : ''}`;
					if (hit) over.push(`${text}: under ${name} (${at} in ${of})`);
				}
			}
		}
		const split: string[] = [];
		const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		const range = document.createRange();
		for (let n = walk.nextNode(); n; n = walk.nextNode()) {
			const el = n.parentElement;
			if (!el?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
			// The boxes that clip this text: an ellipsis line, or a line-clamp box whose hidden lines still lay out the
			// rest of the name. A word's glyphs past such a box are cut, not drawn, so only the drawn lines count. A
			// scroller (auto, scroll) cuts nothing: its rows below the fold are still measured.
			const clips: { c: DOMRect; x: boolean; y: boolean }[] = [];
			const cuts = (v: string) => v === 'hidden' || v === 'clip';
			for (let p: HTMLElement | null = el; p && p !== document.body; p = p.parentElement) {
				const s = getComputedStyle(p);
				const x = cuts(s.overflowX);
				const y = cuts(s.overflowY);
				if (x || y) clips.push({ c: p.getBoundingClientRect(), x, y });
			}
			const drawn = (r: DOMRect) =>
				clips.every(
					({ c, x, y }) =>
						(!x || (r.right > c.left + 0.5 && r.left < c.right - 0.5)) &&
						(!y || (r.bottom > c.top + 0.5 && r.top < c.bottom - 0.5))
				);
			for (const m of (n.textContent ?? '').matchAll(/[^\s/–—-]{2,}/g)) {
				range.setStart(n, m.index);
				range.setEnd(n, m.index + m[0].length);
				const rs = [...range.getClientRects()].filter((r) => r.width > 0.5 && drawn(r));
				const tops = new Set(rs.map((r) => Math.round(r.top)));
				if (tops.size > 1) split.push(m[0]);
			}
		}
		return {
			split,
			over: [...new Set(over)],
			cut: [...new Set(cut)],
			wider: document.documentElement.scrollWidth - innerWidth
		};
	}, ROWS);

async function open(world: World, path: string): Promise<Page> {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 320, height: 700 });
	const url = new URL(path, world.baseURL);
	await page.goto(url.pathname + url.search);
	const res = await fetch(`${world.baseURL}/api/dev/fixture`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: world.baseURL },
		body: JSON.stringify({ at: url.searchParams.get('at'), state: url.searchParams.get('state') ?? undefined })
	});
	expect(res.status, 'POST /api/dev/fixture: build with ENCORE_FIXTURES=1').toBe(200);
	await page.evaluate(() => document.fonts.ready.then(() => true));
	return page;
}

for (const [name, path, word] of SCREENS) {
	test(`#5804 ${name}: no word split at 320 × 130 % and 200 %`, async ({ world }) => {
		const page = await open(world, path);
		await expect(page.getByText(word).first()).toBeAttached();
		const style = await page.addStyleTag({ content: 'html { font-size: 130% !important; }' });
		for (const pct of [130, 200]) {
			await style.evaluate((s, pct) => (s.textContent = `html { font-size: ${pct}% !important; }`), pct);
			// Polled: the rows settle a frame after the text size changes.
			await expect
				.poll(() => measure(page), { message: `${path} at ${pct} %` })
				.toEqual({ split: [], over: [], cut: [], wider: 0 });
		}
	});
}

// No fixture title is wider than its line, so these write one in: a word that must be cut, and cut with "…" (#5827:
// a DotLine row's clip sat outside the item's lines, so the word was cut with none).
const LONG = 'Supercalifragilisticexpialidocious';
const CUTS: [string, string, string][] = [
	['S-07 ended', '/ended?at=finale&state=ended', '[data-region="ended-facts"] li b'],
	['G-34 night', '/you/nights/tonight?at=late', '[data-card] .line .it']
];

for (const [name, path, target] of CUTS) {
	test(`#5827 ${name}: a word wider than its line is cut with "…" at 320 × 200 %`, async ({ world }) => {
		const page = await open(world, path);
		await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
		const el = page.locator(target).first();
		await el.evaluate((e, word) => (e.textContent = word), LONG);
		// The check below passes on a word that fits, so first: the word's glyphs are wider than its item (a clipping
		// box reports no scroll overflow, so this measures the text, not `scrollWidth`).
		await expect
			.poll(() =>
				el.evaluate((e) => {
					const r = document.createRange();
					r.selectNodeContents(e);
					return r.getBoundingClientRect().width > e.closest('.it')!.getBoundingClientRect().width + 1;
				})
			)
			.toBe(true);
		await expect
			.poll(() => measure(page), { message: `${path} with ${LONG}` })
			.toEqual({ split: [], over: [], cut: [], wider: 0 });
	});
}
