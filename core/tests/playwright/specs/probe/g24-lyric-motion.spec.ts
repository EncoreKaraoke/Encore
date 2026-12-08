// #3694: G-24 Singing's lyric card in motion, sampled every frame while the fixture song plays (a still frame hides
// every fault), as T-04's t04-lyric-motion (#3678). The card's one clip spanned the whole column and eased to each
// 250 ms read of the clock, so a new line started near fully lit and un-wiped backwards, and the fill ran at the
// column's pace, not the words'. Now each word wipes over its own time: a line starts unlit, no word lights before the
// one before it is sung, a sung word stays lit until the line changes, and the change glides the line up (its own
// transform animation in the frame of the change) instead of swapping it in one frame; under reduced motion it swaps.
import { test, expect, type World } from '../../world/fixtures';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const LINE = '[data-turn-screen="singing"] [data-region="turn-lyrics"] .line[data-mask="lyric"]';

type Change = {
	text: string;
	/** The line's lit share in the first frame it was the sung line; null when it had no word wipes. */
	lit: number | null;
	glide: boolean;
	/** A word lit (over 5%) while the word before it was not yet sung (under 95%), in any frame. */
	early: string | null;
	/** The least lit share of a word, after it had been sung (95% or more), in a frame before the change. */
	fell: number | null;
	/** How far the line's drawn top came above the lyric card's, in px, over the change's first 30 frames (0 if never). */
	above: number;
	/** How many rows the line's words sit on, at its first frame. */
	rows: number;
	/** The most animations running at once in the line, its words' wipes included, in any frame. */
	running: number;
	/** [ms since the change, lit share] each frame the share moved. */
	fills: [number, number][];
};

/** Sam's phone on `/turn`, singing the `theo` moment's song, with the door's lyrics (`fixtureLyricDoc`). At 320 wide
 *  the next line isn't drawn (R4A-05), so the glide has no box to start from (#3718 review). */
async function changes(world: World, reduced: boolean, n: number, width = 390, big = false): Promise<Change[]> {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width, height: 844 });
	// G-35's Bigger lyrics: its switch writes this phone's device store (as flow/singing's G-35 test).
	if (big)
		await page.evaluate(() => {
			const d = JSON.parse(localStorage.getItem('enc-device') ?? '{}') as Record<string, unknown>;
			localStorage.setItem('enc-device', JSON.stringify({ ...d, v: 1, bigLyrics: true }));
		});
	await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
	await page.goto('/turn?at=theo');
	const res = await fetch(`${world.baseURL}/api/dev/fixture`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: world.baseURL },
		body: JSON.stringify({ at: 'theo', state: 'singing' })
	});
	expect(res.status, 'POST /api/dev/fixture: build with ENCORE_FIXTURES=1').toBe(200);
	await expect(page.locator(LINE)).toHaveText(/\S/);
	const out = await page.evaluate(
		([sel, n]) =>
			new Promise<Change[]>((done) => {
				const seen: Change[] = [];
				// A word's lit share by its wipe's place in its own box.
				const share = (w: HTMLElement) => {
					const wipe = w.querySelector<HTMLElement>('.wipe');
					const width = w.offsetWidth;
					if (!wipe || !width) return 0;
					return Math.min(
						1,
						Math.max(0, (width + new DOMMatrixReadOnly(getComputedStyle(wipe).transform).m41) / width)
					);
				};
				// The line's words once (each word draws its text twice, plain and lit).
				const label = (line: HTMLElement | null, words: HTMLElement[]) =>
					words.length ? words.map((w) => w.firstChild?.textContent).join(' ') : (line?.textContent ?? '');
				const first = document.querySelector<HTMLElement>(sel);
				let text = label(first, first ? [...first.querySelectorAll<HTMLElement>('.w')] : []);
				let open: Change | null = null;
				let peaked: boolean[] = [];
				let frames = 0;
				let at = 0;
				const litOf = (words: HTMLElement[]) => {
					const sizes = words.map((w) => w.offsetWidth);
					const total = sizes.reduce((a, b) => a + b, 0);
					return words.length && total ? words.reduce((a, w, i) => a + share(w) * sizes[i]!, 0) / total : null;
				};
				const tap = (t: number) => {
					const line = document.querySelector<HTMLElement>(sel);
					const words = line ? [...line.querySelectorAll<HTMLElement>('.w')] : [];
					const now = label(line, words);
					if (line && now !== text) {
						text = now;
						frames = 0;
						peaked = [];
						at = t;
						const lit = litOf(words);
						const rows = new Set(words.map((w) => w.offsetTop)).size;
						open = { text: now, lit, glide: false, early: null, fell: null, above: 0, rows, running: 0, fills: [] };
						seen.push(open);
					}
					if (line && open) {
						const running = line.getAnimations({ subtree: true }).filter((a) => a.playState === 'running');
						open.running = Math.max(open.running, running.length);
						const all = Math.round((litOf(words) ?? 0) * 1000) / 1000;
						if (all !== open.fills.at(-1)?.[1]) open.fills.push([Math.round(t - at), all]);
						const lit = words.map(share);
						lit.forEach((v, i) => {
							if (v >= 0.95) peaked[i] = true;
							else if (peaked[i]) open!.fell = Math.min(open!.fell ?? 1, v);
							if (i && v > 0.05 && lit[i - 1]! < 0.95) open!.early ??= words[i]!.firstChild?.textContent ?? '';
						});
						// Over the glide (320 ms, about 20 frames): the line never draws above its own card.
						if (frames < 30) {
							const card = line.closest('[data-region="turn-lyrics"]')!.getBoundingClientRect().top;
							open.above = Math.max(open.above, card - line.getBoundingClientRect().top);
						}
						// The glide starts after the change's layout, before its paint: seen from the next frames' callbacks.
						if (frames++ < 3)
							open.glide ||= line
								.getAnimations()
								.some((a) => a.playState === 'running' && !!(a.effect as KeyframeEffect).getKeyframes()[0]?.transform);
					}
					if (seen.length > n || (seen.length === n && frames >= 30)) return done(seen.slice(0, n));
					requestAnimationFrame(tap);
				};
				requestAnimationFrame(tap);
				setTimeout(() => done(seen), 20_000);
			}),
		[LINE, n] as const
	);
	await page.context().close();
	return out;
}

// G-35's Bigger lyrics: the sung line at × 1.35 wraps onto two rows, as a long line does at 320, and each row's words
// still wipe in order over the wrap.
for (const [width, big] of [
	[390, false],
	[320, false],
	[390, true]
] as const)
	test(`#3694: at ${width}${big ? ' with Bigger lyrics' : ''}, each sung line starts unlit, fills word by word, stays lit, and glides in`, async ({
		world
	}) => {
		test.setTimeout(60_000);
		const seen = await changes(world, false, 3, width, big);
		expect(seen, 'three line changes in 20 s of the fixture song').toHaveLength(3);
		if (big) expect(Math.max(...seen.map((c) => c.rows)), 'a sung line wraps onto two rows').toBeGreaterThanOrEqual(2);
		for (const c of seen) {
			expect(c.glide, `"${c.text}" glides in the frame of its change`).toBe(true);
			expect(c.above, `"${c.text}": px above the lyric card while it glides`).toBeLessThanOrEqual(0);
			expect(c.lit, `"${c.text}" lit at its start (word wipes)`).not.toBeNull();
			expect(c.lit!, `"${c.text}" lit at its start`).toBeLessThan(0.05);
		}
		// Each line sung through to the next change.
		for (const c of seen.slice(0, -1)) {
			expect(c.early, `"${c.text}": a word lit before the one before it was sung`).toBeNull();
			expect(c.fell, `"${c.text}": a sung word in a frame before the change`).toBeNull();
		}
	});

// G-24-AT-11: the wipe is motion too, so under reduced motion nothing in the line runs and the fill steps with each
// read of the clock (250 ms apart), as before #3718.
test('#3694: under reduced motion the line changes at once and its fill steps with the playhead', async ({ world }) => {
	test.setTimeout(60_000);
	const seen = await changes(world, true, 2);
	expect(seen).toHaveLength(2);
	const sung = seen[0]!;
	console.log(`reduced: "${sung.text}" fills ${JSON.stringify(sung.fills)}`);
	for (const c of seen) {
		expect(c.glide, `"${c.text}" glides`).toBe(false);
		expect(c.running, `"${c.text}": animations running in the line`).toBe(0);
	}
	const moves = sung.fills.slice(1);
	expect(moves.length, `"${sung.text}" fills over its time`).toBeGreaterThanOrEqual(2);
	for (let i = 1; i < moves.length; i++)
		expect(moves[i]![0] - moves[i - 1]![0], 'the fill moves only at reads of the clock').toBeGreaterThan(150);
});
