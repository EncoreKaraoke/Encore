// The cache re-exports from a runes module: loaded without the Svelte compile, Bun keeps it raw for later files (#5791).
import '../party/svelte-module';
import { expect, test } from 'bun:test';
import type { PlaylistSummary } from '$lib/contract';
import { t } from '$lib/copy';

const {
	CACHE_KEY,
	OWNER_KEY,
	carryPending,
	dropFromCache,
	forgetPlaylists,
	keepAfterRemoval,
	keptAfterRemoval,
	offlineNow,
	ownerOf,
	phoneOwner,
	readCache,
	writeCache
} = await import('$lib/client/playlists/cache');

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

test("G-17 §7 (AR-22, #4959): a deleted list leaves its owner's phone copy at once, the rest kept", () => {
	const s = memory();
	writeCache(s, 'p-sam', [pl('road'), pl('shower')]);
	dropFromCache(s, 'p-sam', 'road');
	expect(readCache(s, 'p-sam')?.map((p) => p.id)).toEqual(['shower']);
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

test("G-12 §7: I'm someone else, Sign out phones or Delete me: anyone else's copies go, the new guest's stay", () => {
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
	// G-13's retired store of waiting edits keeps only Bo's, for the queue to carry over (#5315).
	expect(JSON.parse(s.getItem('enc.playlist.pending.v1')!)).toEqual([{ owner: 'p-bo', opId: 'b' }]);
	// And the phone now remembers it is Bo.
	expect(phoneOwner(null, s, true)).toBe('p-bo');
	// No one is (signed out, deleted): everything goes, the remembered owner too; nothing else is touched.
	forgetPlaylists(s, null);
	expect([...m.keys()]).toEqual(['enc.other']);
	expect(phoneOwner(null, s, true)).toBeNull();
	forgetPlaylists(undefined, null);
});

test('#5416 (DL-OWN-21): the removal marker outlasts a forget of everyone’s lists, until cleared', () => {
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
	expect(keptAfterRemoval(s)).toBe(false);
	keepAfterRemoval(s, true);
	writeCache(s, 'p-sam', [pl('road')]);
	forgetPlaylists(s, null);
	expect(s.getItem(CACHE_KEY)).toBeNull();
	expect(keptAfterRemoval(s)).toBe(true);
	keepAfterRemoval(s, false);
	expect(keptAfterRemoval(s)).toBe(false);
});

test("#5315: G-13's retired store of waiting edits is read once as queue writes, opIds and owners kept, then removed", () => {
	const m = new Map<string, string>();
	const s = {
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k)
	};
	const row = { opId: 'o1', owner: 'p-sam', playlistId: 'pl road', op: { op: 'remove', itemId: 'i1' } };
	m.set('enc.playlist.pending.v1', JSON.stringify([row, { opId: 'broken' }]));
	expect(carryPending(s)).toEqual([
		{
			opId: 'o1',
			owner: 'p-sam',
			method: 'PUT',
			path: '/api/me/playlists/pl%20road/items',
			body: { op: 'remove', itemId: 'i1' }
		}
	]);
	expect(m.has('enc.playlist.pending.v1')).toBe(false);
	// Once: nothing is left to carry.
	expect(carryPending(s)).toEqual([]);
});

test('G-12 §7: the owner is the person when known, else the singer', () => {
	expect(ownerOf({ singerId: 's1', personId: 'p1' })).toBe('p1');
	expect(ownerOf({ singerId: 's1' })).toBe('s1');
	expect(ownerOf(null)).toBeNull();
});

test('G-12 §7: before the first snapshot (a cold load offline) the phone is who it last knew; `me` wins once known', () => {
	const s = memory();
	expect(phoneOwner(null, s, true)).toBeNull();
	s.setItem(OWNER_KEY, JSON.stringify({ owner: 'p-sam' }));
	expect(phoneOwner(null, s, true)).toBe('p-sam');
	expect(phoneOwner({ singerId: 's-bo' }, s, true)).toBe('s-bo');
	// Online, a snapshot is on the way to say who this is: the last owner is not guessed at (#2645 review).
	expect(phoneOwner(null, s, false)).toBeNull();
	expect(phoneOwner({ singerId: 's-bo' }, s, false)).toBe('s-bo');
	// So Sam's saved lists still read offline, and nobody else's.
	writeCache(s, 'p-sam', [pl('road')]);
	expect(readCache(s, phoneOwner(null, s, true))?.map((p) => p.id)).toEqual(['road']);
	s.setItem(OWNER_KEY, '{not json');
	expect(phoneOwner(null, s, true)).toBeNull();
	expect(phoneOwner(null, undefined, true)).toBeNull();
	expect(offlineNow('offline')).toBe(true);
	expect(offlineNow('reconnecting')).toBe(true);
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
	expect(t.playlist.list.kept).toBe('Kept with your account');
	expect(t.line.offlineMine).toBe('Saved on this phone');
});
