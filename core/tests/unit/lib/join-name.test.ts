import { expect, test } from 'bun:test';
import { clashOf, joinedAs, retryDelay, returnFallsToName, someoneElse, viewOf } from '$lib/client/join/name';
import { t } from '$lib/copy';

// ENC-JOIN-101 (G-01 §1, §5, §6): the join screen's pure parts.

test('G-01 §1: the preview’s answer picks the view', () => {
	expect(viewOf(200, undefined)).toBe('name');
	// S-11: the preview answers 200 with `full` for a party at its cap.
	expect(viewOf(200, undefined, true)).toBe('full');
	expect(t.join.full.body(20, "Alex's living room")).toBe(
		"20 phones are in Alex's living room, as many as the box takes. Ask someone to leave, or wait a minute and try again."
	);
	expect(t.join.full.body(20, t.join.full.noName)).toContain('20 phones are in this party,');
	expect(t.join.full.body(1, t.join.full.noName)).toContain('1 phone is in this party,');
	expect(viewOf(410, 'code_expired')).toBe('expired');
	expect(viewOf(410, 'room_ended')).toBe('ended');
	expect(viewOf(409, 'room_full')).toBe('full');
	expect(viewOf(404, 'not_found')).toBe('wrong');
	expect(viewOf(400, 'bad_request')).toBe('wrong');
	expect(viewOf(429, 'rate_limited')).toBe('rate');
	expect(viewOf(500, 'internal')).toBe('error');
	expect(viewOf(503, 'starting')).toBe('error');
});

test('G-01 §7: a failed preview read is tried again after 3 s, doubling each time, never more than 30 s', () => {
	expect([1, 2, 3, 4, 5, 9].map(retryDelay)).toEqual([3_000, 6_000, 12_000, 24_000, 30_000, 30_000]);
});

test('G-01-AT-09: a clash ignores case and spaces, and an empty name never clashes', () => {
	const names = ['Priya', 'Anne Marie'];
	expect(clashOf('priya', names)).toBe('Priya');
	expect(clashOf(' PRIYA ', names)).toBe('Priya');
	expect(clashOf('annemarie', names)).toBe('Anne Marie');
	expect(clashOf('Pri', names)).toBeNull();
	expect(clashOf('   ', names)).toBeNull();
});

test('G-01 §6: "I’m someone else" adds " B" and still fits 16', () => {
	expect(someoneElse('Priya')).toBe('Priya B');
	expect(someoneElse('Bartholomew Okon')).toBe('Bartholomew Ok B');
	expect(someoneElse('Bartholomew Okon').length).toBe(16);
});

test('G-03 §5: a refused device or a name taken tonight drops Welcome back to the name view; the rest do not', () => {
	expect(returnFallsToName('not_joined')).toBe(true);
	expect(returnFallsToName('duplicate')).toBe(true);
	for (const code of ['room_full', 'code_expired', 'room_ended', 'rate_limited', 'internal', undefined])
		expect(returnFallsToName(code)).toBe(false);
});

test('"That’s me" on a phone kept as someone else names who you’re in as; the same person says nothing', () => {
	expect(joinedAs('Sam', 'Priya')).toBe('Sam');
	expect(joinedAs('priya', 'Priya')).toBeNull();
	expect(joinedAs('Anne Marie', 'annemarie')).toBeNull();
	expect(joinedAs(undefined, 'Priya')).toBeNull();
	expect(t.join.name.joinedAs('Sam')).toBe("You're in as Sam");
});
