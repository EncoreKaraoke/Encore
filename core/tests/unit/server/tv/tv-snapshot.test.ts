// ENC-API-060 (03 D-21, TV-44, R4C-19, #1791): the TvSnapshot at every party.js moment, from the FND-004 fixtures.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract/state';
import { qrShape } from '$lib/components/enc/qr/qr';
import { buildTvSnapshot, stageMediaOf, TV_LINE, type TvFacts } from '$lib/server/tv/tv-snapshot';
import { typedOrigin } from '$lib/server/public-origin';
import { at } from '$test';

const DIR = at('tests/fixtures/party');
const MOMENTS = [
	'doors',
	'arrive',
	'theo',
	'jo',
	'duet',
	'late',
	'finale',
	'packed',
	'crowd3',
	'crowd8',
	'crowd13',
	'crowd20'
];
const room = (moment: string): RoomSnapshot =>
	JSON.parse(readFileSync(join(DIR, `${moment}.json`), 'utf8')).snapshot as RoomSnapshot;

const IP = 'http://192.168.1.20:3000';
const facts = (over: Partial<TvFacts> = {}): TvFacts => ({
	now: Date.parse('2026-12-05T22:41:00Z'),
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: IP,
	typed: (o) => o,
	stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: `/media/${songId}.json` }),
	...over
});

// D-21's TvSnapshot, field for field: a reload rebuilds every screen from these alone (TV-44).
const FIELDS = [
	'boxWarnings',
	'extras',
	'here',
	'ideas',
	'line',
	'nextUp',
	'notices',
	'now',
	'people',
	'room',
	'scene',
	'scenePayload',
	'screen',
	'songs',
	'ticker',
	'timings'
];

describe('TvSnapshot at every party.js moment', () => {
	test.each(MOMENTS)('%s: nextUp never names a turn whose singer is singing now (R4C-19)', (moment) => {
		const r = room(moment);
		const tv = buildTvSnapshot(r, facts());
		const onStage = new Set(r.now ? [r.now.singer.singerId, r.now.partner?.singerId] : []);
		if (tv.nextUp) {
			expect(onStage.has(tv.nextUp.singer.singerId)).toBe(false);
			if (tv.nextUp.partner) expect(onStage.has(tv.nextUp.partner.singerId)).toBe(false);
			expect(tv.nextUp.id).not.toBe(r.now?.turnId);
		}
	});

	test.each(MOMENTS)('%s: the line is the first 6 waiting turns plus how many more', (moment) => {
		const r = room(moment);
		const tv = buildTvSnapshot(r, facts());
		const waiting = r.turns.filter((t) => t.id !== r.now?.turnId && t.place !== null);
		expect(tv.line.turns.length).toBe(Math.min(TV_LINE, waiting.length));
		expect(tv.line.turns.length + tv.line.more).toBe(waiting.length);
		expect(tv.line.turns.map((t) => t.place)).toEqual([...tv.line.turns.map((t) => t.place)].sort((a, b) => a! - b!));
	});

	test.each(MOMENTS)('%s: a reload rebuilds every screen from the snapshot alone (TV-44)', (moment) => {
		const tv = buildTvSnapshot(room(moment), facts());
		const req = Object.keys(tv).filter((k) => k !== 'recap' && k !== 'featuredCrate' && k !== 'making');
		expect(req.sort()).toEqual(FIELDS);
		// Plain data: what goes over the wire is what the TV rebuilds from, with nothing left behind.
		expect(JSON.parse(JSON.stringify(tv))).toEqual(tv);
		expect(buildTvSnapshot(room(moment), facts())).toEqual(tv);
		// Every person the snapshot names is in `people`, so no screen has to look a name up elsewhere.
		const named = [
			...tv.here.newest,
			...(tv.here.host ? [tv.here.host.by] : []),
			...tv.line.turns.flatMap((t) => [t.singer, t.partner]),
			...(tv.nextUp ? [tv.nextUp.singer, tv.nextUp.partner] : []),
			...(tv.now ? [tv.now.singer, tv.now.partner] : [])
		].filter((p): p is { singerId: string } => !!p);
		for (const p of named) expect(tv.people[p.singerId], p.singerId).toBeDefined();
		// Every song the stage, next up and the line name, once each and nothing else (the D-21 gap, ENC-TVC-613).
		const songIds = [tv.now?.songId, tv.nextUp?.songId, ...tv.line.turns.map((t) => t.songId)];
		expect(tv.songs.map((s) => s.id)).toEqual([...new Set(songIds.filter((id): id is string => !!id))]);
		expect(tv.here.count).toBe(room(moment).people.filter((p) => p.here).length);
		expect(tv.here.newest.length).toBeLessThanOrEqual(8);
	});

	test('the stage carries what the TV plays: the stems, the guide mix when there is one, the lyrics', () => {
		const tv = buildTvSnapshot(room('theo'), facts());
		expect(tv.now?.audio.stemsUrl).toBe('/media/mr-brightside.flac');
		// D-47: the lyrics are the turn's (each line's duet part is this turn's), not the song file's.
		expect(tv.now?.lyricsUrl).toBe(`/api/tv/turns/${tv.now!.turnId}/lyrics`);
		// The song on stage is in `songs` (T-09, T-13); absent when the room's list lacks it.
		const r = room('theo');
		const song = r.songs.find((s) => s.id === r.now!.songId)!;
		expect(tv.songs.find((s) => s.id === tv.now!.songId)).toEqual(song);
		expect(buildTvSnapshot({ ...r, songs: [] }, facts()).songs).toEqual([]);
		expect(buildTvSnapshot(room('late'), facts()).now).toBeNull();
		const m = { stemStatus: 'ready', instrumentalRef: 'a/inst.flac', guideMixRef: 'a/mix.flac', lyricsRef: 'a/l.json' };
		expect(stageMediaOf(m as never)).toEqual({
			stemsUrl: '/media/a/inst.flac',
			guideUrl: '/media/a/mix.flac',
			lyricsUrl: '/media/a/l.json'
		});
		expect(stageMediaOf(undefined)).toEqual({ stemsUrl: '', lyricsUrl: '' });
	});

	test('the scene is the server`s, from the room the snapshot is built from', () => {
		expect(buildTvSnapshot(room('theo'), facts()).scene).toBe('singing');
		expect(buildTvSnapshot(room('late'), facts()).scene).toBe('lobby');
		// Doors is before the host starts the night (DL-BLD-52).
		expect(buildTvSnapshot(room('doors'), facts()).scene).toBe('attract');
		const ended = buildTvSnapshot(room('finale'), facts({ scene: { ended: true } }));
		expect(ended.scene).toBe('finale');
		expect(ended.recap).toEqual(room('finale').recap);
		expect(buildTvSnapshot(room('theo'), facts()).recap).toBeUndefined();
	});
});

describe('nextUp when the only turns left are someone on stage (R4C-19)', () => {
	test('nobody is named rather than the singer on stage', () => {
		const r = room('duet');
		const priya = r.turns[0]!;
		const r2: RoomSnapshot = { ...r, turns: [{ ...priya, singer: r.now!.singer, partner: null, songId: 'valerie' }] };
		const tv = buildTvSnapshot(r2, facts());
		expect(tv.line.turns.length).toBe(1);
		expect(tv.nextUp).toBeNull();
	});
});

describe('the join address (#1791, DL-BLD-34)', () => {
	test('a room with no code joins at `/`, as the old /tv page does, not `/?room=`', () => {
		const r = room('theo');
		const tv = buildTvSnapshot({ ...r, room: { ...r.room, code: '' } }, facts());
		expect(tv.room.joinUrl).toBe(`${IP}/`);
	});
	test('the QR always carries the IP; the typed address is the mDNS name once it is claimed', () => {
		const named = buildTvSnapshot(room('theo'), facts({ typed: () => 'http://encore.local:3000' }));
		expect(named.room.joinUrl).toBe(`${IP}/?room=${encodeURIComponent(room('theo').room.code)}`);
		expect(named.room.address).toBe('http://encore.local:3000');
		const tv: TvSnapshot = buildTvSnapshot(room('theo'), facts());
		expect(tv.room.address).toBe(IP);
		expect(tv.room.joinUrl).toBe(named.room.joinUrl);
	});
	test('with no mDNS name claimed, the typed address is the IP (typedOrigin)', () => {
		expect(buildTvSnapshot(room('theo'), facts({ typed: typedOrigin })).room.address).toBe(IP);
	});
	test('the QR is one <svg> with one <path>, and it encodes the join URL', () => {
		const tv = buildTvSnapshot(room('theo'), facts());
		expect(tv.room.qrSvg.match(/<svg/g)?.length).toBe(1);
		expect(tv.room.qrSvg.match(/<path/g)?.length).toBe(1);
		expect(tv.room.qrSvg).toContain(`d="${qrShape(tv.room.joinUrl).d}"`);
	});
});

describe('T-05: the making card (D-47 TvMaking)', () => {
	// Priya and Mina's duet, its song still being made.
	const making = (): RoomSnapshot => {
		const r = room('duet');
		const id = r.now!.songId;
		return { ...r, songs: r.songs.map((s) => (s.id === id ? { ...s, state: 'prep' as const } : s)) };
	};
	const steps = [{ job: 'stems' as const, name: 'Taking out the vocals', state: 'working' as const }];

	test('carries the song, both singers, the steps and the typical time, read only while making', () => {
		const r = making();
		const song = r.songs.find((s) => s.id === r.now!.songId)!;
		let reads = 0;
		const tv = buildTvSnapshot(r, facts({ making: () => (reads++, { steps, usuallyMin: 2.2 }) }));
		expect(tv.scene).toBe('making');
		const m = tv.scenePayload.scene === 'making' ? tv.scenePayload.making : null;
		expect(m).toEqual({
			songId: song.id,
			title: song.title,
			artist: song.artist,
			for: { singerId: 'priya' },
			partner: { singerId: 'mina' },
			pct: 0,
			steps,
			usuallyMin: 2.2
		});
		expect(tv.making).toEqual(m!);
		expect(reads).toBe(1);
		// A song on stage that is ready never reads the jobs.
		buildTvSnapshot(room('duet'), facts({ making: () => (reads++, { steps }) }));
		expect(reads).toBe(1);
	});

	test('nothing on stage: the first turn in line while it is made, then 3 s of its failure, then the lobby', () => {
		// Theo's room between songs, the first waiting song still being made.
		const between = (state: 'prep' | 'cant'): RoomSnapshot => {
			const r = { ...room('theo'), now: null };
			const front = r.turns.filter((t) => t.place !== null).sort((a, b) => a.place! - b.place!)[0]!;
			return { ...r, songs: r.songs.map((s) => (s.id === front.songId ? { ...s, state } : s)) };
		};
		const r = between('prep');
		const tv = buildTvSnapshot(r, facts({ making: () => ({ steps }) }));
		expect(tv.scene).toBe('making');
		expect(tv.making?.for).toEqual(tv.line.turns[0]!.singer);
		const now = facts().now;
		const failed = [{ job: 'stems' as const, name: '', state: 'failed' as const }];
		const at = (ago: number) =>
			buildTvSnapshot(between('cant'), facts({ making: () => ({ steps: failed, failedAt: now - ago }) })).scene;
		expect(at(2_999)).toBe('making');
		expect(at(3_000)).toBe('lobby');
		// Without the jobs (no `making` fact) the lobby, as before.
		expect(buildTvSnapshot(r, facts()).scene).toBe('lobby');
	});
});
