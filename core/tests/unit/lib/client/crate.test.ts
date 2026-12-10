import { expect, test } from 'bun:test';
import { editOf, emptyOf } from '$lib/client/crate/crate';
import { t } from '$lib/copy';

// ENC-DISC-108 (G-08 §4, §5, §8): the crate page's pure part and its copy. Rows, tags and `?f=` are G-07's
// (see-all.test.ts).

test('G-08-AT-07, AT-12: Edit crate is a link, locked with the lock, or waiting while offline', () => {
	expect(editOf('yes', true)).toBe('link');
	expect(editOf('locked', true)).toBe('locked');
	expect(editOf('yes', false)).toBe('offline');
	expect(editOf('locked', false)).toBe('offline');
});

test('#5299: an empty crate says Nothing here yet; None ready with Show all only when Ready hid songs', () => {
	expect(emptyOf('all', 0)).toBe('empty');
	expect(emptyOf('ready', 0)).toBe('empty');
	expect(emptyOf('ready', 4)).toBe('none-ready');
});

test('G-08-AT-06, AT-07: the by line and the locked name', () => {
	expect(t.crate.byline('Sam')).toBe("Sam's crate");
	expect(t.crate.edit).toBe('Edit crate');
	expect(t.crate.editLocked('Alex')).toBe('Edit crate: locked by Alex. Ask Alex');
});
