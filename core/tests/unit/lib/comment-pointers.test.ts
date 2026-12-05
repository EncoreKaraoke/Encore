import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * guard: a comment under `src/` may not point at another file by LINE NUMBER, and the two cross-file claims that
 * rotted worst are pinned to the thing they actually name.
 *
 * This file exists because of a measured failure, not a style preference. `app.css`'s `.grouphead` note and
 * `/settings`' landscape claw-back both cross-referenced the four routes carrying the
 * `@media (max-height: 480px)` arm by line. Two of those pointers drifted: `/`'s arm moved to 1183 while the
 * comments still said 1175 (where a `padding-bottom` now sits) and `/settings`' moved to 1108 while they said
 * 1091 (blank). Nobody edited the comments, because nobody edits a comment in another file when they insert a
 * rule. A third pointer, in `/`'s zero-state note, named a `$derived.by` as the precedent for `Card.Title`'s
 * heading role. All three were true when written. That is the whole problem: a line pointer is a claim that goes
 * false without anyone touching it, which is the one kind of false comment a reviewer cannot catch by reading
 * the diff.
 *
 * So the rule is: name the SELECTOR, the RULE, the token or the element. Those move with the code they describe.
 */

const SRC_FILES = readdirSync(at('src'), { recursive: true, encoding: 'utf8' }).filter((p) =>
	/\.(css|svelte|ts)$/.test(p)
);

/** `foo/bar.svelte:123`, `app.css:45-48` — a pointer into a file by line. */
const FILE_LINE = /[A-Za-z0-9_[\]./+-]+\.(?:svelte|ts|css|py|json|md):\d+(?:-\d+)?/g;

/** ``/`:1175``, ``` `song/[mediaId]`:292 ``` — the same thing spelled as a ROUTE, which is how the
 *  `.grouphead` note spelled it and so the form the first sweep missed. */
const ROUTE_LINE = /`[A-Za-z/[\]+._-]*`:\d+/g;

test('no comment under src/ points at another file by line number', () => {
	const found: string[] = [];
	for (const p of SRC_FILES) {
		const body = readFileSync(at(`src/${p}`), 'utf8');
		for (const m of body.matchAll(FILE_LINE)) found.push(`src/${p}: ${m[0]}`);
		for (const m of body.matchAll(ROUTE_LINE)) found.push(`src/${p}: ${m[0]}`);
	}
	// Listed rather than counted, so a regression prints the pointer and the file that has to be reworded.
	expect(found).toEqual([]);
});

test('the landscape claw-back is named by RULE, and its host still carries it', () => {
	// The claim the reworded comments make, re-derived. The old home and its library shelf, the other two hosts, went
	// with G-05's switch; the settings host is the SHELL, the component all three scope routes wear. It spends the rung
	// as a grid gap, so its arm moves `.panel`'s row-gap rather than a `.grouphead` margin.
	const settings = readFileSync(at('src/lib/ui/SettingsScope.svelte'), 'utf8');
	expect(settings).toContain('@media (max-height: 480px)');
	expect(settings).toContain('row-gap: var(--space-lg);');
	// And app.css, which owns the shared base, points at the mechanism rather than at a line.
	const appCss = readFileSync(at('src/app.css'), 'utf8');
	expect(appCss).toContain('NAMED BY RULE AND NOT BY LINE');
});
