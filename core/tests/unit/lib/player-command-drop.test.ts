import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * guard: no `.command(` call site under src/ discards the boolean a send returns, and the guide slider stays
 * CONTROLLED. A dropped player command is simply lost (it is not resent on resync the way a queue add is), so a site
 * that moves something optimistically must check it. The old dock, the Queue sheet and `/queue` held every call site
 * this file once pinned; they are gone, and the exhaustive arm below is what keeps a new one honest.
 */

/* THE WHOLE TREE, because the arm at the bottom claims something about tomorrow. Directories have no matching
   extension, so the filter is also what keeps `readFileSync` off them. */
const SRC = readdirSync(at('src'), { recursive: true, encoding: 'utf8' })
	.filter((rel) => /\.(svelte|ts)$/.test(rel))
	.map((rel) => ({ rel: rel.replaceAll('\\', '/'), body: readFileSync(at('src', rel), 'utf8') }));

test('the guide slider is CONTROLLED, so a refused command cannot leave the thumb out there', () => {
	/* bits-ui keeps its own copy of `value` and reads every thumb position, the filled range and `aria-valuenow` out
	   of it, so a plain `value={shown}` let all three advance on a command the room never heard. A `bind:` cannot
	   travel through a spread, which is why FieldSlider has to declare `value` rather than let it ride `...rest`;
	   both halves are pinned because either one alone restores the defect. */
	const guidingTrack = readFileSync(at('src/lib/components/GuidingTrack.svelte'), 'utf8');
	const fieldSlider = readFileSync(at('src/lib/ui/FieldSlider.svelte'), 'utf8');
	expect(guidingTrack).toContain('bind:value={level, requestLevel}');
	// The getter returns the caller's authority and NOTHING else.
	expect(guidingTrack).toMatch(/function level\(\): number \{\s*return shown;\s*\}/);
	// Scoped to the element, not the file, so the comment that names the defective spelling stays allowed.
	const el = guidingTrack.slice(
		guidingTrack.indexOf('<FieldSlider'),
		guidingTrack.indexOf('/>', guidingTrack.indexOf('<FieldSlider'))
	);
	expect(el).toContain('bind:value={level, requestLevel}');
	expect(el).not.toContain('value={shown}');
	// A spread would hide a `value` the slice cannot see, which would make the negative above vacuous.
	expect(el).not.toContain('{...');
	expect(fieldSlider).toContain('value = $bindable()');
	expect(fieldSlider).toContain('bind:value={value as never}');
});

test('the scan this file rests on reaches every file that imports the room singleton', () => {
	// ANTI-VACUITY: the importers are DERIVED rather than listed; what is pinned is that the scan sees them.
	const importers = SRC.filter((f) => /import \{ room \} from '\$lib\/stores\/room'/.test(f.body)).map((f) => f.rel);
	// The admin song page left the singleton for `$lib/admin/lyrics` (#2177); the phone layout is the one left.
	expect(importers).toContain('routes/(phone)/+layout.svelte');
});

test('NO call site of `.command(` discards the boolean, anywhere under src/', () => {
	/* Every `.command(` under src/ must be on the room singleton AND sit inside something that reads its result: an
	   `if` or a `return`. Scanned for `.command(` rather than `room.command(` so an aliased receiver is red rather
	   than unseen. The module that DEFINES the method is skipped. None exists today; this keeps a new one honest. */
	const DEFINITION = 'lib/stores/room.ts';
	const CONSUMES = /(?:if \(!?|return )$/;
	const offenders: string[] = [];
	for (const { rel, body } of SRC) {
		if (rel === DEFINITION) continue;
		for (const m of body.matchAll(/(.*)\.command\(/g)) {
			const lead = m[1]!;
			if (!lead.endsWith('room')) offenders.push(`${rel}: receiver is not the room singleton — ${m[0]!.trim()}`);
			else if (!CONSUMES.test(lead.slice(0, -'room'.length)))
				offenders.push(`${rel}: result discarded — ${m[0]!.trim()}`);
		}
	}
	expect(offenders).toEqual([]);
});
