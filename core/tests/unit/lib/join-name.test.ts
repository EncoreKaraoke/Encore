import { expect, test } from 'bun:test';
import {
	clashOf,
	cutName,
	fullGivesWay,
	joinedAs,
	retryDelay,
	returnFallsToName,
	someoneElse,
	viewOf
} from '$lib/client/join/name';
import { guestName } from '$lib/contract/join';
import { t } from '$lib/copy';

// ENC-JOIN-101 (G-01 §1, §5, §6): the join screen's pure parts.

test('G-01 §1: the preview’s answer picks the view', () => {
	expect(viewOf(200, undefined)).toBe('name');
	// S-11: the preview answers 200 with `full` for a party at its cap.
	expect(viewOf(200, undefined, true)).toBe('full');
	expect(t.join.full.body(20)).toBe("It's full at 20 phones. Try again in a minute.");
	expect(t.join.full.body(1)).toBe("It's full at 1 phone. Try again in a minute.");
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

test('G-01-AT-09: a clash folds case and runs of spaces, as the server does, and an empty name never clashes', () => {
	const names = ['Priya', 'Anne Marie'];
	expect(clashOf('priya', names)).toBe('Priya');
	expect(clashOf(' PRIYA ', names)).toBe('Priya');
	expect(clashOf('anne   marie', names)).toBe('Anne Marie');
	// #5304: the server takes "AnneMarie" beside "Anne Marie", so the phone does not ask "Is that you?".
	expect(clashOf('annemarie', names)).toBeNull();
	expect(clashOf('Pri', names)).toBeNull();
	expect(clashOf('   ', names)).toBeNull();
});

test('#5304: the name is cut to 16 units, never through an emoji’s surrogate pair', () => {
	expect(cutName('Bartholomew Okonkwo')).toBe('Bartholomew Okon');
	// 15 units, then a 2-unit emoji: a plain 16-unit slice would keep half of it.
	expect(cutName('Fifteen chars! 🎤')).toBe('Fifteen chars! ');
	expect(cutName('Fourteen chars🎤')).toBe('Fourteen chars🎤');
});

test('#5303: S-11 from a refused join gives way to a clash, or to a code found changed or wrong', () => {
	const sent = { returning: false };
	expect(fullGivesWay(sent, null, 'name')).toBe(false);
	expect(fullGivesWay(sent, null, 'full')).toBe(false);
	// Taken while S-11 showed: Try again could not send it, so the name view's plate asks.
	expect(fullGivesWay(sent, 'Priya', 'name')).toBe(true);
	// A returning join sends no name, so a clash leaves its S-11 up.
	expect(fullGivesWay({ returning: true }, 'Priya', 'name')).toBe(false);
	expect(fullGivesWay(sent, null, 'expired')).toBe(true);
	expect(fullGivesWay(sent, null, 'wrong')).toBe(true);
	expect(fullGivesWay(null, 'Priya', 'expired')).toBe(false);
});

test('#5304: a flag made of tag characters keeps them; other invisible marks still go', () => {
	const scotland = '\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}';
	expect(guestName(`Ali ${scotland}`)).toBe(`Ali ${scotland}`);
	expect(guestName(`Al${String.fromCodePoint(0x200b)}i`)).toBe('Ali');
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
	expect(joinedAs('Anne Marie', 'anne  marie')).toBeNull();
	expect(joinedAs(undefined, 'Priya')).toBeNull();
	expect(t.join.name.joinedAs('Sam')).toBe("You're in as Sam");
});
