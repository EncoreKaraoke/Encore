// The TV night pass's finale bugs (#5354, #5355, #5356): T-02's last song and who it names, T-12 over a song that
// finishes after End now, and a recap that names singers whose phone has gone. From the party.js moments.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoomSnapshot, TvLastSong } from '$lib/contract/state';
import { buildTvSnapshot, type TvFacts } from '$lib/server/tv/tv-snapshot';
import { at } from '$test';

const room = (moment: string): RoomSnapshot =>
	JSON.parse(readFileSync(join(at('tests/fixtures/party'), `${moment}.json`), 'utf8')).snapshot as RoomSnapshot;

const NOW = Date.parse('2026-12-05T23:30:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const facts = (over: Partial<TvFacts> = {}): TvFacts => ({
	now: NOW,
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: 'http://192.168.1.20:3000',
	typed: (o) => o,
	stage: () => ({ stemsUrl: '', lyricsUrl: '' }),
	...over
});

/** The room with End now `ago` ms before NOW, inside its Undo window. */
function ended(r: RoomSnapshot, ago: number): RoomSnapshot {
	const by = { singerId: 'alex' };
	return { ...r, room: { ...r.room, ended: { at: iso(NOW - ago), undoUntil: iso(NOW - ago + 60_000), by } } };
}

/** `late` with nobody here but Alex: everyone else's phone has gone (left, or idle past the grace). */
function gone(r: RoomSnapshot): RoomSnapshot {
	return { ...r, people: r.people.filter((p) => p.singerId === 'alex') };
}

test('#5354: T-02 says "Nice one" for the turn that just left the stage, its singer named though in no other row', () => {
	// Kai's phone is away: he is not among the newest here, on stage or in the line, so only the last song names him.
	const late = room('late');
	const r = { ...late, people: late.people.map((p) => (p.singerId === 'kai' ? { ...p, here: false, away: true } : p)) };
	const last: TvLastSong = {
		turnId: 'turn-kai',
		songId: r.songs[0]!.id,
		singer: { singerId: 'kai' },
		skipped: false,
		endedAt: iso(NOW - 5_000)
	};
	const tv = buildTvSnapshot(r, facts({ payload: { last } }));
	expect(tv.scene).toBe('lobby');
	// #6055: with its song, for Between's Nice one.
	const song = r.songs[0]!;
	expect(tv.scenePayload).toEqual({
		scene: 'lobby',
		last: { ...last, song: { title: song.title, artist: song.artist } }
	});
	expect(tv.people.kai).toMatchObject({ firstName: 'Kai' });
	expect(tv.ticker.find((x) => x.key === 'last')).toMatchObject({ songId: last.songId });
});

test('#5355: after End now, a song with under 30 s left keeps the stage up; T-12 starts when it ends', () => {
	const r = ended(room('finale'), 10_000);
	// The hub plays it on (`isPlaying`), as End now leaves a song with under 30 s left.
	const playing = buildTvSnapshot(r, facts({ scene: { ended: true, playing: true } }));
	expect(playing.scene).toBe('singing');
	// Paused by End now (any other song): the finale at once, its reel from End now.
	const paused = buildTvSnapshot(r, facts({ scene: { ended: true } }));
	expect(paused.scene).toBe('finale');
	expect(paused.scenePayload).toMatchObject({ reelStartedAt: iso(NOW - 10_000) });

	// The song ended 4 s ago, 6 s after End now: the reel starts then, so its cards begin at the first.
	const after = { ...r, now: null };
	const last: TvLastSong = {
		turnId: 'turn-sam-valerie',
		songId: 'valerie',
		singer: { singerId: 'sam' },
		skipped: false,
		endedAt: iso(NOW - 4_000)
	};
	const done = buildTvSnapshot(after, facts({ scene: { ended: true }, payload: { last } }));
	expect(done.scene).toBe('finale');
	expect(done.scenePayload).toMatchObject({ reelStartedAt: iso(NOW - 4_000) });
	// A last song from before End now leaves the reel at End now.
	const earlier = { ...last, endedAt: iso(NOW - 300_000) };
	const before = buildTvSnapshot(after, facts({ scene: { ended: true }, payload: { last: earlier } }));
	expect(before.scenePayload).toMatchObject({ reelStartedAt: iso(NOW - 10_000) });
});

test('#5356: the recap names a singer whose phone has gone, from tonight`s singers; Firsts with nobody named goes', () => {
	const r = gone(ended(room('late'), 10_000));
	const firsts = r.recap.firsts.map((p) => p.singerId);
	expect(firsts).toEqual(['ruth']);
	const singers: Record<string, { displayName: string; slot: 1 }> = { ruth: { displayName: 'Ruth Ellis', slot: 1 } };
	const tv = buildTvSnapshot(r, facts({ scene: { ended: true }, named: (id) => singers[id] }));
	expect(tv.scene).toBe('finale');
	expect(tv.people.ruth).toEqual({ firstName: 'Ruth', slot: 1 });
	expect(tv.scenePayload).toMatchObject({ cards: expect.arrayContaining(['firsts']) });

	// Nobody the TV can name: no Firsts card over an empty row, and the pips don't count one.
	const unnamed = buildTvSnapshot(r, facts({ scene: { ended: true } }));
	expect(unnamed.people.ruth).toBeUndefined();
	expect(unnamed.scenePayload.scene === 'finale' && unnamed.scenePayload.cards).not.toContain('firsts');
});
