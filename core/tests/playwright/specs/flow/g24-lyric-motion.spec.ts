// #3694: G-24 Singing's lyric card in motion, sampled every frame while Sam's fixture song plays (a still frame hides
// all of it), as t04-lyric-motion does for the TV (#3678). The card's fill was clipped against the card's full width and
// stepped four times a second, so a line started lit (its clip eased back from the last line's end) and ran off the
// words' pace; and a line change swapped the words in one frame. Now each line starts unlit at its first word, is lit
// through at its last, stays lit to the change, and the lines glide (transform and opacity) with no frame over 33 ms,
// at 1x and at 4x CPU. Under reduced motion the lines move at once.
//
// The sampler reads the card as both versions draw it: the sung line is its first `data-mask="lyric"` that is not
// leaving or next, each row a `.base` text and the sung-colour layer after it, lit up to that layer's visible right edge
// (its own box less any clip-path inset) over the text's own width.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const SINGING = '[data-turn-screen="singing"]';

type Change = {
	text: string;
	rows: number;
	/** Lit share of the line in the first frame it is the sung one. */
	lit: number;
	/** A transform animation of its own running in its first frames. */
	glide: boolean;
	/** ms after the change until half of it, and all of it, is lit; null if never while it was the sung line. */
	halfAt: number | null;
	fullAt: number | null;
	/** The least lit share of any of its rows after that row was lit through (95%), while still the sung line. */
	fell: number | null;
	/** The longest frame from 200 ms before the change to 600 ms after it. */
	longest: number;
};

async function samSinging(room: FlowRoom): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	await room.load('theo', 'singing');
	const page = guest.page;
	await expect(page.locator(SINGING)).toBeVisible();
	await expect(page.locator(`${SINGING} [data-region="turn-lyrics"] [data-mask="lyric"]`).first()).toHaveText(/\S/);
	await page.evaluate(() => document.fonts.ready);
	return page;
}

/** The next `n` line changes, sampled every frame; with `throttle`, at that CDP CPU rate. */
async function changes(page: Page, n: number, throttle = 1): Promise<Change[]> {
	const cdp = await page.context().newCDPSession(page);
	if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
	const out = await page.evaluate(
		(n) =>
			new Promise<Change[]>((done) => {
				const card = document.querySelector('[data-turn-screen="singing"] [data-region="turn-lyrics"]')!;
				const curOf = () => card.querySelector('[data-mask="lyric"]:not([data-role="prev"]):not([data-role="next"])');
				const bases = (cur: Element) => [...cur.querySelectorAll<HTMLElement>('.base')];
				const textOf = (cur: Element) =>
					bases(cur)
						.map((b) => b.textContent ?? '')
						.join(' ');
				// One row's lit px and text px.
				const row = (base: HTMLElement): [number, number] => {
					const range = document.createRange();
					range.selectNodeContents(base);
					const t = range.getBoundingClientRect();
					const layer = base.nextElementSibling;
					if (!layer || !t.width) return [0, t.width];
					const r = layer.getBoundingClientRect();
					let right = r.right;
					const inset = /^inset\(([^)]*)\)/.exec(getComputedStyle(layer).clipPath);
					if (inset) {
						const v = inset[1]!.trim().split(/\s+/);
						const side = v[1] ?? v[0]!;
						right -= side.endsWith('%') ? (parseFloat(side) / 100) * r.width : parseFloat(side);
					}
					return [Math.min(t.width, Math.max(0, Math.min(right, t.right) - t.left)), t.width];
				};
				const litOf = (cur: Element) => {
					const rows = bases(cur).map(row);
					const total = rows.reduce((s, [, w]) => s + w, 0);
					return { line: total ? rows.reduce((s, [l]) => s + l, 0) / total : 0, rows: rows.map(([l, w]) => l / w) };
				};
				const gliding = (cur: Element) =>
					cur
						.getAnimations()
						.some((a) => a.playState === 'running' && !!(a.effect as KeyframeEffect).getKeyframes()[0]?.transform);
				const seen: (Change & { at: number })[] = [];
				const stamps: number[] = [];
				let last = textOf(curOf()!);
				let open: (Change & { at: number }) | null = null;
				let peaked: boolean[] = [];
				let frames = 0;
				const finish = () => {
					// Each change's longest frame, from the stamps around it.
					for (const c of seen) {
						let longest = 0;
						for (let i = 1; i < stamps.length; i++)
							if (stamps[i]! >= c.at - 200 && stamps[i - 1]! <= c.at + 600)
								longest = Math.max(longest, stamps[i]! - stamps[i - 1]!);
						c.longest = Math.round(longest);
					}
					done(seen.slice(0, n).map(({ at: _, ...c }) => c));
				};
				const tap = (now: number) => {
					stamps.push(now);
					const cur = curOf();
					const text = cur ? textOf(cur) : '';
					if (cur && text && text !== last) {
						last = text;
						frames = 0;
						peaked = [];
						const lit = litOf(cur).line;
						open = {
							text,
							rows: bases(cur).length,
							lit,
							glide: false,
							at: now,
							halfAt: null,
							fullAt: null,
							fell: null,
							longest: 0
						};
						seen.push(open);
					}
					// The lit share is read in the change's first frames, then every 4th (about 67 ms): reading it lays the page
					// out, and every frame that would cost the frames being timed.
					const first = frames++ < 3;
					if (cur && open && (first || stamps.length % 4 === 0)) {
						const lit = litOf(cur);
						if (first) open.glide ||= gliding(cur);
						if (open.halfAt === null && lit.line >= 0.5) open.halfAt = Math.round(now - open.at);
						if (open.fullAt === null && lit.line >= 0.97) open.fullAt = Math.round(now - open.at);
						lit.rows.forEach((v, i) => {
							if (v >= 0.95) peaked[i] = true;
							else if (peaked[i]) open!.fell = Math.min(open!.fell ?? 1, v);
						});
					}
					// One change past the last asked for, so each asked-for line is sung through, and 600 ms past it.
					if (seen.length > n && now - seen[n]!.at > 600) return finish();
					requestAnimationFrame(tap);
				};
				requestAnimationFrame(tap);
				setTimeout(finish, 30_000);
			}),
		n
	);
	if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
	await cdp.detach();
	// The per-change frame timing, for the PR's motion evidence.
	console.log(`G24 ${throttle}x ${JSON.stringify(out)}`);
	return out;
}

/** The fixture's lines: 4 s each, the last word ending 50 ms before the line, its words an even share. */
function expectSungAtPace(seen: Change[], cpu: string) {
	for (const c of seen) {
		expect(c.lit, `${cpu} "${c.text}": lit at its first word`).toBeLessThan(0.05);
		expect(c.glide, `${cpu} "${c.text}": glides in the frame of its change`).toBe(true);
		expect(c.longest, `${cpu} "${c.text}": the longest frame around its change (ms)`).toBeLessThanOrEqual(33);
		expect(c.halfAt, `${cpu} "${c.text}": half lit at the words' pace (ms)`).not.toBeNull();
		expect(c.halfAt!, `${cpu} "${c.text}": half lit at the words' pace (ms)`).toBeGreaterThan(1_400);
		expect(c.halfAt!, `${cpu} "${c.text}": half lit at the words' pace (ms)`).toBeLessThan(2_600);
		expect(c.fullAt, `${cpu} "${c.text}": lit through at its last word (ms)`).not.toBeNull();
		expect(c.fullAt!, `${cpu} "${c.text}": lit through at its last word (ms)`).toBeGreaterThan(3_600);
		expect(c.fullAt!, `${cpu} "${c.text}": lit through at its last word (ms)`).toBeLessThan(4_300);
		expect(c.fell, `${cpu} "${c.text}": a row lit through stays lit to the change`).toBeNull();
	}
}

test('#3694: each sung line starts unlit, keeps the words’ pace, stays lit, and the lines glide, at 1x CPU', async ({
	room
}) => {
	test.setTimeout(120_000);
	const page = await samSinging(room);
	const seen = await changes(page, 3);
	test.info().annotations.push({ type: 'changes 1x', description: JSON.stringify(seen) });
	expect(seen).toHaveLength(3);
	expectSungAtPace(seen, '1x');
});

test('#3694: the same at 4x CPU', async ({ room }) => {
	test.setTimeout(120_000);
	const page = await samSinging(room);
	const seen = await changes(page, 2, 4);
	test.info().annotations.push({ type: 'changes 4x', description: JSON.stringify(seen) });
	expect(seen).toHaveLength(2);
	expectSungAtPace(seen, '4x');
});

test('#3694: under reduced motion the lines move at once; with Bigger lyrics a line splits in two rows, wiped in turn', async ({
	room
}) => {
	test.setTimeout(120_000);
	const page = await samSinging(room);
	// G-35's switch writes this phone's device store; the singing screen reads it at load.
	await page.evaluate(() => {
		const d = JSON.parse(localStorage.getItem('enc-device') ?? '{}') as Record<string, unknown>;
		localStorage.setItem('enc-device', JSON.stringify({ ...d, v: 1, bigLyrics: true }));
	});
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.reload();
	await room.load('theo', 'singing');
	await expect(page.locator(`${SINGING} [data-region="turn-lyrics"] [data-mask="lyric"]`).first()).toHaveText(/\S/);
	const seen = await changes(page, 1);
	expect(seen).toHaveLength(1);
	const [c] = seen as [Change];
	expect(c.glide, 'no glide under reduced motion').toBe(false);
	expect(c.rows, `"${c.text}" in two rows at the bigger size`).toBe(2);
	expect(c.lit, `"${c.text}": lit at its first word`).toBeLessThan(0.05);
	expect(c.fullAt, `"${c.text}": both rows lit through at its last word (ms)`).toBeGreaterThan(3_600);
	expect(c.fullAt!).toBeLessThan(4_300);
	expect(c.fell, `"${c.text}": the first row stays lit while the second is sung`).toBeNull();
});
