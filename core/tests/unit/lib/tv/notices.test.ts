// #2411 (03 D-21, R23) and ENC-TVF-009 (SHARED §6, T-06 §1): the TV drops a notice at its own `expiresAt`, shows one
// at a time with "+n more", keeps skip and pause for the band, and picks the one band by its precedence.
import { expect, test } from 'bun:test';
import { nextExpiryIn } from '$lib/tv/stage/notices';
import { bandAt, noticeAt, noticeSlot, noticeViews } from '$lib/tv/notices/queue';
import type { PersonView, TvNoticeView } from '$lib/party/types';
import type { TvNotice } from '$lib/contract';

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
	// Fail, then a skip within 1 s: the skip shows (T-06 §10.4).
	expect(bandAt({ screen: 'T-02', now: T0, notices: [skip, fail] })?.kind).toBe('skipped');
	// Both at once: Couldn't play > Skipped > Last call > Connected again.
	const same = (key: string) => n(key, 5_000, key, 1_000);
	expect(bandAt({ screen: 'T-02', now: T0, notices: [same('notice.skip'), same('fail.tv')] })?.kind).toBe('failed');
	const at = T0 - 1_000;
	const both = { lastCall: { at, until: T0 + 4_000 }, back: { at, until: T0 + 1_000 } };
	expect(bandAt({ screen: 'T-03', now: T0, notices: [], ...both })?.kind).toBe('lastCall');
	expect(bandAt({ screen: 'T-03', now: T0 + 4_000, notices: [], ...both })).toBeNull();
	// An expired skip is no band, and no band shows on the setup, error and second screens.
	expect(bandAt({ screen: 'T-02', now: T0 + 5_000, notices: [skip] })).toBeNull();
	for (const s of ['T-07', 'T-08', 'T-13', 'T-14', 'T-15', 'T-16'] as const)
		expect(bandAt({ screen: s, now: T0, notices: [skip], pausedBy: sam })).toBeNull();
});

test("R4C-12: no couldn't-play band while T-05's own failure is up; it shows on the screen after", () => {
	const fail = n('f', 5_000, 'fail.tv', 1_000);
	expect(bandAt({ screen: 'T-05', now: T0, notices: [fail] })).toBeNull();
	expect(bandAt({ screen: 'T-02', now: T0, notices: [fail] })?.kind).toBe('failed');
});
