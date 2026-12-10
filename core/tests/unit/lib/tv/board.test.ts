// T-13 Up next board (§3, §5, §9): the copy chip, the now card from `now.song`, and where the progress fill starts.
// The page half (layout, fit, budgets) is tests/playwright/specs/tv/T-13.spec.ts.
import { expect, test } from 'bun:test';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import { buildTvSnapshot } from '$lib/server/tv/tv-snapshot';
import { boardChip, boardNow, fillKeyOf, progressAt } from '$lib/tv/screens/board';

const NOW = Date.parse('2026-12-05T21:30:00Z');
function tvAt(at: 'doors' | 'theo' | 'duet', name: string | null = null): TvSnapshot {
	const f = buildFixture({ at, states: [], overrides: { role: 'board' } }, NOW);
	expect(f.tv.role).toBe('board');
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now: NOW,
		screen: { id: 'tv', role: 'board', status: 'ok', name, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: (id) => ({ stemsUrl: `/media/${id}`, lyricsUrl: '' })
	});
}

test('the copy chip names the screen, or says "Board" alone, never "Up next" again (D-47, #4690)', () => {
	expect(boardChip(tvAt('theo', 'Kitchen'))).toBe('Kitchen');
	expect(boardChip(tvAt('theo'))).toBe('Board');
});

test('the now card: the singer and `now.song`; a duet names both; nobody on stage is the mic-free card', () => {
	const theo = tvAt('theo');
	const now = boardNow(theo)!;
	expect(now).toMatchObject({ title: theo.now!.song!.title, artist: theo.now!.song!.artist });
	expect(now.singer.id).toBe(theo.now!.singer.singerId);
	const duet = tvAt('duet');
	if (duet.now?.partner) expect(boardNow(duet)!.partner?.id).toBe(duet.now.partner.singerId);
	expect(boardNow(tvAt('doors'))).toBeNull();
	// A stage whose song wasn't sent shows the mic-free card rather than a blank title.
	expect(boardNow({ ...theo, now: { ...theo.now!, song: undefined } })).toBeNull();
});

test('progressAt: from the copy clock, clamped to the song; no length is no fill', () => {
	expect(progressAt(60, 120)).toEqual({ from: 0.5, leftMs: 60_000 });
	expect(progressAt(500, 120)).toEqual({ from: 1, leftMs: 0 });
	expect(progressAt(-2, 120)).toEqual({ from: 0, leftMs: 120_000 });
	expect(progressAt(30, 0)).toEqual({ from: 0, leftMs: 0 });
});

test('the progress fill is made again only for the stage: a line or people update leaves its key (the #2688 review)', () => {
	const s = tvAt('theo');
	const key = fillKeyOf(s);
	expect(key).not.toBeNull();
	// A line update: a reorder and a new people map, as tv.line and tv.patch would deliver them.
	const line: TvSnapshot = {
		...s,
		line: { ...s.line, turns: [...s.line.turns].reverse() },
		people: { ...s.people, extra: { firstName: 'Gia', slot: 3 } }
	};
	expect(boardNow(line)).not.toBe(boardNow(s));
	expect(fillKeyOf(line)).toBe(key);
	// The stage itself: a pause, a seek or a new turn makes it again; nobody on stage has none.
	expect(fillKeyOf({ now: { ...s.now!, state: 'paused' } })).not.toBe(key);
	expect(fillKeyOf({ now: { ...s.now!, positionSec: s.now!.positionSec + 30 } })).not.toBe(key);
	expect(fillKeyOf({ now: { ...s.now!, turnId: 'other' } })).not.toBe(key);
	expect(fillKeyOf({ now: null })).toBeNull();
});

test("#4375: playing, a TV's position report re-anchors the playhead in step and keeps the key; a 300 ms move doesn't", () => {
	const s = tvAt('theo');
	const n = { ...s.now!, state: 'playing' as const, positionSec: 10, positionAt: '2026-12-09T10:00:00.000Z' };
	const key = fillKeyOf({ now: n });
	// 4 s on, the same place in the song, 40 ms off by the report's own timing.
	const again = { ...n, positionSec: 14.04, positionAt: '2026-12-09T10:00:04.000Z' };
	expect(fillKeyOf({ now: again }, key)).toBe(key);
	expect(fillKeyOf({ now: { ...n, positionSec: 14.3, positionAt: again.positionAt } }, key)).not.toBe(key);
	// Paused, the key is the playhead as sent.
	expect(fillKeyOf({ now: { ...again, state: 'paused' } }, key)).not.toBe(key);
});

test('#5271 nit 41: an instrumental runs as playing does, so its re-anchor in step keeps the key too', () => {
	const s = tvAt('theo');
	const n = { ...s.now!, state: 'instrumental' as const, positionSec: 10, positionAt: '2026-12-09T10:00:00.000Z' };
	const key = fillKeyOf({ now: n });
	expect(fillKeyOf({ now: { ...n, positionSec: 14.04, positionAt: '2026-12-09T10:00:04.000Z' } }, key)).toBe(key);
});
