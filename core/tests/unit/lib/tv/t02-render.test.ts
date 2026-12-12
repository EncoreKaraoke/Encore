// ENC-TVL-602: T-02's fixture states put every moment between songs: the lobby scene, "Nice one" for the moment's last
// song, an open duet, a held next song.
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
	test(`T-02 at ${at}: between songs, nothing on stage, and a box warning list`, () => {
		const tv = tvAt({ at, state: 'T-02' });
		expect(tv.scene).toBe('lobby');
		expect(tv.now).toBeNull();
		expect(Array.isArray(tv.boxWarnings)).toBe(true);
		expect(tv.scenePayload.scene).toBe('lobby');
	});

test('T-02: "Nice one" names the moment\'s last song sung, as the prototype does (#2851): Theo at jo, Ruth at theo', () => {
	expect(tvAt({ at: 'jo', state: 'T-02' }).scenePayload).toMatchObject({
		scene: 'lobby',
		last: { singer: { singerId: 'theo' }, skipped: false }
	});
	expect(tvAt({ at: 'theo', state: 'T-02' }).scenePayload).toMatchObject({ last: { singer: { singerId: 'ruth' } } });
});

test('T-02/join adds nobody (#2852); T-02/empty leaves the line empty (#2853)', () => {
	expect(tvAt({ at: 'theo', state: 'T-02/join' }).here.count).toBe(tvAt({ at: 'theo', state: 'T-02' }).here.count);
	expect(tvAt({ at: 'theo', state: 'T-02/empty' }).line.turns).toHaveLength(0);
});

test('T-02/open asks anyone to sing the second waiting turn; T-02/held holds the hero and the one after', () => {
	expect(tvAt({ at: 'jo', state: 'T-02/open' }).line.turns.filter((t) => t.openDuet)).toHaveLength(1);
	// DL-BLD-173: the hero's song line and the Then card's first row each carry an On hold tag.
	const turns = tvAt({ at: 'jo', state: 'T-02/held' }).line.turns;
	expect(turns.slice(0, 2).map((t) => t.status)).toEqual(['held', 'held']);
});

test("T-02/surprise (#1463): the next turn's song is the stand-in, and the real one leaves the TV's list", () => {
	const req = parseFixtureRequest('crowd8', 'T-02/surprise', {});
	if (!req.ok) throw new Error(JSON.stringify(req));
	const { snapshot } = buildFixture(req.value, NOW) as unknown as { snapshot: { songs: { id: string }[] } };
	const ids = snapshot.songs.map((s) => s.id);
	expect(ids.some((id) => id.startsWith('surprise:'))).toBe(true);
	expect(ids).not.toContain('anything-love');
});
