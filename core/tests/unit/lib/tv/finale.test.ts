import { expect, test } from 'bun:test';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import type { Moment, STATES } from '$lib/server/dev/fixture-registry';
import { buildTvSnapshot, TV_TIMINGS } from '$lib/server/tv/tv-snapshot';
import { cardOf, nextCardAt, reelIndex } from '$lib/tv/screens/finale';

// T-12 Finale (§3, §5, §7): the reel's card at each second and on a reload, and what each card says, from the
// fixture's TV snapshot as the hub sends it. The page half (layout, the fade, budgets) is specs/tv/T-12.spec.ts.

const NOW = Date.parse('2026-12-05T23:30:00Z');
function tvAt(at: Moment, state: keyof typeof STATES = 'T-12'): TvSnapshot {
	const f = buildFixture({ at, states: [state], overrides: {} }, NOW);
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now: NOW,
		screen: { id: 'tv', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: () => ({ stemsUrl: '', lyricsUrl: '' })
	});
}
const cards = (tv: TvSnapshot) => (tv.scenePayload.scene === 'finale' ? tv.scenePayload.cards : []);

test("T-12's states are the server's finale scene, the reel starting at the night's end", () => {
	const tv = tvAt('finale');
	expect(tv.scene).toBe('finale');
	expect(tv.scenePayload).toMatchObject({ scene: 'finale', reelStartedAt: new Date(NOW).toISOString() });
	expect(cards(tv)).toEqual(['songs', 'loud', 'duet', 'firsts', 'cheers', 'thanks']);
	const end = tvAt('finale', 'T-12/end');
	expect(end.scenePayload).toMatchObject({ reelStartedAt: new Date(NOW - 600_000).toISOString() });
});

test("T-12-AT-03: at the finale the totals are the phone's: 10 songs, 7 singers, 56 cheers, Valerie at 7", () => {
	const tv = tvAt('finale');
	expect(cardOf('songs', tv.recap, tv)).toEqual({ kind: 'songs', stat: 10, singers: 7, people: 8 });
	expect(cardOf('cheers', tv.recap, tv)).toEqual({ kind: 'cheers', stat: 56 });
	const loud = cardOf('loud', tv.recap, tv);
	expect(loud).toMatchObject({ kind: 'loud', song: 'Mr Brightside', cheers: 7 });
	expect(loud.kind === 'loud' && loud.who.map((p) => p.firstName)).toEqual(['Theo']);
	const duet = cardOf('duet', tv.recap, tv);
	expect(duet).toMatchObject({ kind: 'duet', song: 'Shallow' });
	expect(duet.kind === 'duet' && duet.who.map((p) => p.firstName)).toEqual(['Priya', 'Mina']);
	const firsts = cardOf('firsts', tv.recap, tv);
	expect(firsts.kind === 'firsts' && firsts.who.map((p) => p.firstName)).toEqual(['Sam', 'Ruth']);
});

test("#4830: the thanks card says private guests aren't named only on a night that had one", () => {
	const tv = tvAt('finale');
	expect(cardOf('thanks', tv.recap, tv)).toEqual({ kind: 'thanks', private: false });
	const hidden = tvAt('finale', 'T-12/private');
	expect(cardOf('thanks', hidden.recap, hidden)).toEqual({ kind: 'thanks', private: true });
});

test('T-12-AT-04: no duet card at a moment with no duet; the reel keeps only cards with something true to say', () => {
	for (const at of ['crowd3', 'crowd8', 'crowd13', 'crowd20'] as const) {
		expect(cards(tvAt(at)), at).not.toContain('duet');
		expect(cards(tvAt(at)).at(-1)).toBe('thanks');
	}
});

test('T-12-AT-05: an opted-out person is counted, never named: no chip, and her duet goes', () => {
	const tv = tvAt('finale', 'T-12/private');
	expect(tv.recap?.songs).toBe(10);
	expect(cards(tv)).not.toContain('duet');
	const named = cards(tv).flatMap((k) => {
		const c = cardOf(k, tv.recap, tv);
		return 'who' in c ? c.who.map((p) => p.id) : [];
	});
	expect(named).not.toContain('priya');
	expect(named.length).toBeGreaterThan(0);
});

test('T-12-AT-06, AT-07: card k shows from 5 s × k, held on the last; a reload at 12 s shows card 3', () => {
	const ms = TV_TIMINGS.reelCardMs;
	expect(ms).toBe(5_000);
	const at = (sec: number) => reelIndex(NOW + sec * 1000, NOW, ms, 6);
	expect([0, 4.9, 5, 9.99, 10, 12, 25, 300].map(at)).toEqual([0, 0, 1, 1, 2, 2, 5, 5]);
	// A reload 12 s in: the third card (index 2), and the next one due at 15 s.
	expect(at(12) + 1).toBe(3);
	expect(nextCardAt(2, NOW, ms, 6)).toBe(NOW + 15_000);
	expect(nextCardAt(5, NOW, ms, 6)).toBeNull();
	// A clock a little behind the server's start still shows the first card.
	expect(reelIndex(NOW - 500, NOW, ms, 6)).toBe(0);
});
