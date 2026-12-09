// ENC-API-061 (03 D-21, TV-44): one TV screen's snapshot to the next as `tv.*` deltas, and the server-held notices a
// reload shows again with their remaining time.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoomSnapshot, TvDelta, TvSnapshot } from '$lib/contract/state';
import { diffTv } from '$lib/server/tv/tv-diff';
import { createTvNotices, TV_NOTICE_MS } from '$lib/server/tv/tv-notices';
import { buildTvSnapshot, type TvFacts } from '$lib/server/tv/tv-snapshot';
import { applyTvDelta } from '$lib/tv/tv-apply';
import { at } from '$test';

const room = (moment: string): RoomSnapshot =>
	JSON.parse(readFileSync(join(at('tests/fixtures/party'), `${moment}.json`), 'utf8')).snapshot as RoomSnapshot;
const facts = (over: Partial<TvFacts> = {}): TvFacts => ({
	now: Date.parse('2026-12-05T22:41:00Z'),
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: 'http://192.168.1.20:3000',
	typed: (o) => o,
	stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: `/media/${songId}.json` }),
	...over
});
const tv = (moment: string, over?: Partial<TvFacts>) => buildTvSnapshot(room(moment), facts(over));

/** What a TV holds after applying `d` to `prev`: the TV store's own `applyTvDelta` (ENC-TVF-001). */
function apply(prev: TvSnapshot, d: TvDelta[]): TvSnapshot {
	const s = structuredClone(prev);
	for (const x of d) applyTvDelta(s, x);
	return s;
}

describe('TV extras on the feed (D-48, ENC-TVX-005)', () => {
	test("the snapshot carries this screen's effective map, every extra off when none is given", () => {
		expect(tv('theo').extras).toEqual({});
		expect(tv('theo', { extras: { 'beat-visualizer': true } }).extras).toEqual({ 'beat-visualizer': true });
	});

	test('a change is one tv.extras delta with the whole map, and applying it gives the next screen', () => {
		const prev = tv('theo', { extras: { 'beat-visualizer': false, 'dense-cheers': false } });
		const next = tv('theo', { extras: { 'beat-visualizer': true, 'dense-cheers': false } });
		const d = diffTv(prev, next);
		expect(d).toEqual([{ type: 'tv.extras', extras: next.extras }]);
		expect(apply(prev, d)).toEqual(next);
		expect(diffTv(next, next)).toEqual([]);
	});
});

describe('diffTv (D-21)', () => {
	test('the same screen moves no delta', () => {
		expect(diffTv(tv('jo'), tv('jo'))).toEqual([]);
	});

	test('applying the deltas between any two moments gives the next screen', () => {
		const moments = ['doors', 'arrive', 'theo', 'jo', 'duet', 'late', 'finale', 'packed'];
		for (let i = 1; i < moments.length; i++) {
			const prev = tv(moments[i - 1]!);
			const next = tv(moments[i]!);
			expect(apply(prev, diffTv(prev, next)), `${moments[i - 1]} -> ${moments[i]}`).toEqual(next);
		}
	});

	test('tv.patch comes first, so the people a line names are there', () => {
		const prev = tv('jo');
		const next: TvSnapshot = {
			...prev,
			people: { ...prev.people, sNew: { firstName: 'Nia', slot: 3 } },
			scene: prev.scene === 'lobby' ? 'attract' : 'lobby'
		};
		expect(diffTv(prev, next).map((x) => x.type)).toEqual(['tv.patch', 'tv.scene']);
	});

	test('a TV look change reaches the TV as room.patch { settings } alone (D-44)', () => {
		const prev = tv('jo');
		const settings = { ...prev.room.settings, tvBehind: 'viz' as const };
		const next: TvSnapshot = { ...prev, room: { ...prev.room, settings } };
		expect(diffTv(prev, next)).toEqual([{ type: 'room.patch', patch: { settings } }]);
		expect(apply(prev, diffTv(prev, next))).toEqual(next);
	});

	test("D-06: a cheer reaches the TV as the phones' cheers delta, with its person named; none left drops the part", () => {
		// Someone who is in the room's list but nowhere else the TV looks (not here, not in line).
		const base = room('theo');
		const fan = { ...base.people[0]!, singerId: 'sFan', firstName: 'Fen', here: false };
		const r: RoomSnapshot = { ...base, people: [...base.people, fan], cheers: { people: 0, cheering: [], recent: [] } };
		if (!r.now) throw new Error('theo has a song on stage');
		expect(buildTvSnapshot(r, facts()).people[fan.singerId]).toBeUndefined();
		const by = { singerId: fan.singerId };
		const cheered: RoomSnapshot = {
			...r,
			cheers: { people: 1, cheering: [fan.firstName], recent: [{ kind: 'clap', by, at: '2026-12-05T22:40:59Z' }] }
		};
		const prev = buildTvSnapshot(r, facts());
		const next = buildTvSnapshot(cheered, facts());
		expect(next.cheers?.recent).toHaveLength(1);
		expect(next.people[fan.singerId]?.firstName).toBe(fan.firstName);
		expect(diffTv(prev, next).map((x) => x.type)).toEqual(['tv.patch', 'cheers']);
		expect(apply(prev, diffTv(prev, next))).toEqual(next);
		// The song ends: its cheers go, and so does the part.
		expect(diffTv(next, prev)).toContainEqual({ type: 'cheers', people: 0, cheering: [], recent: [] });
		expect(apply(next, diffTv(next, prev))).toEqual(prev);
		// Nothing on stage: no cheers part, whatever the room's feed holds.
		expect(buildTvSnapshot({ ...cheered, now: null }, facts()).cheers).toBeUndefined();
	});

	/** `jo`'s song `state`, at `sec` read `dt` seconds after the snapshot's own moment, under `headRev` if given. */
	function stageAt(state: 'playing' | 'paused', sec: number, dt = 0, headRev?: number): TvSnapshot {
		const s = tv('jo');
		if (!s.now) throw new Error('jo has someone singing');
		const positionAt = new Date(Date.parse(s.now.positionAt) + dt * 1000).toISOString();
		return { ...s, now: { ...s.now, state, positionSec: sec, positionAt, ...(headRev !== undefined && { headRev }) } };
	}

	test('the playhead playing on moves no tv.now', () => {
		expect(diffTv(stageAt('playing', 10), stageAt('playing', 19, 9))).toEqual([]);
		// Telemetry a little behind or ahead of the wall clock is still playing on.
		expect(diffTv(stageAt('playing', 10), stageAt('playing', 18.4, 9))).toEqual([]);
		expect(diffTv(stageAt('paused', 10), stageAt('paused', 10, 9))).toEqual([]);
	});

	test('#3168 review: a playhead no report moved (the TV gone mid-song) moves no tv.now', () => {
		expect(diffTv(stageAt('playing', 18.26), stageAt('playing', 18.26, 5))).toEqual([]);
	});

	test('#4052: a restart reaches a TV whose last snapshot was the song at 0 (it came after the start)', () => {
		// A restart writes the playhead, so its headRev moves, however equal the positions are.
		const [prev, next] = [stageAt('playing', 0, 0, 3), stageAt('playing', 0, 3, 7)];
		expect(diffTv(prev, next)).toEqual([{ type: 'tv.now', now: next.now }]);
	});

	test('#4052: the song playing on at 0 that no report has moved (the same headRev) moves no tv.now', () => {
		// Another change (a line.add) broadcasts the same playhead later, before the TV's first report.
		expect(diffTv(stageAt('playing', 0, 0, 3), stageAt('playing', 0, 0.44, 3))).toEqual([]);
		expect(diffTv(stageAt('playing', 0, 0, 3), stageAt('playing', 0, 3, 3))).toEqual([]);
		expect(diffTv(stageAt('paused', 0, 0, 3), stageAt('paused', 0, 3, 3))).toEqual([]);
	});

	test('#2154: a seek moves tv.now, paused or playing, and a restart to 0 does', () => {
		for (const [prev, next] of [
			[stageAt('paused', 0.15), stageAt('paused', 33.95, 2)],
			[stageAt('playing', 0.04), stageAt('playing', 30, 0.2)],
			[stageAt('playing', 40), stageAt('playing', 12, 1)],
			[stageAt('playing', 3), stageAt('playing', 0, 0.5)]
		] as const) {
			const d = diffTv(prev, next);
			expect(d).toEqual([{ type: 'tv.now', now: next.now }]);
			expect(apply(prev, d)).toEqual(next);
		}
	});
});

describe('server-held TV notices (D-21, R23)', () => {
	test('a TV reload mid-notice shows the same notice with its remaining time', () => {
		let now = Date.parse('2026-12-05T22:41:00Z');
		const notices = createTvNotices(() => now);
		notices.add({ key: 'notice.host', by: { singerId: 's1' }, at: new Date(now).toISOString() });
		const first = tv('jo', { notices: notices.live() });
		now += 2_000;
		const reloaded = tv('jo', { notices: notices.live() });
		expect(reloaded.notices).toEqual(first.notices);
		const n = reloaded.notices[0]!;
		expect(n.key).toBe('notice.host');
		expect(Date.parse(n.expiresAt) - Date.parse(n.at)).toBe(TV_NOTICE_MS);
		expect(Date.parse(n.expiresAt) - now, 'its remaining time').toBe(3_000);
		now += 3_000;
		expect(tv('jo', { notices: notices.live() }).notices).toEqual([]);
	});

	test('newest first, each with its own id', () => {
		let now = 0;
		const notices = createTvNotices(() => now);
		notices.add({ key: 'notice.host', by: { singerId: 's1' }, at: '' });
		now += 1_000;
		notices.add({ key: 'notice.lock', by: { singerId: 's1' }, what: 'skip', at: '' });
		const live = notices.live();
		expect(live.map((n) => n.key)).toEqual(['notice.lock', 'notice.host']);
		expect(new Set(live.map((n) => n.id)).size).toBe(2);
		expect(live[0]!.what).toBe('skip');
	});

	test('ENC-TVF-009: a notice keeps {b} (`name`), and its actor is in `people` so the TV can draw their chip', () => {
		const now = Date.parse('2026-12-05T22:41:00Z');
		// Someone in the room who is away and in no turn, so the TV shows them nowhere else.
		const r = room('jo');
		const quiet = { ...r.people[0]!, singerId: 's-quiet', firstName: 'Quinn', here: false };
		const withQuiet: RoomSnapshot = { ...r, people: [...r.people, quiet] };
		expect(buildTvSnapshot(withQuiet, facts()).people['s-quiet']).toBeUndefined();
		const notices = createTvNotices(() => now);
		notices.add({ key: 'notice.line', by: { singerId: 's-quiet' }, what: 'remove', name: 'Jo', at: '' });
		const withNotice = buildTvSnapshot(withQuiet, facts({ notices: notices.live() }));
		expect(withNotice.notices[0]).toMatchObject({ key: 'notice.line', what: 'remove', name: 'Jo' });
		expect(withNotice.people['s-quiet']).toEqual({ firstName: 'Quinn', slot: quiet.slot });
	});
});
