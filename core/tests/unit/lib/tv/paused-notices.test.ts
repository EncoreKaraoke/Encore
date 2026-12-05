// T-04 paused (the ruling on #2111): the Paused band wins; room notices wait and get their whole window on resume.
import { expect, test } from 'bun:test';
import type { TvNoticeView } from '$lib/party/types';
import { holdWhilePaused, retime, topNotices } from '$lib/tv/stage/pausedNotices';

const T0 = Date.parse('2026-12-05T22:00:00Z');
const iso = (s: number) => new Date(T0 + s * 1000).toISOString();
const notice = (id: string, from: number, len = 5): TvNoticeView => ({
	id,
	key: 'notice.lock',
	at: iso(from),
	expiresAt: iso(from + len)
});

test('a short pause: the re-timed copy wins over the server copy still live with less of its window', () => {
	const server = notice('n1', 0);
	const held = holdWhilePaused([], [server], T0 + 1000);
	// Resumed 1 s in: the server's copy has 4 s left; ours gets the full 5 s from the resume.
	const resumed = retime(held, T0 + 2000);
	const top = topNotices(resumed, [server]);
	expect(top).toHaveLength(1);
	expect(top[0]!.expiresAt).toBe(iso(7));
});

test('a second pause holds a notice still showing from the first resume', () => {
	const held = holdWhilePaused([], [notice('n1', 0)], T0 + 1000);
	const resumed = retime(held, T0 + 10_000);
	// The server's copy is long gone; the re-timed one shows until 15 s. Paused again at 12 s:
	const again = holdWhilePaused([], topNotices(resumed, []), T0 + 12_000);
	expect(again.map((n) => n.id)).toEqual(['n1']);
	expect(retime(again, T0 + 20_000)[0]!.expiresAt).toBe(iso(25));
});

test('held once: the same notice in a later frame of the same pause is not held twice; an expired one is not held', () => {
	const n = notice('n1', 0);
	const once = holdWhilePaused([], [n], T0 + 1000);
	expect(holdWhilePaused(once, [notice('n2', 1), n], T0 + 2000).map((x) => x.id)).toEqual(['n2', 'n1']);
	expect(holdWhilePaused([], [n], T0 + 6000)).toEqual([]);
});

test('a notice 1 s after a resume shows ahead of the re-timed copy, for its full 5 s (TVS-17: the newest)', () => {
	const held = holdWhilePaused([], [notice('n1', 0)], T0 + 1000);
	const resumed = retime(held, T0 + 10_000);
	const top = topNotices(resumed, [notice('n2', 11)]);
	expect(top.map((n) => n.id)).toEqual(['n2', 'n1']);
	// The top band shows the first live notice: n2 at every second of its window, 11 s to 16 s.
	const shown = (s: number) => top.find((n) => Date.parse(n.expiresAt) > T0 + s * 1000)?.id;
	expect([11, 12, 13, 14, 15.9].map(shown)).toEqual(['n2', 'n2', 'n2', 'n2', 'n2']);
});

test('two notices held in one pause: the newer one shows first on resume', () => {
	// n1 arrives 1 s into the pause, n2 at 3 s; the server sends them newest first.
	let held = holdWhilePaused([], [notice('n1', 1)], T0 + 1500);
	held = holdWhilePaused(held, [notice('n2', 3), notice('n1', 1)], T0 + 3500);
	expect(topNotices(retime(held, T0 + 10_000), []).map((n) => n.id)).toEqual(['n2', 'n1']);
});
