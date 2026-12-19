// T-06 (#2115, §2): the fixture's band states as the hub sends them to a TV, read through the one band rule. The page
// half (layout, lifetimes, the scene offset, budgets) is tests/playwright/specs/tv/T-06.spec.ts.
import '../party/svelte-module';
import { expect, test } from 'bun:test';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import type { Moment, STATES } from '$lib/server/dev/fixture-registry';
import { buildTvSnapshot, TV_TIMINGS } from '$lib/server/tv/tv-snapshot';
import { bandAt } from '$lib/tv/notices/queue';

const { TvViews } = await import('$lib/tv/tv-store.svelte');

const NOW = Date.parse('2026-12-05T21:00:00Z');
function tvAt(at: Moment, state: keyof typeof STATES): TvSnapshot {
	const f = buildFixture({ at, states: [state], overrides: {} }, NOW);
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now: NOW,
		screen: { id: 'tv', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: () => ({ stemsUrl: '', lyricsUrl: '' }),
		...(f.tv.notices && { notices: f.tv.notices }),
		...(f.tv.last && { payload: { last: f.tv.last } })
	});
}
// The band reads the page's views, as TvApp hands them over.
const bandOf = (s: TvSnapshot, screen: 'T-02' | 'T-04') => {
	const v = new TvViews(() => s);
	return bandAt({
		screen,
		now: NOW,
		notices: v.notices,
		pausedBy: s.now?.state === 'paused' ? v.person(s.now.pausedBy?.singerId) : null
	});
};

test('`T-06/skipped`: T-02 with no "Nice one", and a skipped band naming someone here who was not singing', () => {
	const s = tvAt('jo', 'T-06/skipped');
	expect(s.scene).toBe('lobby');
	expect(s.scenePayload).toMatchObject({ scene: 'lobby', last: { skipped: true } });
	const band = bandOf(s, 'T-02');
	expect(band?.kind).toBe('skipped');
	expect(band?.by?.id).not.toBe(s.scenePayload.scene === 'lobby' ? s.scenePayload.last?.singer.singerId : '');
	const [n] = s.notices;
	expect(Date.parse(n!.expiresAt) - Date.parse(n!.at)).toBe(TV_TIMINGS.bandMs);
});

test("`T-06/failed`: T-02 with the couldn't-play band naming the song's singer", () => {
	const s = tvAt('jo', 'T-06/failed');
	const last = s.scenePayload.scene === 'lobby' ? s.scenePayload.last : undefined;
	const band = bandOf(s, 'T-02');
	expect(band?.kind).toBe('failed');
	expect(band?.by?.id).toBe(last!.singer.singerId);
});

test('`paused`: the stage paused by Alex, who is in the people the TV is sent, so the band can name them', () => {
	const s = tvAt('theo', 'paused');
	expect(s.people.alex?.firstName).toBe('Alex');
	expect(bandOf(s, 'T-04')).toMatchObject({ kind: 'paused', by: { id: 'alex' } });
});

// #2909: the TV's bands name tv.js `actor('sam')`, and its couldn't-play band party.js's failing turn (Kai's).
test("the TV's skip and pause bands name Sam when he is here; the couldn't-play band names Kai", () => {
	expect(bandOf(tvAt('theo', 'T-06/skipped'), 'T-02')?.by?.id).toBe('sam');
	expect(bandOf(tvAt('theo', 'T-06/paused'), 'T-04')).toMatchObject({ kind: 'paused', by: { id: 'sam' } });
	expect(bandOf(tvAt('theo', 'T-06/failed'), 'T-02')).toMatchObject({ kind: 'failed', by: { id: 'kai' } });
});

// D-11: Kai keeps his spot, picking another song (tv.js `qrow`), so the line still counts him.
// The TV keeps the server's turn order (#5675), so the picking turn sits first in the array too.
test('`T-06/failed` at theo: the failed turn stays first in the line as picking', () => {
	const before = buildFixture({ at: 'theo', states: [], overrides: {} }, NOW).snapshot.turns;
	const turns = buildFixture({ at: 'theo', states: ['T-06/failed'], overrides: {} }, NOW).snapshot.turns;
	const kai = turns.find((t) => t.singer.singerId === 'kai' && t.songId === 'livin-prayer');
	expect(kai).toMatchObject({ status: 'picking', place: 1 });
	const id = kai?.id ?? '';
	expect(turns.map((t) => t.id)).toEqual([id, ...before.map((t) => t.id).filter((x) => x !== id)]);
});

// T-06 Paused 3: at `late` nobody is on stage, so the TV's paused frame borrows Theo's song, as tv.js does.
test("`T-06/paused` at late: Theo's Mr Brightside on stage, paused, with its band", () => {
	const s = tvAt('late', 'T-06/paused');
	expect(s.now).toMatchObject({ songId: 'mr-brightside', singer: { singerId: 'theo' }, state: 'paused' });
	expect(bandOf(s, 'T-04')?.kind).toBe('paused');
	expect(buildFixture({ at: 'late', states: ['paused'], overrides: {} }, NOW).snapshot.now).toBeNull();
});

// #2910: T-10's crate is party.js's Belters, its first three songs, at any moment.
test("`T-10`: the featured crate's songs are the Belters' first three, at theo and at crowd8", () => {
	for (const at of ['theo', 'crowd8'] as const) {
		const f = buildFixture({ at, states: ['T-10'], overrides: {} }, NOW);
		expect(f.tv.featuredCrate?.songs.map((x) => x.id)).toEqual(['total-eclipse', 'survive', 'rolling-deep']);
	}
});
