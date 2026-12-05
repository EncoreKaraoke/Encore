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
	expect(holdWhilePaused(once, [n, notice('n2', 0)], T0 + 2000).map((x) => x.id)).toEqual(['n1', 'n2']);
	expect(holdWhilePaused([], [n], T0 + 6000)).toEqual([]);
});
