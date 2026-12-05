import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';
import { processStageLabel } from '$lib/phrasing/process-phrasing';

/*
 * guard: a SongRow announces the stage it CHANGED INTO, never the stage it was BORN in.
 *
 * The region exists for one thing — "THE STAGE TRANSITION IS THE ANNOUNCEMENT" — and was gated on the stage
 * merely EXISTING. /library hands every row `readiness="ready"`, so every row there was born with a non-empty
 * stage and mounted a polite live region whose text it would never change — one per rendered row. Measured on a
 * 135-song library at 390x844 with 60 rows on arrival: a MutationObserver armed before the tab tap counted 63
 * `role=status` insertions against 3 removals, so they are dynamic insertions rather than page-load content, and
 * the same drive with the gate in place counts 3 and 3. `.vh` is clip-based, so each region also stayed in the
 * accessibility tree beside the visible pill, putting "Karaoke ready" in the tree twice per row; the fixed tree
 * reads 270 non-ignored AX nodes naming it for 135 rows, and `innerText` holds it 135 times rather than 270.
 *
 * Two things here are easy to break by accident. The GATE: dropping the `!== bornStage` term restores the wall.
 * And the CAPTURE: `bornStage` must be non-reactive and declared below `announcedStage`, or it either tracks the
 * value it exists to remember or trips the checker's block-scoped-use rule.
 */

const songRow = readFileSync(at('src/lib/components/SongRow.svelte'), 'utf8');
const roomStore = readFileSync(at('src/lib/stores/room.ts'), 'utf8');

test('the live region is gated on a CHANGE of stage, not on having one', () => {
	expect(songRow).toContain('{#if announcedStage && announcedStage !== bornStage}');
	// The region itself is unchanged — clipped, polite, and carrying the stage rather than the percentage.
	expect(songRow).toContain('<div class="vh" role="status">{announcedStage}</div>');
	// Exactly one such region per row. A second would be a second announcement of one transition.
	expect(songRow.match(/role="status"/g)).toHaveLength(1);
});

test('bornStage is captured once, untracked, and below the value it remembers', () => {
	expect(songRow).toContain('const bornStage = untrack(() => announcedStage);');
	expect(songRow).toMatch(/^\timport \{ untrack(, type Snippet)? \} from 'svelte';$/m);
	// NOT `$derived`/`$state` — a reactive capture would follow the stage and the two could never differ.
	expect(songRow).not.toMatch(/bornStage = \$(derived|state)/);
	// Declared AFTER `announcedStage`: $derived is lazy at runtime, but svelte-check reports a block-scoped use
	// before declaration, which is the same ordering rule `metaFacts` already records in this file.
	expect(songRow.indexOf('const announcedStage')).toBeLessThan(songRow.indexOf('const bornStage'));
});

test('a row that changes stage still has a changed stage to report', () => {
	/* The old home's Ready shelf and search groups, which this was first written for, went with G-05's switch. What
	   still holds: the optimistic mark is set BEFORE the request's await, so a row born with an empty stage then
	   reads the in-flight one and speaks. */
	expect(roomStore).toContain("this.setMediaStatus(mediaId, { status: 'queued', pct: 0 });");
	expect(processStageLabel('ready')).toBe('Ready');
	// And the two stages a real transition moves between are distinct strings, which is what the gate compares.
	// The in-flight one is PINNED rather than only compared, because the comment above quotes it.
	expect(processStageLabel('queued')).toBe('Making karaoke…');
	expect(processStageLabel('queued')).not.toBe(processStageLabel('ready'));
});
