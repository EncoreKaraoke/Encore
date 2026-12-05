// T-13 Up next board (§3, §5, §9): the copy chip, the now card from `now.song`, and where the progress fill starts.
// The page half (layout, fit, budgets) is tests/playwright/specs/tv/T-13.spec.ts.
import { expect, test } from 'bun:test';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import { buildTvSnapshot } from '$lib/server/tv/tv-snapshot';
import { boardChip, boardNow, fillKeyOf, progressOf } from '$lib/tv/screens/board';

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

test('the copy chip names the screen, or says "Up next board" alone (D-47)', () => {
	expect(boardChip(tvAt('theo', 'Kitchen'))).toBe('Kitchen - Up next board');
	expect(boardChip(tvAt('theo'))).toBe('Up next board');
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

test('progressOf: from the server anchor while playing, held while paused, clamped at the end', () => {
	const at = new Date(NOW).toISOString();
	const base = { positionSec: 30, positionAt: at, durationSec: 120 };
	expect(progressOf({ ...base, state: 'playing' }, NOW + 30_000)).toEqual({ from: 0.5, leftMs: 60_000 });
	expect(progressOf({ ...base, state: 'paused' }, NOW + 30_000)).toEqual({ from: 0.25, leftMs: 90_000 });
	expect(progressOf({ ...base, state: 'playing' }, NOW + 500_000)).toEqual({ from: 1, leftMs: 0 });
	expect(progressOf({ ...base, durationSec: 0, state: 'playing' }, NOW)).toEqual({ from: 0, leftMs: 0 });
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
