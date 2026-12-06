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

test('FieldSlider can be CONTROLLED, so a refused write cannot leave the thumb out there', () => {
	/* bits-ui keeps its own copy of `value` and reads every thumb position, the filled range and `aria-valuenow` out
	   of it. A `bind:` cannot travel through a spread, which is why FieldSlider declares `value` rather than let it
	   ride `...rest`. (The guide slider this was first pinned on, GuidingTrack, went with the old gallery.) */
	const fieldSlider = readFileSync(at('src/lib/ui/FieldSlider.svelte'), 'utf8');
	expect(fieldSlider).toContain('value = $bindable()');
	expect(fieldSlider).toContain('bind:value={value as never}');
});

test('no file imports the room singleton any more', () => {
	// The admin song page left it for `$lib/admin/lyrics` and the phone layout went with /settings/server (#2177), so
	// the importers are none; the store itself goes with the old wire. DERIVED rather than listed, so a new importer
	// reds here and is then held by the `.command(` scan below.
	const importers = SRC.filter((f) => /import \{ room \} from '\$lib\/stores\/room'/.test(f.body)).map((f) => f.rel);
	expect(importers).toEqual([]);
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
