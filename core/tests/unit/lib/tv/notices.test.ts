// #2411 (03 D-21, R23): the TV drops a notice at its own `expiresAt`; the stage's clock moves at the next expiry only.
import { expect, test } from 'bun:test';
import { liveNotices, nextExpiryIn } from '$lib/tv/stage/notices';
import type { TvNoticeView } from '$lib/party/types';

const T0 = Date.parse('2026-12-05T22:00:00Z');
const n = (id: string, endsIn: number): TvNoticeView => ({
	id,
	key: 'notice.join',
	at: new Date(T0 - 1_000).toISOString(),
	expiresAt: new Date(T0 + endsIn).toISOString()
});

test('a notice shows until its expiresAt, not at it; newest-first order is kept', () => {
	const list = [n('b', 2_000), n('a', 5_000)];
	expect(liveNotices(list, T0).map((x) => x.id)).toEqual(['b', 'a']);
	expect(liveNotices(list, T0 + 1_999).map((x) => x.id)).toEqual(['b', 'a']);
	expect(liveNotices(list, T0 + 2_000).map((x) => x.id)).toEqual(['a']);
	expect(liveNotices(list, T0 + 5_000)).toEqual([]);
});

test('the next wake is the soonest expiry still ahead, and none when all have ended', () => {
	expect(nextExpiryIn([n('a', 5_000), n('b', 2_000)], T0)).toBe(2_000);
	expect(nextExpiryIn([n('a', 5_000), n('b', 2_000)], T0 + 2_000)).toBe(3_000);
	expect(nextExpiryIn([n('a', 5_000)], T0 + 5_000)).toBeNull();
	expect(nextExpiryIn([], T0)).toBeNull();
});
