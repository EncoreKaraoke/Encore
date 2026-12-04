import { expect, test } from 'bun:test';
import type { PlaylistSummary } from '$lib/contract';
import { CACHE_KEY, readCache, writeCache } from '$lib/client/playlists/cache';
import { t } from '$lib/copy';

// ENC-PL-112 (G-12 §7, §8, AR-04): the lists saved on this phone, and the copy.

const pl = (id: string): PlaylistSummary =>
	({ id, name: id, count: 2, readyCount: 2, updatedAt: '2026-12-04T00:00:00Z', preview: [] }) as PlaylistSummary;

function memory(): Storage {
	const m = new Map<string, string>();
	return {
		getItem: (k) => m.get(k) ?? null,
		setItem: (k, v) => void m.set(k, v)
	} as Storage;
}

test('G-12 §7: the lists round-trip through the versioned phone cache', () => {
	const s = memory();
	expect(readCache(s)).toBeNull();
	writeCache(s, [pl('road'), pl('shower')]);
	expect(readCache(s)?.map((p) => p.id)).toEqual(['road', 'shower']);
	expect(CACHE_KEY).toBe('enc.playlists.v1');
});

test('G-12 §7: a broken or foreign cache entry reads as none', () => {
	const s = memory();
	s.setItem(CACHE_KEY, '{not json');
	expect(readCache(s)).toBeNull();
	s.setItem(CACHE_KEY, '{"a":1}');
	expect(readCache(s)).toBeNull();
	expect(readCache(undefined)).toBeNull();
});

test('G-12 §8: the line name and the footnotes', () => {
	expect(`Road trip, ${t.playlist.count(6)}`).toBe('Road trip, 6 songs');
	expect(t.playlist.count(1)).toBe('1 song');
	expect(t.playlist.list.kept).toBe('Kept with your account, so they last for next time.');
	expect(t.playlist.list.offline).toBe("Showing the lists saved on this phone. Changes wait until you're back.");
});
