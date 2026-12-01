// The leave confirm's badge and line, branch by branch (#1468). They state the price of the only guest action with no
// undo, so each expectation is a HARD-CODED string, never built by calling the thing under test.
//
// The branch that exists because of a defect is `null`. The confirm used to read `leaveCost?.queuedCount ?? 0` and so
// claimed no songs to a guest with three queued, for as long as the cost fetch took, and a screen reader heard that at
// mount and never the correction.
import { test, expect } from 'bun:test';
import { leaveCostBadge, leaveCostSentence } from '$lib/phrasing/leave-cost-sentence';

test('an UNKNOWN cost shows no badge and names no number', () => {
	expect(leaveCostBadge(null)).toBeNull();
	const s = leaveCostSentence(null);
	expect(s).toBe("Your queued songs are removed, and you'll need to rejoin to sing.");
	expect(s).not.toMatch(/\d/);
});

test('a KNOWN zero shows no badge and does not talk about songs', () => {
	expect(leaveCostBadge({ queuedCount: 0, hasPlaying: false })).toBeNull();
	expect(leaveCostSentence({ queuedCount: 0, hasPlaying: true })).toBe("You'll need to rejoin to sing.");
});

test('one and many get a counted badge, with the singular spelled out', () => {
	expect(leaveCostBadge({ queuedCount: 1, hasPlaying: false })).toBe('1 song');
	expect(leaveCostBadge({ queuedCount: 3, hasPlaying: true })).toBe('3 songs');
	expect(leaveCostSentence({ queuedCount: 3, hasPlaying: false })).toBe("removed. You'll need to rejoin to sing.");
});
