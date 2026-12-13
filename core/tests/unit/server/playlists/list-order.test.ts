import { expect, test } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { Playlists } from '$lib/server/playlists/repository';

// G-12 (D-08): My playlists is newest first, and lists made in the same millisecond keep one order (the ULID).
test('My playlists: newest first; a tie in updatedAt goes by id, newest id first', () => {
	const repo = new Playlists(seedRows(migratedDb(), { participants: ['sam'] }));
	const owner = { singerId: 'sam', personId: null };
	const T = Date.parse('2026-12-05T22:00:00Z');
	const old = repo.create(owner, 'Old', T - 1_000);
	const made = ['A', 'B', 'C', 'D', 'E'].map((n) => repo.create(owner, n, T));
	const ids = repo.listFor(owner).map((p) => p.id);
	const tied = made.map((p) => p.id).sort((a, b) => (a < b ? 1 : -1));
	expect(ids).toEqual([...tied, old.id]);
	// The same order on every read.
	expect(repo.listFor(owner).map((p) => p.id)).toEqual(ids);
});
