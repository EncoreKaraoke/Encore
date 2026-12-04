import { expect, test } from 'bun:test';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import type { STATES } from '$lib/server/dev/fixture-registry';
import { buildTvSnapshot, TV_TIMINGS } from '$lib/server/tv/tv-snapshot';
import { phaseCard } from '$lib/tv/screens/phase';

// T-09 Phase change (§4, §5, §9): each phase's word, sub-line, glow and sign, from the fixture's TV snapshot. The
// page half (layout, the veil, budgets) is tests/playwright/specs/tv/T-09.spec.ts.

const NOW = Date.parse('2026-12-05T21:00:00Z');
type At = 'doors' | 'arrive' | 'late' | 'crowd8';
/** A fixture moment and state, as the hub sends it to a TV (#2587). */
function tvAt(at: At, state: keyof typeof STATES): TvSnapshot {
	const f = buildFixture({ at, states: [state], overrides: {} }, NOW);
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now: NOW,
		screen: { id: 'tv', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: () => ({ stemsUrl: '', lyricsUrl: '' }),
		scene: { ...(f.tv.hold && { hold: f.tv.hold }) }
	});
}

test("T-09's fixture states are the server's phase scene, between songs, for its 8 s", () => {
	for (const [at, state, to] of [
		['doors', 'T-09/warmup', 'warmup'],
		['arrive', 'T-09/peak', 'peak'],
		['late', 'T-09/late', 'late'],
		['crowd8', 'T-09/late', 'late']
	] as const) {
		const tv = tvAt(at, state);
		expect(tv.scene, `${at} ${state}`).toBe('phase');
		expect(tv.now).toBeNull();
		expect(tv.room.phase).toBe(to);
		expect(tv.scenePayload).toMatchObject({
			scene: 'phase',
			to,
			endsAt: new Date(NOW + TV_TIMINGS.phaseMs).toISOString()
		});
	}
});

test('§5, R4C-10: warm-up lights OPEN, peak lights none, late lights LAST CALL only at last call', () => {
	expect(phaseCard(tvAt('doors', 'T-09/warmup'))).toEqual({
		word: 'Come on in',
		sub: 'Easy ones first',
		glow: 'orange',
		sign: 'open'
	});
	expect(phaseCard(tvAt('arrive', 'T-09/peak'))).toEqual({
		word: 'Encore!',
		sub: 'Turn it up',
		glow: 'pink',
		sign: null
	});
	// The late fixture is at last call; crowd8 is not.
	expect(phaseCard(tvAt('late', 'T-09/late'))).toMatchObject({
		word: 'One more?',
		sub: 'Something slow',
		sign: 'last-call'
	});
	expect(phaseCard(tvAt('crowd8', 'T-09/late'))).toMatchObject({ glow: 'lilac', sign: null });
});
