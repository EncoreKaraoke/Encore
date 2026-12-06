import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * The `--ph-text-*` ladder keeps its 12px floor, ends at `2xl`, and keeps its two retired rungs retired.
 *
 * Two shapes are ruled out (docs/UI-DESIGN.md §3): a crowded bottom (the retired `2xs` put four rungs inside 3.5px,
 * the lowest 10.88px) and a rung declared before anything reads it, the defect `--shadow-md` was until it was
 * deleted. `3xl` (41.6px) was a display size with one caller, /stats' hero number; that number moved to the
 * Spotlight's `--type-display` (#1436), so the rung was retired with it. Display sizes are the Spotlight's now.
 *
 * A ruling makes the RECORD the deliverable, and a record is the thing that rots. So this file pins the arithmetic
 * app.css declares, the ladder table docs/UI-DESIGN.md §3 quotes from it, and the two retirements — so adding a
 * rung, or bringing one back, reds here and sends the reader to docs/UI-DESIGN.md §3 rather than past it.
 *
 * Sizes only. Nothing here measures a rendered glyph; `bun test` has no layout, and the px figures below are
 * arithmetic on the declarations at the default root.
 */

const appCss = readFileSync(at('src/app.css'), 'utf8');
const frontend = readFileSync(at('../docs/FRONTEND.md'), 'utf8');
const design = readFileSync(at('../docs/UI-DESIGN.md'), 'utf8');

/** `html` declares no font-size — `body` is `font-size: 100%`, deliberately (SC 1.4.4) — so a rem on this ladder
 *  is 16px at default browser settings, which is the basis every px figure in the prose uses. */
const ROOT_PX = 16;

/** The minimum adjacent step this ladder is held to, stated in `app.css` beside the declarations. The `--space-*`
 *  ladder's floor is 1.20; type can be finer because it spans 12px to 41.6px rather than 2px to 24px. */
const MIN_RATIO = 1.09;

/** Every `--ph-text-<name>: <n>rem;` declaration in `app.css`, in source order. */
function ladder(): { name: string; rem: number; px: number }[] {
	return [...appCss.matchAll(/(?<![a-z-])--ph-text-([a-z0-9]+):\s*([\d.]+)rem;/g)].map((m) => ({
		name: m[1]!,
		rem: Number(m[2]),
		px: Number(m[2]) * ROOT_PX
	}));
}

/** Files under `src/` that spell a needle literally, comments included — used to prove a token is UNREACHABLE. */
function filesSpelling(needle: string): string[] {
	return readdirSync(at('src'), { recursive: true, encoding: 'utf8' })
		.filter((p) => /\.(css|svelte|ts)$/.test(p))
		.filter((p) => readFileSync(at(`src/${p}`), 'utf8').includes(needle));
}

/** A RULE SITE sets an element's size: a `font-size` declaration, or a Tailwind `text-[length:…]` under
 *  `components/ui/` (which compiles to a real `font-size`). Comments are stripped first — this file's own prose
 *  quotes `var(--ph-text-sm)` and `var(--ph-text-3xl)`, and a census that counts its own commentary is how the
 *  `--space-*` block came to claim 248 while grep said 250. The `@theme` bridge alias is not a rule site either:
 *  `--text-ph-sm: var(--ph-text-sm)` renames the rung and sizes nothing. */
function ruleSites(name: string): string[] {
	const font = new RegExp(`font-size:\\s*var\\(--ph-text-${name}\\)`, 'g');
	const util = new RegExp(`text-\\[length:var\\(--ph-text-${name}\\)\\]`, 'g');
	const out: string[] = [];
	for (const p of readdirSync(at('src'), { recursive: true, encoding: 'utf8' })) {
		if (!/\.(css|svelte|ts)$/.test(p)) continue;
		const body = readFileSync(at(`src/${p}`), 'utf8')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/<!--[\s\S]*?-->/g, '');
		for (const _ of body.matchAll(font)) out.push(p);
		for (const _ of body.matchAll(util)) out.push(p);
	}
	return out;
}

/* EVERY FIGURE IN THIS TEST IS READ FROM `app.css`'S OWN DECLARATIONS, so no component can red it — only an edit to
   the ladder, which is a design ruling that should stop the build. That is why the whole of it survived the
   count-to-invariant conversion untouched while the per-rung spend tally did not. */
test('the ladder is six rungs, opens on the 12px floor, and no adjacent pair is closer than 1.09', () => {
	const rungs = ladder();
	expect(rungs.map((r) => r.name)).toEqual(['xs', 'sm', 'md', 'base', 'lg', '2xl']);
	expect(rungs.map((r) => r.rem)).toEqual([0.75, 0.82, 0.9, 1, 1.1, 1.5]);
	expect(rungs.map((r) => r.px)).toEqual([12, 13.12, 14.4, 16, 17.6, 24]);

	// THE FLOOR IS A RULE, not an observation: the ladder opens at 12px and nothing on it goes under.
	expect(Math.min(...rungs.map((r) => r.px))).toBe(12);
	// `base` and `2xl` are fixed points — the 16px form-control floor, and the 24px top of the ladder.
	expect(rungs.find((r) => r.name === 'base')!.px).toBe(16);
	expect(rungs.find((r) => r.name === '2xl')!.px).toBe(24);

	// Collected rather than asserted one at a time, so a regression names the pair AND the ratio.
	const ratios = rungs.slice(1).map((r, i) => [`${rungs[i]!.name}->${r.name}`, r.px / rungs[i]!.px] as const);
	expect(ratios.filter(([, v]) => v < MIN_RATIO - 1e-9)).toEqual([]);
	// The closest pair is xs -> sm, and 1.0933 is the digit app.css and docs/UI-DESIGN.md §3 both quote.
	const tightest = ratios.reduce((a, b) => (b[1] < a[1] ? b : a));
	expect(tightest[0]).toBe('xs->sm');
	expect(tightest[1]).toBeCloseTo(1.0933, 4);

	// No crowded bottom: the three rungs under base sit inside 2.4px, where the retired 2xs put four inside 3.5px.
	const subBase = rungs.filter((r) => r.px < 16);
	expect(subBase).toHaveLength(3);
	expect(subBase[subBase.length - 1]!.px - subBase[0]!.px).toBeCloseTo(2.4, 10);
});

test('`--ph-text-2xs` is retired: no declaration, no @theme alias, and no rule site', () => {
	expect(appCss).not.toMatch(/--ph-text-2xs:/);
	// The bridge alias outliving the rung would keep a `text-ph-2xs` utility minting 10.88px text.
	expect(appCss).not.toMatch(/--text-ph-2xs:/);
	// A caller would resolve to nothing and fall back to the inherited size, silently.
	expect(filesSpelling('var(--ph-text-2xs)')).toEqual([]);
	expect(ruleSites('2xs')).toEqual([]);
	/* A ONE, KEPT, and no ratio carries it: it says the retired name survives ONLY as `app.css`'s record that the
	   rung existed — the same idiom the two retired `--space-*` rungs use, and deleting that history is a separate
	   (and worse) loss. Any OTHER file naming it is either a resurrection or a stale copy of the history, and both
	   want a diff. Structurally this is a zero (zero files outside app.css), not a tally. */
	expect(filesSpelling('--ph-text-2xs')).toEqual(['app.css']);
});

test('`--ph-text-3xl` is retired: no declaration, no @theme alias, and no rule site (#1436)', () => {
	expect(appCss).not.toMatch(/--ph-text-3xl:/);
	expect(appCss).not.toMatch(/--text-ph-3xl:/);
	expect(filesSpelling('var(--ph-text-3xl)')).toEqual([]);
	expect(ruleSites('3xl')).toEqual([]);
	// Kept only as app.css's record that the rung existed, the idiom `2xs` uses above. (Its one caller, /stats' hero
	// number, went with G-05's switch.)
	expect(filesSpelling('--ph-text-3xl')).toEqual(['app.css']);
});

test('`--ph-text-xl` is retired: no declaration, no @theme alias, and no rule site', () => {
	expect(appCss).not.toMatch(/--ph-text-xl:/);
	expect(appCss).not.toMatch(/--text-ph-xl:/);
	expect(filesSpelling('var(--ph-text-xl)')).toEqual([]);
	expect(ruleSites('xl')).toEqual([]);
	// Kept only as app.css's record that the rung existed, the idiom `2xs` uses above. (Its last callers, the old phone
	// header and the Queue sheet's title, went with the old dock.)
	expect(filesSpelling('--ph-text-xl')).toEqual(['app.css']);
});

test('both records state the floor, that the ladder ends at 2xl, and the minting rule', () => {
	// The design doc's type section is where a reader goes to ask "is this gap a mistake?", so the ruling has to
	// be IN that section, beside the ladder it describes.
	const start = design.indexOf('## 3. The type ladder');
	const end = design.indexOf('## 4. ');
	expect(start).toBeGreaterThan(-1);
	expect(end).toBeGreaterThan(start);
	const typeSection = design.slice(start, end);
	expect(typeSection).toContain('12px is the floor');
	expect(typeSection).toContain('1.0933');
	// The top has to be named, with why 3xl went, or a reader takes the missing rung for a gap.
	expect(typeSection).toContain('The ladder ends at `2xl`');
	expect(typeSection).toContain('`--ph-text-3xl` (41.6px) is retired');
	expect(typeSection).toContain('minted WITH its first caller');

	// The design-system contract says the same thing where the rule itself is stated.
	expect(frontend).toContain('The ladder ends at 2xl.');
	expect(frontend).toContain('minted WITH its first caller');
});

test("docs/UI-DESIGN.md §3's ladder table quotes app.css's names, rem and px exactly", () => {
	/* A QUOTED FIGURE NO TEST HOLDS is the rot this file exists to stop: the table is the first thing a reader of §3
	   sees, and with only its prose pinned, editing `sm` to 0.85 / 13.6 left every test green. So each row is parsed
	   out of the fenced block and compared with `ladder()`, which reads the declarations themselves. */
	const typeSection = design.slice(design.indexOf('## 3. The type ladder'), design.indexOf('## 4. '));
	const block = /```\n([\s\S]*?)\n```/.exec(typeSection);
	expect(block).not.toBeNull();
	const rows = block![1]!.split('\n').map((line) => line.split(/\s+/).filter((t) => t !== '' && !/^·+$/.test(t)));
	expect(rows).toHaveLength(3);
	const [names, rem, px] = rows as [string[], string[], string[]];
	// The unit closes its row, so a row that lost or swapped its unit is a different table rather than a match.
	expect(rem.at(-1)).toBe('rem');
	expect(px.at(-1)).toBe('px');
	const rungs = ladder();
	expect(names).toEqual(rungs.map((r) => r.name));
	expect(rem.slice(0, -1).map(Number)).toEqual(rungs.map((r) => r.rem));
	expect(px.slice(0, -1).map(Number)).toEqual(rungs.map((r) => r.px));
});

test("every rung on the ladder is read, and `sm`'s three non-sites are each accounted for", () => {
	const rungs = ladder();
	/* A RUNG NOTHING READS is the defect the deleted `--shadow-md` was, which this file's prose refuses by name, and it
	   is the ground the 2rem rung was removed on. Asserted over the WHOLE ladder rather than as `sm`'s tally, which
	   is what used to sit here: `expect(ruleSites('sm')).toHaveLength(20)` reddened on every component that
	   legitimately took a secondary line, and the comment beside it reasoned about a leading term it described as
	   having already moved three times. */
	expect(rungs.filter((r) => ruleSites(r.name).length === 0)).toEqual([]);
	// AND THE CONVERSE: a `var(--ph-text-*)` naming no declaration falls back to the inherited size, silently.
	const spelled = new Set<string>();
	for (const p of readdirSync(at('src'), { recursive: true, encoding: 'utf8' })) {
		if (!/\.(css|svelte|ts)$/.test(p)) continue;
		const body = readFileSync(at(`src/${p}`), 'utf8')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/<!--[\s\S]*?-->/g, '');
		for (const m of body.matchAll(/var\(--ph-text-([a-z0-9]+)\)/g)) spelled.add(m[1]!);
	}
	expect([...spelled].filter((n) => !rungs.some((r) => r.name === n))).toEqual([]);

	/* `sm`'s THREE non-sites, named as FACTS rather than closed as arithmetic. The old form asserted
	   `linesSpelling === ruleSites + 3`, which held only while nobody added a comment mentioning the token or spelled
	   it outside a `font-size` — and it bought nothing the three facts below do not state directly. */
	expect(appCss).toContain('--text-ph-sm: var(--ph-text-sm);'); // the @theme bridge, which sizes nothing
	expect(appCss).toMatch(/--ph-text-sm:\s*0\.82rem;/); // the declaration itself
	expect(filesSpelling('--ph-text-sm')).toContain('lib/components/GuidingTrack.svelte');
	expect(ruleSites('sm')).not.toContain('lib/components/GuidingTrack.svelte'); // ...recording the move AWAY from it
});
