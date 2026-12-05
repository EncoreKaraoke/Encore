import { expect, test } from 'bun:test';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { t } from '$lib/copy/en-tv';
import { buildFixture } from '$lib/server/dev/fixtures';
import type { STATES } from '$lib/server/dev/fixture-registry';
import { buildTvSnapshot, TV_TIMINGS } from '$lib/server/tv/tv-snapshot';

// T-10 Featured crate (§5, §7, §9): the fixture's TV snapshot is the server's featured scene for its 10 s, with the
// crate as D-47 sends it. The page half (layout, fit, budgets) is tests/playwright/specs/tv/T-10.spec.ts.

const NOW = Date.parse('2026-12-05T21:00:00Z');
type At = 'arrive' | 'crowd3' | 'crowd20';
function tvAt(at: At, state: keyof typeof STATES, now = NOW): TvSnapshot {
	const f = buildFixture({ at, states: [state], overrides: {} }, NOW);
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now,
		screen: { id: 'tv', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: () => ({ stemsUrl: '', lyricsUrl: '' }),
		...(f.tv.featuredCrate && { featuredCrate: f.tv.featuredCrate }),
		scene: { ...(f.tv.hold && { hold: f.tv.hold }) }
	});
}

test("T-10's fixture states are the server's featured scene, between songs, for its 10 s", () => {
	for (const at of ['arrive', 'crowd3', 'crowd20'] as const)
		for (const state of ['T-10', 'T-10/long'] as const) {
			const tv = tvAt(at, state);
			expect(tv.scene, `${at} ${state}`).toBe('featured');
			expect(tv.now).toBeNull();
			expect(tv.scenePayload).toEqual({
				scene: 'featured',
				endsAt: new Date(NOW + TV_TIMINGS.featuredMs).toISOString()
			});
			// §5: at most 3, every one ready (AT-03); the server filters, the TV shows what it is sent.
			const songs = tv.featuredCrate!.songs;
			expect(songs.length).toBeGreaterThan(0);
			expect(songs.length).toBeLessThanOrEqual(3);
			expect(songs.every((s) => s.state === 'ready')).toBe(true);
		}
	expect(tvAt('arrive', 'T-10').featuredCrate!.name).toBe('Belters');
	expect([...tvAt('arrive', 'T-10/long').featuredCrate!.name]).toHaveLength(24);
});

test("AT-04: the card lasts the server's 10 s, then the room is back on the lobby (T-02)", () => {
	expect(TV_TIMINGS.featuredMs).toBe(10_000);
	expect(tvAt('arrive', 'T-10', NOW + TV_TIMINGS.featuredMs - 1).scene).toBe('featured');
	expect(tvAt('arrive', 'T-10', NOW + TV_TIMINGS.featuredMs).scene).toBe('lobby');
});

test('§9: the kicker names who picked it, else just "Tonight\'s crate"', () => {
	expect(t.tv.t10.kicker('Alex')).toBe("Tonight's crate, picked by Alex");
	expect(t.tv.t10.kicker(undefined)).toBe("Tonight's crate");
	const tv = tvAt('arrive', 'T-10');
	const by = tv.featuredCrate!.by;
	if (by) expect(tv.people[by.singerId]).toBeDefined();
});
