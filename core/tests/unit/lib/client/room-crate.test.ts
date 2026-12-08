// ENC-ROOM-413 (C-13 §3, §5, §6; D-09): a crate's rows, its ready count, the few-ready rule and the name to save.
import { expect, test } from 'bun:test';
import type { CrateItem, Song } from '$lib/contract';
import { fewReady, nameToSave, readyOf, rowsOf } from '$lib/client/room/crate';
import { applyOp } from '$lib/client/playlists/playlist';

const song = (id: string, state: Song['state'] = 'ready'): Song => ({
	id,
	title: `Title ${id}`,
	artist: `Artist ${id}`,
	durationSec: 200,
	state,
	duet: false,
	hasGuide: false,
	signColour: 'pink'
});
const item = (id: string, songId: string, position: number): CrateItem => ({ id, songId, position });

test('C-13 §3: one row per item with its song, numbered in order, with a can’t / prep / held tag', () => {
	const songs = [song('a'), song('b', 'cant'), song('c', 'prep'), song('d', 'held')];
	const items = [item('i1', 'a', 0), item('i2', 'b', 1), item('gone', 'zz', 2), item('i3', 'c', 3), item('i4', 'd', 4)];
	const rows = rowsOf(items, songs);
	// A song the library dropped has no row.
	expect(rows.map((r) => r.item.id)).toEqual(['i1', 'i2', 'i3', 'i4']);
	expect(rows.map((r) => r.view.place)).toEqual([1, 2, 3, 4]);
	expect(rows[0]!.view.song.tags).toEqual([]);
	expect(rows.map((r): string => r.view.song.tags[0]?.variant ?? 'none')).toEqual(['none', 'no', 'warn', 'info']);
	expect(rows[0]!.view.id).toBe('i1');
});

test('D-09 readyCount: items whose song isn’t cant (prep and held count); under 3 is few', () => {
	const songs = [song('a'), song('b', 'cant'), song('c', 'prep'), song('d', 'held')];
	const items = [item('i1', 'a', 0), item('i2', 'b', 1), item('i3', 'c', 2), item('i4', 'd', 3), item('x', 'zz', 4)];
	expect(readyOf(items, songs)).toBe(3);
	expect(fewReady({ readyCount: 3 })).toBe(false);
	expect(fewReady({ readyCount: 2 })).toBe(true);
	// After a remove, recomputed from what's left.
	expect(readyOf(applyOp(items, { op: 'remove', itemId: 'i1' }), songs)).toBe(2);
});

test('AR-22: a crate op shows at once in the order it will have (the playlist rule)', () => {
	const items = [item('i1', 'a', 0), item('i2', 'b', 1), item('i3', 'c', 2)];
	expect(applyOp(items, { op: 'move', itemId: 'i1', toIndex: 2 }).map((i) => i.id)).toEqual(['i2', 'i3', 'i1']);
	expect(applyOp(items, { op: 'remove', itemId: 'i2' }).map((i) => i.id)).toEqual(['i1', 'i3']);
	expect(applyOp(items, { op: 'add', songId: 'z' })).toBe(items);
});

test('C-13 §6: the name saves trimmed, 1–24 characters; empty, too long or unchanged sends nothing', () => {
	expect(nameToSave('  Big ones ', 'Belters')).toBe('Big ones');
	expect(nameToSave('   ', 'Belters')).toBeNull();
	expect(nameToSave('x'.repeat(25), 'Belters')).toBeNull();
	expect(nameToSave('x'.repeat(24), 'Belters')).toBe('x'.repeat(24));
	expect(nameToSave('Belters ', 'Belters')).toBeNull();
});
