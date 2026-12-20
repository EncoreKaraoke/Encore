// T-04 (#2876): the fixture door's other prototype frames, the room each state draws. The page half is the parity
// run's T-04 pairs (tests/parity/pairs.spec.ts).
import { expect, test } from 'bun:test';
import type { RoomSettings } from '$lib/contract/settings';
import { buildFixture } from '$lib/server/dev/fixtures';
import { fixtureLyricDoc } from '$lib/server/dev/fixture-tv-states';
import { gapsOf, spansOf } from '$lib/lyric-gaps';
import type { Moment, STATES } from '$lib/server/dev/fixture-registry';

const NOW = Date.parse('2026-12-05T21:00:00Z');
const room = (at: Moment, state: keyof typeof STATES) => buildFixture({ at, states: [state], overrides: {} }, NOW);

test('`T-04/duet` at a solo is the duet moment: Priya & Mina on stage', () => {
	const { snapshot: s } = room('theo', 'T-04/duet');
	expect([s.now?.singer.singerId, s.now?.partner?.singerId, s.now?.songId]).toEqual(['priya', 'mina', 'shallow']);
});

test('`T-04/duet` at a crowd: Bartholomew sings his song with Anne-Marie, and it leaves the line', () => {
	const { snapshot: s } = room('crowd8', 'T-04/duet');
	expect([s.now?.singer.singerId, s.now?.partner?.singerId, s.now?.songId]).toEqual(['bart', 'anne', 'anything-love']);
	expect(s.now?.durationSec).toBe(458);
	expect(s.turns.some((t) => t.songId === 'anything-love')).toBe(false);
});

test('`T-04/wave`: the wave its one second sent, the newest 8 bursts, none from the singer', () => {
	const { snapshot: s } = room('theo', 'T-04/wave');
	expect(s.cheers.recent).toHaveLength(8);
	expect(s.cheers.recent.every((b) => b.by.singerId !== 'theo')).toBe(true);
	expect(Date.parse(s.cheers.recent.at(-1)!.at) - NOW).toBeLessThan(1000);
});

test('`T-04/instrumental` plays on in an instrumental stretch; `T-04/slow` is the room as it is', () => {
	expect(room('theo', 'T-04/instrumental').snapshot.now?.state).toBe('instrumental');
	const slow = room('theo', 'T-04/slow').snapshot;
	expect(slow.now).toEqual(room('theo', 'T-04').snapshot.now);
});

test('#5676: the break states serve a doc with a solo, a short break and an outro, and put the playhead in them', () => {
	const at = (...states: (keyof typeof STATES)[]) => {
		const r = buildFixture({ at: 'theo', states, overrides: {} }, NOW);
		const now = r.snapshot.now!;
		const lines = spansOf(fixtureLyricDoc(now, false, r.breaks));
		const gap = gapsOf(lines, now.durationSec).find((g) => now.positionSec >= g.from && now.positionSec < g.to);
		return { r, now, lines, left: gap && gap.to - now.positionSec, next: gap?.next };
	};
	const solo = at('T-04/break');
	expect(solo.r.breaks).toBe(true);
	expect(solo.left).toBe(24);
	expect(at('T-04/skipped').left).toBe(4);
	expect(at('T-04/skipped').r.tv.notices?.[0]).toMatchObject({ key: 'notice.skipGap', what: 'solo' });
	expect(at('T-04/break-short').left).toBe(9.5);
	const outro = at('T-04/outro');
	expect([outro.left, outro.next]).toEqual([32, outro.lines.length]);
	expect(at('T-04/soon', 'T-04/outro').left).toBe(15);
	expect(at('T-04/outro', 'T-04/soon').left).toBe(15);
	// Without a break state the doc is as it was: a line every 4.5 s to the song's end.
	expect(gapsOf(spansOf(fixtureLyricDoc(room('theo', 'T-04').snapshot.now!)), 9999)).toHaveLength(1);
});

test('DL-BLD-176: each keeps D-44\'s "near the end" Up next; `next=always` is the opt-in', () => {
	const next = (state: keyof typeof STATES, overrides = {}) =>
		(buildFixture({ at: 'theo', states: [state], overrides }, NOW).snapshot.room.settings as RoomSettings).tvOnScreen
			.next;
	for (const state of ['T-04/duet', 'T-04/wave', 'T-04/instrumental', 'T-04/slow'] as const) {
		expect(next(state)).toBe('end');
		expect(next(state, { next: 'always' })).toBe('always');
	}
});
