// ENC-HOST-423 (C-23 §3, §7, §11; D-02, D-40): the switches' order and what each sends, the page's writes, and the
// fixture states its parity pairs use.
import { expect, test } from 'bun:test';
import { ROOM_CONTROLS, type HostState } from '$lib/contract/roles';
import type { ApiResult } from '$lib/party/api';
import {
	LOCK_ORDER,
	cancelInvite,
	handOver,
	lineLock,
	putGrants,
	putLocks,
	restoreHost,
	rowLock,
	stopHost,
	WHO_ROWS,
	withGrant,
	withLock
} from '$lib/client/host/host-controls';
import { buildFixture } from '$lib/server/dev/fixtures';

const host: HostState = { by: { singerId: 'sam' }, since: '2026-12-05T22:35:00.000Z', locks: ['line'], all: false };

test('ENC-NGW-005: the Line Lock off under Lock everything opens the line only; every other lock stays single', () => {
	const off = lineLock({ locks: [], all: true }, false);
	expect(off.all).toBe(false);
	expect(off.locks).toEqual(ROOM_CONTROLS.filter((c) => c !== 'line'));
	expect(lineLock({ locks: ['skip'], all: false }, true)).toEqual({
		locks: withLock(['skip'], 'line', true),
		all: false
	});
	expect(lineLock({ locks: ['skip', 'line'], all: false }, false)).toEqual({ locks: ['skip'], all: false });
	expect(lineLock({ locks: [], all: true }, true)).toEqual({ locks: ['line'], all: true });
});

test('AT-SET-21: Who can do what has seven rows over the ten controls, each once; Change settings holds four', () => {
	expect(WHO_ROWS.map((r) => r.id)).toEqual(['skip', 'playback', 'sound', 'line', 'settings', 'people', 'night']);
	expect(WHO_ROWS.flatMap((r) => r.controls).sort()).toEqual([...ROOM_CONTROLS].sort());
	expect(WHO_ROWS.find((r) => r.id === 'settings')?.controls).toEqual(['settings', 'screens', 'crates', 'phases']);
});

test('AT-SET-21/22: a row sets its controls together; Anyone under Lock everything opens that row and ends it', () => {
	const change = ['settings', 'screens', 'crates', 'phases'] as const;
	expect(rowLock({ locks: ['skip'], all: false }, change, true)).toEqual({
		locks: ROOM_CONTROLS.filter((c) => c === 'skip' || (change as readonly string[]).includes(c)),
		all: false
	});
	expect(rowLock({ locks: ['skip', 'settings', 'crates'], all: false }, change, false)).toEqual({
		locks: ['skip'],
		all: false
	});
	const off = rowLock({ locks: [], all: true }, change, false);
	expect(off.all).toBe(false);
	expect(off.locks).toEqual(ROOM_CONTROLS.filter((c) => !(change as readonly string[]).includes(c)));
	// Host under Lock everything changes nothing but the single lock underneath it.
	expect(rowLock({ locks: [], all: true }, ['skip'], true)).toEqual({ locks: ['skip'], all: true });
});

/** A fake request that records what was sent and answers `reply`. */
function fake<T>(reply: ApiResult<T>) {
	const seen: [string, unknown][] = [];
	const send = async <U>(path: string, body?: unknown) => {
		seen.push([path, body]);
		return reply as unknown as ApiResult<U>;
	};
	return { seen, send };
}

test('C-23 §3: ten switches in the page’s order, every room control once, Key and guide third (DL-BLD-318)', () => {
	expect(LOCK_ORDER).toEqual([
		'skip',
		'playback',
		'sound',
		'line',
		'settings',
		'phases',
		'crates',
		'screens',
		'people',
		'night'
	]);
	expect([...LOCK_ORDER].sort()).toEqual([...ROOM_CONTROLS].sort());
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

test('#6222 C-11 Sam can: a switch sends the person whole set; a refusal throws so the row rolls back', async () => {
	expect(withGrant([], 'sound', true)).toEqual(['sound']);
	expect(withGrant(['sound'], 'skip', true)).toEqual(['skip', 'sound']);
	expect(withGrant(['skip', 'sound'], 'skip', false)).toEqual(['sound']);
	const ok = fake({ ok: true, data: { controls: ['skip'] } });
	expect(await putGrants('sam 1', ['skip'], ok.send)).toEqual(['skip']);
	expect(ok.seen).toEqual([['/api/room/people/sam%201/grants', { controls: ['skip'] }]]);
	const refused = fake({ ok: false, code: 'forbidden', retryable: false });
	expect(putGrants('sam', [], refused.send)).rejects.toMatchObject({ code: 'forbidden' });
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
