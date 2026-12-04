// ENC-TVL-602: T-02's fixture states put every moment between songs: the lobby scene, "Nice one" for the song that
// just ended, an open duet, a held next song.
import { test, expect } from 'bun:test';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { buildFixture, parseFixtureRequest } from '$lib/server/dev/fixtures';
import { buildTvSnapshot } from '$lib/server/tv/tv-snapshot';

const NOW = Date.parse('2026-12-05T22:41:00Z');

function tvAt(q: Record<string, string>): TvSnapshot {
	const { at, state, ...overrides } = q;
	const req = parseFixtureRequest(at, state, overrides);
	if (!req.ok) throw new Error(JSON.stringify(req));
	const room = buildFixture(req.value, NOW);
	return buildTvSnapshot(room.snapshot as unknown as RoomSnapshot, {
		now: NOW,
		screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: (o) => o,
		stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: '' }),
		...(room.tv.last && { payload: { last: room.tv.last } })
	});
}

for (const at of ['jo', 'late', 'crowd3', 'crowd20'])
	test(`T-02 at ${at}: between songs, a box warning list, and the song on stage as "last"`, () => {
		const tv = tvAt({ at, state: 'T-02' });
		expect(tv.scene).toBe('lobby');
		expect(tv.now).toBeNull();
		expect(Array.isArray(tv.boxWarnings)).toBe(true);
		expect(tv.scenePayload.scene).toBe('lobby');
	});

test('T-02 at jo: Jo\'s song just ended normally, so "Nice one" has someone to name', () => {
	expect(tvAt({ at: 'jo', state: 'T-02' }).scenePayload).toMatchObject({ scene: 'lobby', last: { skipped: false } });
});

test('T-02/open asks anyone to sing the second waiting turn; T-02/held holds the next song', () => {
	expect(tvAt({ at: 'jo', state: 'T-02/open' }).line.turns.filter((t) => t.openDuet)).toHaveLength(1);
	expect(tvAt({ at: 'jo', state: 'T-02/held' }).line.turns[0]?.status).toBe('held');
});
