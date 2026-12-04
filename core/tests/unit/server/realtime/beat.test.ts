// ENC-API-068 (03 D-26): `Now.beat` for phones and the TV. A song with onsets but no bpm gets one in 70–180, from the
// median inter-onset interval, stored in its song profile; `onsetsMs` never holds more than 64 entries.
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, foldBpm, normalizeSongProfile } from '$lib/contract/process/song-profile';
import type { Media, PlaybackState, QueueEntry } from '$lib/contract';
import {
	BEAT_REFRESH_MS,
	ONSET_WINDOW,
	StageBeat,
	beatOf,
	bpmFromOnsets,
	energyPerSecond,
	onsetsAfter
} from '$lib/server/realtime/beat';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';

/** Onsets every `gapMs` from 0 for `seconds`. */
const steady = (gapMs: number, seconds: number) =>
	Array.from({ length: Math.floor((seconds * 1000) / gapMs) }, (_, i) => i * gapMs);

test('D-26: a song with onsets but no bpm gets one in 70–180, folded by halving or doubling', () => {
	expect(bpmFromOnsets(steady(500, 30))).toBe(120);
	// 40 bpm and 300 bpm readings fold into the range.
	expect(bpmFromOnsets(steady(1500, 60))).toBe(80);
	expect(bpmFromOnsets(steady(200, 30))).toBe(150);
	for (const gap of [150, 260, 333, 410, 777, 1234, 2500]) {
		const bpm = bpmFromOnsets(steady(gap, 120))!;
		expect(bpm).toBeGreaterThanOrEqual(70);
		expect(bpm).toBeLessThanOrEqual(180);
	}
	// The median, so a few stray onsets don't move it.
	expect(bpmFromOnsets([...steady(500, 30), 10_250, 20_100].sort((a, b) => a - b))).toBe(120);
	expect(bpmFromOnsets([])).toBeNull();
	expect(bpmFromOnsets([1000])).toBeNull();
});

test('D-26: onsetsMs never holds more than 64 entries, from the start of the current minute', () => {
	const onsets = steady(250, 240);
	expect(onsets.length).toBeGreaterThan(ONSET_WINDOW);
	for (const at of [0, 30_000, 61_000, 179_999, 239_000]) {
		const w = onsetsAfter(onsets, at);
		expect(w.length).toBeLessThanOrEqual(ONSET_WINDOW);
		expect(w[0]).toBe(Math.floor(at / BEAT_REFRESH_MS) * BEAT_REFRESH_MS);
	}
	// Inside one minute the window is the same, so a broadcast there sends no new beat.
	expect(onsetsAfter(onsets, 61_000)).toEqual(onsetsAfter(onsets, 119_000));
	expect(onsetsAfter(onsets, 300_000)).toEqual([]);
});

test('D-26: energy goes out at 1 Hz, each second the mean of its bins', () => {
	expect(
		energyPerSecond({ binMs: 250, energy: [0, 100, 200, 100, 255, 255, 255, 255, 10], onsetsMs: [], palette: null })
	).toEqual([100, 255, 10]);
	expect(energyPerSecond({ binMs: 2000, energy: [40, 80], onsetsMs: [], palette: null })).toEqual([40, 40, 80, 80]);
});

test('the song profile keeps a worker tempo folded into range, and a profile with none has none', () => {
	expect(foldBpm(240)).toBe(120);
	expect(normalizeSongProfile({ ...EMPTY_SONG_PROFILE, bpm: 60 }).bpm).toBe(120);
	expect(normalizeSongProfile({ ...EMPTY_SONG_PROFILE, bpm: 'fast' })).not.toHaveProperty('bpm');
	expect(normalizeSongProfile({ ...EMPTY_SONG_PROFILE })).toEqual(EMPTY_SONG_PROFILE);
});

const visual = {
	binMs: 500,
	energy: Array.from({ length: 80 }, (_, i) => i * 3),
	onsetsMs: steady(400, 40),
	palette: null
};
const song = (bpm?: number | null): Media =>
	({ id: 'm1', songProfile: { ...EMPTY_SONG_PROFILE, ...(bpm !== undefined && { bpm }) } }) as Media;
const tick = () => new Promise((r) => setTimeout(r, 0));

test('StageBeat: core works the tempo out once, stores it in media.song_profile, and the beat is ready', async () => {
	const persisted: string[] = [];
	let ready = 0;
	const reads: string[] = [];
	const beat = new StageBeat({
		read: async (id) => (reads.push(id), visual),
		persist: (m) => persisted.push(m.id),
		ready: () => ready++
	});
	const m = song();
	expect(beat.of('m1', 0)).toBeUndefined();
	beat.load(m);
	beat.load(m);
	await tick();
	expect(reads).toEqual(['m1']);
	expect(ready).toBe(1);
	expect(m.songProfile?.bpm).toBe(150);
	expect(persisted).toEqual(['m1']);
	const b = beat.of('m1', 5)!;
	expect(b.bpm).toBe(150);
	expect(b.onsetsMs.length).toBe(ONSET_WINDOW);
	expect(b.energy).toHaveLength(40);
	// Another song's id is not this beat.
	expect(beat.of('m2', 5)).toBeUndefined();
});

test("StageBeat: a worker's tempo wins and nothing is written; a song with no record has no beat", async () => {
	const persisted: string[] = [];
	const beat = new StageBeat({ read: async () => visual, persist: (m) => persisted.push(m.id), ready: () => {} });
	beat.load(song(96));
	await tick();
	expect(beat.of('m1', 0)?.bpm).toBe(96);
	expect(persisted).toEqual([]);

	const none = new StageBeat({ read: async () => null, persist: () => {}, ready: () => {} });
	none.load(song());
	await tick();
	expect(none.loaded).toBe(false);
	expect(none.of('m1', 0)).toBeUndefined();
});

test('the snapshot carries it as now.beat once it is in, and leaves it out before', () => {
	const playing: PlaybackState = {
		currentEntryId: 'e1',
		positionSec: 65,
		isPlaying: true,
		keyShift: 0,
		background: null,
		guideLevel: null
	};
	const entry = { id: 'e1', mediaId: 'm1', singerId: 'ana', status: 'playing', addedAt: 0, rotationSeq: 0 };
	const sync: Sync = {
		type: 'queue:sync',
		rev: 1,
		entries: [entry as QueueEntry],
		singers: [],
		media: [],
		online: [],
		away: []
	};
	const facts = {
		roomId: 'r1',
		code: 'PINE42',
		viewer: undefined,
		tvStatus: 'none' as const,
		now: 0,
		cheers: EMPTY_CHEERS
	};
	expect(buildRoomSnapshot(sync, playing, facts).now).not.toHaveProperty('beat');
	const beat = beatOf(visual, 150, 65);
	const now = buildRoomSnapshot(sync, playing, {
		...facts,
		beat: (id, at) => (id === 'm1' && at === 65 ? beat : undefined)
	}).now!;
	expect(now.beat).toEqual(beat);
	expect(now.beat).toMatchObject({ bpm: 150, energy: energyPerSecond(visual) });
});
