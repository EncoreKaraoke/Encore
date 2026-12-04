import { expect, test } from 'bun:test';
import type { PlaylistSummary } from '$lib/contract';
import { CACHE_KEY, forgetPlaylists, ownerOf, readCache, writeCache } from '$lib/client/playlists/cache';
import { t } from '$lib/copy';

// ENC-PL-112 (G-12 §7, §8, AR-04): the lists saved on this phone, only ever for their owner, and the copy.

const pl = (id: string): PlaylistSummary =>
	({ id, name: id, count: 2, readyCount: 2, updatedAt: '2026-12-04T00:00:00Z', preview: [] }) as PlaylistSummary;

function memory(): Storage {
	const m = new Map<string, string>();
	return {
		getItem: (k) => m.get(k) ?? null,
		setItem: (k, v) => void m.set(k, v),
		removeItem: (k) => void m.delete(k)
	} as Storage;
}

test('G-12 §7: the lists round-trip through the versioned phone cache for their owner', () => {
	const s = memory();
	expect(readCache(s, 'p-sam')).toBeNull();
	writeCache(s, 'p-sam', [pl('road'), pl('shower')]);
	expect(readCache(s, 'p-sam')?.map((p) => p.id)).toEqual(['road', 'shower']);
	expect(CACHE_KEY).toBe('enc.playlists.v1');
});

test('G-12 §7: someone else on the phone never sees the lists, and their copy is removed', () => {
	const s = memory();
	writeCache(s, 'p-sam', [pl('road')]);
	expect(readCache(s, 'p-bo')).toBeNull();
	expect(s.getItem(CACHE_KEY)).toBeNull();
	expect(readCache(s, 'p-sam')).toBeNull();
	// No one known yet: nothing is read or kept.
	writeCache(s, null, [pl('road')]);
	expect(s.getItem(CACHE_KEY)).toBeNull();
	writeCache(s, 'p-sam', [pl('road')]);
	expect(readCache(s, null)).toBeNull();
});

test("G-12 §7: I'm someone else, Sign out phones, Delete me or a removal: anyone else's copies go, the new guest's stay", () => {
	const m = new Map<string, string>();
	const s = {
		get length() {
			return m.size;
		},
		key: (i: number) => [...m.keys()][i] ?? null,
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k)
	} as Storage;
	writeCache(s, 'p-sam', [pl('road')]);
	s.setItem('enc.playlist.v1.road', JSON.stringify({ owner: 'p-sam', pl: {} }));
	s.setItem('enc.playlist.v1.mine', JSON.stringify({ owner: 'p-bo', pl: {} }));
	s.setItem('enc.playlist.pending.v1', JSON.stringify([{ owner: 'p-sam' }, { owner: 'p-bo', opId: 'b' }]));
	s.setItem('enc.playlist.v1.broken', '{not json');
	s.setItem('enc.other', 'kept');
	// Bo is on the phone now.
	forgetPlaylists(s, 'p-bo');
	expect(s.getItem(CACHE_KEY)).toBeNull();
	expect(s.getItem('enc.playlist.v1.road')).toBeNull();
	expect(s.getItem('enc.playlist.v1.broken')).toBeNull();
	expect(s.getItem('enc.playlist.v1.mine')).not.toBeNull();
	expect(JSON.parse(s.getItem('enc.playlist.pending.v1')!)).toEqual([{ owner: 'p-bo', opId: 'b' }]);
	// No one is (signed out, deleted, removed): everything goes; nothing else is touched.
	forgetPlaylists(s, null);
	expect([...m.keys()]).toEqual(['enc.other']);
	forgetPlaylists(undefined, null);
});

test('G-12 §7: the owner is the person when known, else the singer', () => {
	expect(ownerOf({ singerId: 's1', personId: 'p1' })).toBe('p1');
	expect(ownerOf({ singerId: 's1' })).toBe('s1');
	expect(ownerOf(null)).toBeNull();
});

test('G-12 §7: a broken, old-shape or foreign entry reads as none and is removed', () => {
	const s = memory();
	s.setItem(CACHE_KEY, '{not json');
	expect(readCache(s, 'p-sam')).toBeNull();
	expect(s.getItem(CACHE_KEY)).toBeNull();
	s.setItem(CACHE_KEY, JSON.stringify([pl('road')]));
	expect(readCache(s, 'p-sam')).toBeNull();
	s.setItem(CACHE_KEY, '{"owner":"p-sam","lists":3}');
	expect(readCache(s, 'p-sam')).toBeNull();
	expect(readCache(undefined, 'p-sam')).toBeNull();
});

test('G-12 §8: the line name and the footnotes', () => {
	expect(`Road trip, ${t.playlist.count(6)}`).toBe('Road trip, 6 songs');
	expect(t.playlist.count(1)).toBe('1 song');
	expect(t.playlist.list.kept).toBe('Kept with your account, so they last for next time.');
	expect(t.playlist.list.offline).toBe("Showing the lists saved on this phone. Changes wait until you're back.");
});
