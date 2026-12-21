// ENC-GATE-7 (R7 / OD-14): the room's phone cap is a setting, so no copy prints it as a literal number.
import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { at, read, stripComments } from '$test';

// en.ts and en-admin.ts put their words together from copy/phone/ and copy/admin/, so those files are read too.
const ADMIN = readdirSync(at('src/lib/copy/admin')).map((f) => `admin/${f}`);
const PHONE = readdirSync(at('src/lib/copy/phone')).map((f) => `phone/${f}`);

test('ENC-GATE-7: no copy catalogue prints a literal phone cap (20 by default, 4 to 40)', () => {
	expect(ADMIN).toContain('admin/box.ts');
	expect(PHONE).toContain('phone/room.ts');
	const files = ['en.ts', ...PHONE, 'en-admin.ts', ...ADMIN, 'en-tv.ts', 'en-tv-screens.ts', 'en-error.ts'];
	for (const file of files) {
		const copy = stripComments(read('src/lib/copy', file));
		expect({ file, hits: copy.match(/\b(?:[4-9]|[1-3]\d|40)\s+(?:phones?|guests?|people)\b/gi) ?? [] }).toEqual({
			file,
			hits: []
		});
	}
});
