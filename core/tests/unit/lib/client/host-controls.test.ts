// ENC-HOST-423 (C-23 §3, §7, §11; D-02, D-40): the switches' order and what each sends, the page's writes, and the
// fixture states its parity pairs use.
import { expect, test } from 'bun:test';
import { ROOM_CONTROLS, type HostState } from '$lib/contract/roles';
import type { ApiResult } from '$lib/party/api';
import {
	LOCK_ORDER,
	cancelInvite,
	handOver,
	putLocks,
	restoreHost,
	stopHost,
	withLock
} from '$lib/client/host/host-controls';
import { buildFixture } from '$lib/server/dev/fixtures';

const host: HostState = { by: { singerId: 'sam' }, since: '2026-12-05T22:35:00.000Z', locks: ['line'], all: false };

/** A fake request that records what was sent and answers `reply`. */
function fake<T>(reply: ApiResult<T>) {
	const seen: [string, unknown][] = [];
	const send = async <U>(path: string, body?: unknown) => {
		seen.push([path, body]);
		return reply as unknown as ApiResult<U>;
	};
	return { seen, send };
}

test('C-23 §3: nine switches in the page’s order, every room control once but `sound`', () => {
	expect(LOCK_ORDER).toEqual([
		'skip',
		'playback',
		'line',
		'settings',
		'phases',
		'crates',
		'screens',
		'people',
		'night'
	]);
	// shortcut: `sound` (#5674) has no switch until #5674's UI part ships its C-23 row (EncoreUI mock, owner's OK).
	const unswitched: string[] = ['sound'];
	expect([...LOCK_ORDER].sort() as string[]).toEqual(ROOM_CONTROLS.filter((c) => !unswitched.includes(c)).sort());
});

test('C-23 §11: a switch sends the whole set with it on or off, in 03’s order, nothing else touched', () => {
	expect(withLock(['line'], 'skip', true)).toEqual(['skip', 'line']);
	expect(withLock(['skip', 'line'], 'skip', false)).toEqual(['line']);
	expect(withLock(['line'], 'line', true)).toEqual(['line']);
	expect(withLock([], 'night', false)).toEqual([]);
});

test('C-23 §7: PUT …/locks sends { locks, all } and answers the host; a refusal throws so the row rolls back', async () => {
	const ok = fake({ ok: true, data: { host: { ...host, all: true } } });
	expect(await putLocks(['line'], true, ok.send)).toEqual({ ...host, all: true });
	expect(ok.seen).toEqual([['/api/room/host/locks', { locks: ['line'], all: true }]]);
	const refused = fake({ ok: false, code: 'forbidden', retryable: false });
	expect(putLocks(['line'], false, refused.send)).rejects.toMatchObject({ code: 'forbidden' });
});

test('C-23 §7: hand over posts { to }; cancel deletes that invite; a failure is null or false, one gone "gone"', async () => {
	const invite = { id: 'i 1', to: { singerId: 'priya' }, expiresAt: '2026-12-05T22:40:00.000Z' };
	const sent = fake({ ok: true, data: { invite } });
	expect(await handOver('priya', sent.send)).toEqual(invite);
	expect(sent.seen).toEqual([['/api/room/host/handover', { to: 'priya' }]]);
	expect(await handOver('priya', fake({ ok: false, code: 'not_found', retryable: false }).send)).toBe('gone');
	expect(await handOver('priya', fake({ ok: false, code: 'stale', retryable: false }).send)).toBe('gone');
	expect(await handOver('priya', fake({ ok: false, code: 'internal', retryable: true }).send)).toBeNull();
	const del = fake({ ok: true, data: {} });
	expect(await cancelInvite('i 1', del.send)).toBe(true);
	expect(del.seen).toEqual([['/api/room/host/handover/i%201', undefined]]);
});

test('D-40: stop keeps what it had for the Undo, which posts it back as { restore }; 410 after 5 s is false', async () => {
	const del = fake({ ok: true, data: {} });
	const restore = await stopHost(host, del.send);
	expect(restore).toEqual({ locks: ['line'], all: false, since: host.since });
	expect(del.seen).toEqual([['/api/room/host', undefined]]);
	expect(await stopHost(host, fake({ ok: false, code: 'forbidden', retryable: false }).send)).toBeNull();
	const post = fake({ ok: true, data: { host } });
	expect(await restoreHost(restore!, post.send)).toBe(true);
	expect(post.seen).toEqual([['/api/room/host', { restore }]]);
	expect(await restoreHost(restore!, fake({ ok: false, code: 'undo_expired', retryable: false }).send)).toBe(false);
});

test('C-23 §2: ?state=lock-all&host=me keeps Lock everything on this phone; handover-pending waits on Priya', () => {
	const now = Date.parse('2026-12-05T22:41:00.000Z');
	const at = (states: string[], host?: 'me') =>
		buildFixture({ at: 'theo', states, overrides: host ? { host } : {} } as never, now).snapshot.room.host!;
	expect(at(['lock-all'], 'me')).toMatchObject({ by: { singerId: 'sam' }, all: true });
	const pending = at(['handover-pending'], 'me');
	expect(pending.by).toEqual({ singerId: 'sam' });
	expect(pending.invite).toMatchObject({ to: { singerId: 'priya' }, expiresAt: new Date(now + 120_000).toISOString() });
	// Without host=me, the state's own host keeps it.
	expect(at(['lock-all'])).toMatchObject({ by: { singerId: 'alex' }, all: true });
});
