// ENC-NGSET-014: which room-group row a /room/* page lights in the wide list.
import { expect, test } from 'bun:test';
import { rowOf } from '$lib/client/room/room-split';

const rows = [
	{ id: 'tv', href: '/room/tv' },
	{ id: 'crates', href: '/room/crates' },
	{ id: 'who', href: '/room/host' }
];

test('a row lights for its own page and the pages under it, not for a look-alike prefix', () => {
	expect(rowOf(rows, '/room/tv')?.id).toBe('tv');
	expect(rowOf(rows, '/room/tv/behind')?.id).toBe('tv');
	expect(rowOf(rows, '/room/crates/abc/add')?.id).toBe('crates');
	expect(rowOf(rows, '/room/hosting')).toBeNull();
	expect(rowOf(rows, '/room/sound')).toBeNull();
	expect(rowOf(rows, '/room')).toBeNull();
});
