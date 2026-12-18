// T-03 §5, §7, §12: what the singer intro says in each state, and the countdown's steps, from the TV snapshot alone;
// and the fixture's `T-03/*` states as the hub sends them. The screen itself is specs/tv/T-03.spec.ts.
import '../party/svelte-module';
import { describe, expect, test } from 'bun:test';
import type { PersonRef, RoomSnapshot, TvSnapshot, TvTurn } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import type { Moment, STATES } from '$lib/server/dev/fixture-registry';
import { buildTvSnapshot } from '$lib/server/tv/tv-snapshot';
import { countText, introLeft, introView, nextStep } from '$lib/tv/screens/intro';

// The server clock is a runes module (its offset is reactive).
const { createServerClock } = await import('$lib/tv/server-clock.svelte');

const ref = (singerId: string): PersonRef => ({ singerId });
const turn = (id: string, singer: string, partner?: string): TvTurn => ({
	id,
	singer: ref(singer),
	partner: partner ? ref(partner) : null,
	songId: `s-${id}`,
	place: 1,
	round: 1
});
const PEOPLE = Object.fromEntries(
	['jo', 'priya', 'mina', 'sam', 'bart', 'anne', 'alex', 'kai'].map((id, i) => [
		id,
		{ firstName: id === 'bart' ? 'Bartholomew' : id[0]!.toUpperCase() + id.slice(1), slot: ((i % 10) + 1) as 1 }
	])
);

function tv(o: {
	singer?: string;
	partner?: string;
	forRoom?: boolean;
	calling?: boolean;
	turns?: TvTurn[];
	more?: number;
	lastCall?: boolean;
	here?: string[];
	count?: number;
}): TvSnapshot {
	return {
		room: { lastCall: !!o.lastCall },
		people: PEOPLE,
		here: { count: o.count ?? (o.here ?? []).length, newest: (o.here ?? []).map(ref) },
		line: { turns: o.turns ?? [], more: o.more ?? 0 },
		now: {
			turnId: 'stage',
			singer: ref(o.singer ?? 'jo'),
			partner: o.partner ? ref(o.partner) : null,
			song: { title: 'Dancing Queen', artist: 'ABBA' },
			...(o.forRoom && { forRoom: true }),
			...(o.calling && { calling: true })
		}
	} as unknown as TvSnapshot;
}

describe('introView', () => {
	test('§5 Calling (#5161): "Calling" in place of "Now singing" or "Singing together"; the rest unchanged', () => {
		const solo = introView(tv({ calling: true, turns: [turn('t2', 'sam')] }));
		expect(solo).toMatchObject({ kind: 'solo', kicker: 'Calling', calling: true, a: 'Jo' });
		expect(solo.then.map((x) => x.id)).toEqual(['t2']);
		expect(introView(tv({ calling: true, partner: 'priya' }))).toMatchObject({ kicker: 'Calling', b: 'Priya' });
		expect(introView(tv({}))).toMatchObject({ kicker: 'Now singing', calling: false });
		expect(introView(tv({ calling: true, forRoom: true })).calling).toBe(false);
	});

	test('one singer: "Now singing", the name, the song, and the Then row in line order', () => {
		const v = introView(tv({ turns: [turn('t2', 'priya', 'mina'), turn('t3', 'sam')] }));
		expect(v).toMatchObject({ kind: 'solo', kicker: 'Now singing', a: 'Jo', b: '', last: false, thenMore: 0 });
		expect(v.song).toEqual({ title: 'Dancing Queen', artist: 'ABBA' });
		expect(v.then.map((x) => x.id)).toEqual(['t2', 't3']);
	});

	test('a duet: "Singing together", both names, and no Then turn with either of them in it (R4C-19)', () => {
		const v = introView(
			tv({
				singer: 'bart',
				partner: 'anne',
				turns: [turn('t2', 'priya', 'mina'), turn('t3', 'alex', 'anne'), turn('t4', 'sam'), turn('t5', 'bart')]
			})
		);
		expect(v).toMatchObject({ kind: 'duet', kicker: 'Singing together', a: 'Bartholomew', b: 'Anne' });
		expect(v.then.map((x) => x.id)).toEqual(['t2', 't4']);
	});

	test('at most 3 Then chips; the rest and the server\'s "more" are "+ n more" (§12: 200 in the line)', () => {
		const turns = ['priya', 'mina', 'sam', 'kai', 'alex', 'anne'].map((s, i) => turn(`t${i}`, s));
		const v = introView(tv({ turns, more: 194 }));
		expect(v.then).toHaveLength(3);
		expect(v.thenMore).toBe(3 + 194);
	});

	test('the room song: "Everyone\'s up!", the 7 newest here, newest first (#5003), no dot or Then', () => {
		// `here` is the snapshot's newest first: jo joined last, so jo is never the one left out.
		const here = ['jo', 'priya', 'mina', 'sam', 'bart', 'anne', 'alex', 'kai'];
		const v = introView(tv({ forRoom: true, here, count: 50, turns: [turn('t2', 'sam')] }));
		expect(v).toMatchObject({ kind: 'room', kicker: 'Now singing', a: "Everyone's up!", b: '' });
		expect(v.room.map((p) => p.singerId)).toEqual(['jo', 'priya', 'mina', 'sam', 'bart', 'anne', 'alex']);
		expect(v.then).toEqual([]);
	});

	test('the last song: last call with nothing after it, so the plate and no Then row', () => {
		expect(introView(tv({ lastCall: true })).last).toBe(true);
		const more = introView(tv({ lastCall: true, turns: [turn('t2', 'sam')] }));
		expect(more.last).toBe(false);
		expect(more.then).toHaveLength(1);
		expect(introView(tv({})).last).toBe(false);
	});
});

describe('the countdown (§7, AT-04)', () => {
	test('5, 4, 3, 2, 1 at each whole second before the end, then "Here we go"', () => {
		const end = 10_000;
		const seen: string[] = [];
		for (let now = 5_000; now <= end; now = nextStep(end, now)) {
			seen.push(countText(introLeft(end, now)));
			if (introLeft(end, now) === 0) break;
		}
		expect(seen).toEqual([
			'Starting in 5',
			'Starting in 4',
			'Starting in 3',
			'Starting in 2',
			'Starting in 1',
			'Here we go'
		]);
	});

	test('mid-second it rounds up and steps at the next whole second; past the end it holds "Here we go"', () => {
		expect(introLeft(10_000, 6_400)).toBe(4);
		expect(nextStep(10_000, 6_400)).toBe(7_000);
		expect(introLeft(10_000, 12_000)).toBe(0);
		expect(countText(0)).toBe('Here we go');
	});

	test("on core's clock: with no pong yet the TV's own; a TV 3 s behind core counts 3 s further on", () => {
		const end = 10_000;
		// The page's clock reads 5 s throughout.
		const clock = createServerClock({ now: () => 5_000, setTimeout: () => 0, clearTimeout: () => {} });
		expect(introLeft(end, clock.now())).toBe(5);
		// A pong with no round trip: core's wall clock reads 8 s, so the offset is +3 s.
		clock.pong(5_000, 8_000);
		expect(introLeft(end, clock.now())).toBe(2);
		// A TV 2 s ahead of core (a better sample) counts 2 s more than its own clock would.
		const ahead = createServerClock({ now: () => 5_000, setTimeout: () => 0, clearTimeout: () => {} });
		ahead.pong(5_000, 3_000);
		expect(introLeft(end, ahead.now())).toBe(7);
	});
});

const NOW = Date.parse('2026-12-05T21:00:00Z');
/** A fixture moment and state, as the hub sends it to a TV (#2587). */
function tvAt(at: Moment, state: keyof typeof STATES): TvSnapshot {
	const f = buildFixture({ at, states: [state], overrides: {} }, NOW);
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now: NOW,
		screen: { id: 'tv', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: () => ({ stemsUrl: '', lyricsUrl: '' }),
		scene: { introEndsAt: f.tv.introEndsAt ?? null }
	});
}

describe("the fixture's T-03 states (§2)", () => {
	test('`T-03` at theo: Jo in her 5 s intro, then Priya & Mina, Sam', () => {
		const s = tvAt('theo', 'T-03');
		expect(s.scene).toBe('intro');
		expect(s.scenePayload).toEqual({
			scene: 'intro',
			introEndsAt: new Date(NOW + 5_000).toISOString()
		});
		const v = introView(s);
		expect(v).toMatchObject({ kind: 'solo', a: 'Jo' });
		expect(v.song?.title).toBe('Dancing Queen');
		expect(v.then.map((x) => s.people[x.singer.singerId]?.firstName)).toEqual(['Priya', 'Sam', 'Kai']);
	});

	test('`T-03/duet`: Priya & Mina at theo; Bartholomew & Anne-Marie at crowd8, with neither in the Then row', () => {
		expect(introView(tvAt('theo', 'T-03/duet'))).toMatchObject({ kind: 'duet', a: 'Priya', b: 'Mina' });
		const s = tvAt('crowd8', 'T-03/duet');
		const v = introView(s);
		expect(v).toMatchObject({ kind: 'duet', a: 'Bartholomew', b: 'Anne-Marie' });
		const named = v.then.flatMap((x) => [x.singer.singerId, x.partner?.singerId]);
		expect(named).not.toContain('bart');
		expect(named).not.toContain('anne');
		// #2875: the turns after them are there, Priya & Mina first, as the prototype's Then row has them. The screen
		// folds the row at 1.0 only because the two-line sign leaves it no room (EncoreUI-Assets#15).
		expect(v.then.map((x) => x.id)).toEqual(['turn-priya-shallow', 'turn-sam-valerie', 'turn-jo-dancing-queen']);
	});

	test("`T-03/room` is a room song; `T-03/last` at late is Sam's, the last song of the night", () => {
		expect(introView(tvAt('theo', 'T-03/room')).kind).toBe('room');
		const last = tvAt('late', 'T-03/last');
		expect(last.scene).toBe('intro');
		expect(introView(last)).toMatchObject({ kind: 'solo', a: 'Sam', last: true, then: [] });
	});

	test('`T-03/calling` (#5161): T-03 at its 5 s count, Jo called', () => {
		const s = tvAt('theo', 'T-03/calling');
		expect(s.scene).toBe('intro');
		expect(s.now?.calling).toBe(true);
		expect(introView(s)).toMatchObject({ kind: 'solo', a: 'Jo', kicker: 'Calling', calling: true });
		expect(tvAt('theo', 'T-03').now?.calling).toBeUndefined();
	});
});
