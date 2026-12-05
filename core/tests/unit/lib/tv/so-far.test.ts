import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { buildTvSnapshot, TV_TIMINGS } from '$lib/server/tv/tv-snapshot';
import { recapOf, type SungEntry } from '$lib/party/derive';
import { soFarOf } from '$lib/tv/screens/so-far';

// T-11 So far (§5, §7, §9): the three cards from the server's recap (D-17), from the fixture's TV snapshot. The page
// half (layout, fit, budgets) is tests/playwright/specs/tv/T-11.spec.ts.

const NOW = Date.parse('2026-12-05T21:00:00Z');
const MOMENTS = ['doors', 'duet', 'late', 'crowd3', 'crowd8', 'crowd13', 'crowd20'] as const;

function tvAt(at: Moment, now = NOW): TvSnapshot {
	const f = buildFixture({ at, states: ['T-11'], overrides: {} }, NOW);
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now,
		screen: { id: 'tv', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: () => ({ stemsUrl: '', lyricsUrl: '' }),
		scene: { ...(f.tv.hold && { hold: f.tv.hold }) }
	});
}

test("T-11's fixture state is the server's so-far scene, between songs, for its 10 s, then the lobby", () => {
	for (const at of MOMENTS) {
		const tv = tvAt(at);
		expect(tv.scene, at).toBe('so-far');
		expect(tv.now).toBeNull();
		expect(tv.scenePayload).toEqual({ scene: 'so-far', endsAt: new Date(NOW + TV_TIMINGS.soFarMs).toISOString() });
		expect(tv.recap, at).toBeDefined();
	}
	expect(TV_TIMINGS.soFarMs).toBe(10_000);
	expect(tvAt('duet', NOW + TV_TIMINGS.soFarMs - 1).scene).toBe('so-far');
	expect(tvAt('duet', NOW + TV_TIMINGS.soFarMs).scene).toBe('lobby');
});

test('AT-03: the numbers are recapOf(sung, here) of the moment, never counted on the TV (QA-06 at late)', () => {
	for (const at of MOMENTS) {
		const file = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/party', `${at}.json`), 'utf8')) as {
			sung: SungEntry[];
		};
		const tv = tvAt(at);
		const want = recapOf(file.sung, tv.recap!.people, () => []);
		const view = soFarOf(tv);
		expect(view.songs.stat, at).toBe(want.songs);
		expect(view.cheers.stat, at).toBe(want.cheers);
		expect(tv.recap!.singers, at).toBe(want.singers);
		expect(view.loud?.song.id ?? null, at).toBe(want.loud && want.loud.cheers > 0 ? want.loud.songId : null);
	}
	const late = soFarOf(tvAt('late'));
	expect(late.songs).toEqual({ stat: 9, sub: 'by 6 singers' });
	expect(late.loud).toMatchObject({
		song: { title: 'Mr Brightside' },
		singer: { id: 'theo' },
		sub: '7 people cheered'
	});
	expect(late.cheers).toEqual({ stat: 49, sub: 'and counting' });
});

test('AT-04: at the doors, "The first is still to come" and "No cheers yet"', () => {
	const doors = soFarOf(tvAt('doors'));
	expect(doors.songs).toEqual({ stat: 0, sub: 'The first is still to come' });
	expect(doors.loud).toBeNull();
	expect(doors.cheers.stat).toBe(0);
});

test('AT-05 (OD-12): a loudest singer the snapshot does not name gets no chip, the song still shows', () => {
	const tv = tvAt('late');
	const id = tv.recap!.loud!.singer.singerId;
	const { [id]: _hidden, ...people } = tv.people;
	const view = soFarOf({ ...tv, people });
	expect(view.loud?.song.title).toBe('Mr Brightside');
	expect(view.loud?.singer).toBeUndefined();
	expect(view.loud?.partner).toBeUndefined();
	// The totals still count them.
	expect(view.songs.stat).toBe(9);
});
