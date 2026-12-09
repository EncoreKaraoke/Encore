// ENC-GATE-7 (R7 / OD-14): the room's phone cap is a setting, so no copy prints it as a literal number.
import { expect, test } from 'bun:test';
import { read, stripComments } from '$test';

test('ENC-GATE-7: no copy catalogue prints a literal phone cap (20 by default, 4 to 40)', () => {
	for (const file of ['en.ts', 'en-admin.ts', 'en-tv.ts', 'en-tv-screens.ts', 'en-error.ts']) {
		const copy = stripComments(read('src/lib/copy', file));
		expect({ file, hits: copy.match(/\b(?:[4-9]|[1-3]\d|40)\s+(?:phones?|guests?|people)\b/gi) ?? [] }).toEqual({
			file,
			hits: []
		});
	}
});
