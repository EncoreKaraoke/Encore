// #2411 (03 D-21, R23) and ENC-TVF-009 (SHARED §6, T-06 §1): the TV drops a notice at its own `expiresAt`, shows one
// at a time with "+n more", keeps skip and pause for the band, and picks the one band by its precedence.
import { expect, test } from 'bun:test';
import { nextExpiryIn } from '$lib/tv/stage/notices';
import {
	bandAt,
	holdFailed,
	noticeAt,
	noticeSlot,
	noticeViews,
	pausedOnStage,
	type FailHold
} from '$lib/tv/notices/queue';
import type { PersonView, TvNoticeView } from '$lib/party/types';
import type { TvNotice } from '$lib/contract';
import { t } from '$lib/copy/en-tv';

const T0 = Date.parse('2026-12-05T22:00:00Z');
const n = (id: string, endsIn: number, key = 'notice.join', atAgo = 1_000): TvNoticeView => ({
	id,
	key,
	at: new Date(T0 - atAgo).toISOString(),
	expiresAt: new Date(T0 + endsIn).toISOString()
});

test('a notice shows until its expiresAt, not at it: the newest, with the others counted, never two at once', () => {
	const list = [n('b', 2_000), n('a', 5_000)];
	expect(noticeAt(list, T0)).toEqual({ notice: list[0]!, more: 1 });
	expect(noticeAt(list, T0 + 1_999)?.notice.id).toBe('b');
	expect(noticeAt(list, T0 + 2_000)).toEqual({ notice: list[1]!, more: 0 });
	expect(noticeAt(list, T0 + 5_000)).toBeNull();
});

test('skip and pause are bands, never a notice in a slot', () => {
	expect(noticeAt([n('s', 5_000, 'notice.skip'), n('p', 5_000, 'notice.pause')], T0)).toBeNull();
	expect(noticeAt([n('s', 5_000, 'notice.skip'), n('j', 5_000)], T0)).toEqual({ notice: n('j', 5_000), more: 0 });
});

test('the next wake is the soonest expiry still ahead, and none when all have ended', () => {
	expect(nextExpiryIn([n('a', 5_000), n('b', 2_000)], T0)).toBe(2_000);
	expect(nextExpiryIn([n('a', 5_000), n('b', 2_000)], T0 + 2_000)).toBe(3_000);
	expect(nextExpiryIn([n('a', 5_000)], T0 + 5_000)).toBeNull();
	expect(nextExpiryIn([], T0)).toBeNull();
});

test('TVS-17: T-04 shows notices in its top band, T-07/08/13–16 nowhere, every other screen in its bottom row', () => {
	expect(noticeSlot('T-04')).toBe('top');
	for (const s of ['T-07', 'T-08', 'T-13', 'T-14', 'T-15', 'T-16'] as const) expect(noticeSlot(s)).toBeNull();
	for (const s of ['T-01', 'T-02', 'T-03', 'T-05', 'T-09', 'T-10', 'T-11', 'T-12'] as const)
		expect(noticeSlot(s)).toBe('row');
});

test('a snapshot notice gets its actor from the people the snapshot carries, and keeps {b}', () => {
	const raw: TvNotice = {
		id: 'n1',
		key: 'notice.line',
		by: { singerId: 's-alex' },
		what: 'remove',
		name: 'Jo',
		at: '2026-12-05T22:00:00Z',
		expiresAt: '2026-12-05T22:00:05Z'
	};
	const [v] = noticeViews([raw], { 's-alex': { firstName: 'Alex', slot: 3 } });
	expect(v).toMatchObject({ id: 'n1', key: 'notice.line', what: 'remove', name: 'Jo' });
	expect(v!.by).toMatchObject({ id: 's-alex', firstName: 'Alex', slot: 3 });
	expect(noticeViews([{ ...raw, by: { singerId: 'gone' } }], {})[0]!.by).toBeUndefined();
});

const sam = { id: 's', firstName: 'Sam' } as PersonView;

test('T-06: one band; Paused holds over everything; a newer timed band replaces an older; the precedence breaks a tie', () => {
	const skip = n('s', 5_000, 'notice.skip', 500);
	const fail = n('f', 5_000, 'fail.tv', 1_000);
	expect(bandAt({ screen: 'T-02', now: T0, notices: [] })).toBeNull();
	expect(bandAt({ screen: 'T-04', now: T0, notices: [skip], pausedBy: sam })).toEqual({ kind: 'paused', by: sam });
	// #4949: a pause no person sent (or by someone gone) is "Paused", whole, and still holds over the skip.
	expect(bandAt({ screen: 'T-04', now: T0, notices: [skip], paused: true, pausedBy: null })).toEqual({
		kind: 'paused'
	});
	// Fail, then a skip within 1 s: the skip shows (T-06 §10.4).
	expect(bandAt({ screen: 'T-02', now: T0, notices: [skip, fail] })?.kind).toBe('skipped');
	// Both at once: Couldn't play > Skipped > Connected again.
	const same = (key: string) => n(key, 5_000, key, 1_000);
	expect(bandAt({ screen: 'T-02', now: T0, notices: [same('notice.skip'), same('fail.tv')] })?.kind).toBe('failed');
	const at = T0 - 1_000;
	const back = { at, until: T0 + 1_000 };
	expect(bandAt({ screen: 'T-03', now: T0, notices: [], back })?.kind).toBe('back');
	expect(bandAt({ screen: 'T-03', now: T0 + 1_000, notices: [], back })).toBeNull();
	// An expired skip is no band, and no band shows on the setup, error and second screens.
	expect(bandAt({ screen: 'T-02', now: T0 + 5_000, notices: [skip] })).toBeNull();
	for (const s of ['T-07', 'T-08', 'T-13', 'T-14', 'T-15', 'T-16'] as const)
		expect(bandAt({ screen: s, now: T0, notices: [skip], pausedBy: sam })).toBeNull();
});

test("#5231: a song held for a failure's notice reads `paused` but is no pause, so Couldn't play shows", () => {
	const fail = n('f', 5_000, 'fail.tv', 1_000);
	const held = { state: 'paused', heldUntil: new Date(T0 + 7_000).toISOString() } as const;
	expect(pausedOnStage(held)).toBe(false);
	expect(pausedOnStage({ state: 'paused' })).toBe(true);
	expect(pausedOnStage({ state: 'playing' })).toBe(false);
	expect(pausedOnStage(null)).toBe(false);
	expect(bandAt({ screen: 'T-03', now: T0, notices: [fail], paused: pausedOnStage(held) })?.kind).toBe('failed');
	// A real pause (no hold) still holds over the notice, named or not (#4949).
	expect(bandAt({ screen: 'T-03', now: T0, notices: [fail], paused: pausedOnStage({ state: 'paused' }) })).toEqual({
		kind: 'paused'
	});
});

test("R4C-12: no couldn't-play band while T-05's own failure is up; it shows on the screen after", () => {
	const fail = n('f', 5_000, 'fail.tv', 1_000);
	expect(bandAt({ screen: 'T-05', now: T0, notices: [fail] })).toBeNull();
	expect(bandAt({ screen: 'T-02', now: T0, notices: [fail] })?.kind).toBe('failed');
});

test("#2795: a couldn't-play that lands on T-05 waits, then shows its whole 5 s from when T-05 goes, once", () => {
	// The notice lands at T0 - 1 s, live to T0 + 5 s; T-05 stays up 4 s past T0, so only 1 s of it would be left.
	const fail = { ...n('f', 5_000, 'fail.tv', 1_000), by: sam };
	let h: FailHold = { done: [] };
	h = holdFailed(h, 'T-05', [fail], T0, 5_000);
	expect(h.pending).toEqual({ id: 'f', by: sam });
	expect(bandAt({ screen: 'T-05', now: T0, notices: [fail], failed: h.window })).toBeNull();
	// T-05 goes 4 s on: the band's 5 s start then.
	const left = T0 + 4_000;
	h = holdFailed(h, 'T-02', [fail], left, 5_000);
	expect(h).toEqual({ window: { at: left, until: left + 5_000, by: sam }, done: ['f'] });
	expect(bandAt({ screen: 'T-02', now: left + 4_900, notices: [fail], failed: h.window })).toEqual({
		kind: 'failed',
		at: left,
		by: sam
	});
	expect(bandAt({ screen: 'T-02', now: left + 5_000, notices: [fail], failed: h.window })).toBeNull();
	// Back on T-05 with the same notice still live: it is not held a second time.
	expect(holdFailed(h, 'T-05', [fail], T0 + 4_500, 5_000).pending).toBeUndefined();
	// Off T-05, nothing held: a live fail.tv shows by its own `expiresAt`, and is marked shown; with none, the hold is
	// left as it was.
	const idle: FailHold = { done: [] };
	expect(holdFailed(idle, 'T-02', [], T0, 5_000)).toBe(idle);
	// #5358: shown on T-02, then the singer's next pick brings T-05 back inside its 5 s: it is not held for later.
	const seen = holdFailed(idle, 'T-02', [fail], T0, 5_000);
	expect(seen.done).toEqual(['f']);
	const back = holdFailed(seen, 'T-05', [fail], T0 + 2_000, 5_000);
	expect(back.pending).toBeUndefined();
	expect(holdFailed(back, 'T-03', [fail], T0 + 120_000, 5_000).window).toBeUndefined();
});

test('a band with no one to name says its sentence whole, with no gap where the chip would be', () => {
	const say = t.tv.band;
	expect(say.skipped('Sam').join('')).toBe('Sam skipped the song');
	expect(say.skipped().join('')).toBe('Song skipped');
	expect(say.paused('Sam').join('')).toBe('Paused by Sam');
	expect(say.paused().join('')).toBe('Paused');
	expect(say.failed('Kai')).toBe("Kai's song couldn't play");
	expect(say.failed()).toBe("The song couldn't play");
});
