import { expect, test } from 'bun:test';
import { editOf } from '$lib/client/crate/crate';
import { t } from '$lib/copy';

// ENC-DISC-108 (G-08 §4, §5, §8): the crate page's pure part and its copy. Rows, tags and `?f=` are G-07's
// (see-all.test.ts).

test('G-08-AT-07, AT-12: Edit crate is a link, locked with the lock, or waiting while offline', () => {
	expect(editOf('yes', true)).toBe('link');
	expect(editOf('locked', true)).toBe('locked');
	expect(editOf('yes', false)).toBe('offline');
	expect(editOf('locked', false)).toBe('offline');
});

test('G-08-AT-06, AT-07: the by line and the locked name', () => {
	expect(t.crate.byline).toBe('made this crate for tonight');
	expect(t.crate.bylineNone).toBe('Made for tonight');
	expect(t.crate.edit).toBe('Edit crate');
	expect(t.crate.editLocked('Alex')).toBe('Edit crate: locked by Alex. Ask Alex');
});
