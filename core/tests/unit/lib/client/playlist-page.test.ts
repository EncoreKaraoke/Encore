import { expect, test } from 'bun:test';
import type { Playlist, PlaylistItem, Song } from '$lib/contract';
import { applyOp, readList, readPending, rowsOf, tagOf, writeList, writePending } from '$lib/client/playlists/playlist';
import { signColourOf } from '$lib/contract';
import { t } from '$lib/copy';

// ENC-PL-113 (G-13 §5, §7): the rows, their one tag, the ops as the phone shows them, and what the phone keeps.

const song = (id: string, state: Song['state'] = 'ready'): Song => ({
	id,
	title: id,
	artist: 'A',
	durationSec: 200,
	state,
	duet: false,
	hasGuide: false,
	signColour: 'pink'
});
const item = (id: string, state: Song['state'] = 'ready', gone?: PlaylistItem['gone']): PlaylistItem => ({
	id: `i-${id}`,
	songId: id,
	addedAt: '2026-12-04T00:00:00Z',
	state,
	...(gone ? { gone } : {})
});
const road = (): Playlist =>
	({
		id: 'road',
		name: 'Road trip',
		count: 4,
		readyCount: 3,
		updatedAt: '2026-12-04T00:00:00Z',
		preview: [],
		items: [
			item('africa'),
			item('wonderwall'),
			item('bohemian', 'cant'),
			item('old', 'ready', { title: 'Old', artist: 'B' })
		],
		songs: [song('africa'), song('wonderwall'), song('bohemian', 'cant')]
	}) as Playlist;

function memory(): Storage {
	const m = new Map<string, string>();
	return {
		getItem: (k) => m.get(k) ?? null,
		setItem: (k, v) => void m.set(k, v),
		removeItem: (k) => void m.delete(k)
	} as Storage;
}

test('G-13 §5: one tag a row, can’t-make beating in-your-songs, then prep and held', () => {
	expect(tagOf('cant', true)?.label).toBe("Can't make tonight");
	expect(tagOf('cant', true)?.icon).toBe('alert');
	expect(tagOf('ready', true)).toEqual({ label: 'In your songs', variant: 'ok', icon: 'check' });
	expect(tagOf('prep', false)?.variant).toBe('warn');
	expect(tagOf('held', false)).toEqual({ label: 'On hold', variant: 'info', icon: 'pause' });
	expect(tagOf('ready', false)).toBeNull();
});

test('#3964: a row wears its song’s own colour wherever it sits; a gone song wears its id’s', () => {
	const list = road();
	list.songs = [
		{ ...song('africa'), signColour: 'lilac' },
		{ ...song('wonderwall'), signColour: 'orange' },
		song('bohemian', 'cant')
	];
	const colours = (p: Playlist) =>
		Object.fromEntries(rowsOf(p, new Set()).map((r) => [r.item.songId, r.view.song.signColour]));
	const before = colours(list);
	expect(before).toEqual({ africa: 'lilac', wonderwall: 'orange', bohemian: 'pink', old: signColourOf('old') });
	// Reordered, every row keeps its colour.
	expect(colours({ ...list, items: [...list.items].reverse() })).toEqual(before);
});

test('G-13 §7: rows keyed by item, in your songs from your picks, a song gone from the library kept by name', () => {
	const rows = rowsOf(road(), new Set(['wonderwall']));
	expect(rows.map((r) => r.view.id)).toEqual(['i-africa', 'i-wonderwall', 'i-bohemian', 'i-old']);
	expect(rows[1]!.inSongs).toBe(true);
	expect(rows[1]!.view.song.tags[0]?.label).toBe('In your songs');
	expect(rows[2]!.view.song.tags[0]?.variant).toBe('no');
	expect(rows[3]).toMatchObject({
		gone: true,
		inSongs: false,
		view: { song: { title: 'Old', artist: 'B', tags: [] } }
	});
});

test('G-13 §7: move and remove as the phone shows them before the server answers', () => {
	const ids = (items: PlaylistItem[]) => items.map((i) => i.songId);
	const items = road().items;
	expect(ids(applyOp(items, { op: 'move', itemId: 'i-africa', toIndex: 2 }))).toEqual([
		'wonderwall',
		'bohemian',
		'africa',
		'old'
	]);
	expect(ids(applyOp(items, { op: 'move', itemId: 'i-old', toIndex: 99 }))).toEqual(ids(items));
	expect(ids(applyOp(items, { op: 'remove', itemId: 'i-wonderwall' }))).toEqual(['africa', 'bohemian', 'old']);
	expect(applyOp(items, { op: 'undo', undo: 'x' })).toBe(items);
});

test('G-13 §7: the phone keeps each list and the offline edits in order; a broken entry reads as none', () => {
	const s = memory();
	writeList(s, 'p-sam', 'road', road());
	expect(readList(s, 'p-sam', 'road')?.name).toBe('Road trip');
	writeList(s, 'p-sam', 'road', null);
	expect(readList(s, 'p-sam', 'road')).toBeNull();
	writePending(s, [
		{ opId: 'a', owner: 'p-sam', playlistId: 'road', op: { op: 'remove', itemId: 'i-africa' } },
		{ opId: 'b', owner: 'p-sam', playlistId: 'road', op: { op: 'move', itemId: 'i-old', toIndex: 0 } }
	]);
	expect(readPending(s, 'p-sam').map((p) => p.opId)).toEqual(['a', 'b']);
	writePending(s, []);
	expect(s.getItem('enc.playlist.pending.v1')).toBeNull();
	s.setItem('enc.playlist.v1.road', '{"items":3}');
	expect(readList(s, 'p-sam', 'road')).toBeNull();
	expect(readPending(undefined, 'p-sam')).toEqual([]);
});

test('G-13 §7 (#2579 review): someone else on the phone never sees a list or its waiting edits, and they are removed', () => {
	const s = memory();
	writeList(s, 'p-sam', 'road', road());
	expect(readList(s, 'p-bo', 'road')).toBeNull();
	expect(s.getItem('enc.playlist.v1.road')).toBeNull();
	writeList(s, null, 'road', road());
	expect(s.getItem('enc.playlist.v1.road')).toBeNull();
	writePending(s, [
		{ opId: 'a', owner: 'p-sam', playlistId: 'road', op: { op: 'remove', itemId: 'i-africa' } },
		{ opId: 'b', owner: 'p-bo', playlistId: 'mine', op: { op: 'remove', itemId: 'i-x' } }
	]);
	// Opened before the phone knows who it is: nothing read, and nothing waiting is removed (#2591 review).
	expect(readPending(s, null)).toEqual([]);
	expect(JSON.parse(s.getItem('enc.playlist.pending.v1')!).map((p: { opId: string }) => p.opId)).toEqual(['a', 'b']);
	expect(readPending(s, 'p-bo').map((p) => p.opId)).toEqual(['b']);
	expect(readPending(s, 'p-sam')).toEqual([]);
	expect(readPending(s, null)).toEqual([]);
	expect(s.getItem('enc.playlist.pending.v1')).toBeNull();
});

test('G-13 §8: the copy', () => {
	expect(t.playlist.count(6)).toBe('6 songs');
	expect(t.playlist.page.whoSees).toBe('Only you see this list.');
	expect(t.playlist.toast.removed('Wonderwall', 'Road trip')).toBe('Removed Wonderwall from Road trip');
	expect(t.playlist.toast.moved('Africa')).toBe('Moved Africa.');
	expect(t.line.offlineMine).toBe('Saved on this phone');
});
