import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at, socketSource } from '$test';

/*
 * guard: the WIRING between `waitingTurns`/`stuckTurnsLines` (tested as functions in waiting-turns.test.ts) and the
 * rows that print them. Each break below LOOKS LIKE the unfixed app — the old "Making karaoke…" copy. Source scans,
 * because the component-mount harness is gone (bunfig.toml records why). The old phone strip went with the old dock
 * (#3194) and the old TV lobby with the TV switch (ENC-TVC-090); the TV's waiting line is the TV store's, driven end to
 * end by its T- specs.
 */

const songRow = readFileSync(at('src/lib/components/SongRow.svelte'), 'utf8');

test('a Sing-tab row nobody can make says so, with no bar and no percentage', () => {
	expect(songRow).toContain("const stalled = $derived(readiness === 'processing' && unservable);");
	expect(songRow).toContain('if (stalled) return STALLED_TURN_LABEL;');
	// The stalled return precedes the in-flight one, or the row prints "Making karaoke… 20%" anyway.
	expect(songRow.indexOf('if (stalled) return STALLED_TURN_LABEL;')).toBeLessThan(
		songRow.indexOf("if (readiness === 'processing') return processStageLabel('queued'")
	);
	// Each guard on its OWN element, so neither can stand in for the other: the sparkle in the title line, and the
	// progress bar (the GPU-composited fill) below the chips.
	expect(songRow).toMatch(/\{#if readiness === 'processing' && !stalled\}<span class="sparkle">/);
	expect(songRow).toMatch(/\{#if readiness === 'processing' && !stalled\}\s*<!-- GPU-composited fill/);
	// (The Sing tab that handed the rows their verdict went with G-05's switch.)
});

test('a worker leaving reaches the verdict a reload would give', () => {
	// The close path goes through the hub, which re-tells "no maker" when the last capable worker leaves.
	expect(socketSource()).toContain(
		'app.workerHub.workerLeft(() => releaseWorkerSocket(workerSockets, app.workers, workerId, ws), workerId);'
	);
});
