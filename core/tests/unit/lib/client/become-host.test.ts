// ENC-HOST-425 (C-25 §5, §7, D-02, D-40): the invite's countdown, its answers as outcomes, and the Now bar's dot.
import { expect, test } from 'bun:test';
import { answerInvite, closedInviteState, inviteLeftSec, openInviteGone } from '$lib/client/host/become-host';
import { dotOf } from '$lib/client/nowbar/from-party';

test('C-25 §7: the countdown rounds up and never goes below 0', () => {
	const at = Date.parse('2026-12-05T22:42:00Z');
	expect(inviteLeftSec('2026-12-05T22:42:00Z', at - 102_000)).toBe(102);
	expect(inviteLeftSec('2026-12-05T22:42:00Z', at - 1_400)).toBe(2);
	expect(inviteLeftSec('2026-12-05T22:42:00Z', at + 5_000)).toBe(0);
});

test('C-25 §5: a ×-closed invite toasts only on a real timeout, never when cancelled, answered elsewhere or replaced', () => {
	const closed = { id: 'inv-1', expiresAt: '2026-12-05T22:42:00Z' };
	const at = Date.parse(closed.expiresAt);
	// Still the live invite: waits, then expires on the clock.
	expect(closedInviteState(closed, 'inv-1', at - 60_000, false)).toBe('waiting');
	expect(closedInviteState(closed, 'inv-1', at, false)).toBe('expired');
	// Gone from MeView well before its time (host cancelled, answered on another phone): no toast.
	expect(closedInviteState(closed, null, at - 60_000, false)).toBe('gone');
	// Replaced by a newer invite: no toast for the old one.
	expect(closedInviteState(closed, 'inv-2', at - 60_000, false)).toBe('gone');
	// Cleared by the server's own expiry, which lands at `expiresAt`, a moment before this phone's tick: a timeout.
	expect(closedInviteState(closed, null, at - 500, false)).toBe('expired');
	// Accepted on another phone in its last 2 s: this phone's singer is the host now, so no expired toast (#3747 review).
	expect(closedInviteState(closed, null, at - 500, true)).toBe('gone');
});

test("#3744: an open invite gone near its end, on core's clock, is its expiry; earlier it was cancelled", () => {
	const at = Date.parse('2026-12-05T22:42:00Z');
	expect(openInviteGone('2026-12-05T22:42:00Z', at - 60_000, false)).toBe('gone');
	expect(openInviteGone('2026-12-05T22:42:00Z', at - 2_001, false)).toBe('gone');
	// Core's expiry lands at `expiresAt`; the phone's estimate of core's clock may trail it by the delta's trip.
	expect(openInviteGone('2026-12-05T22:42:00Z', at - 1_500, false)).toBe('expired');
	expect(openInviteGone('2026-12-05T22:42:00Z', at + 500, false)).toBe('expired');
	// Accepted on another phone in its last 2 s (the #3747 review): the new host sees no Expired view.
	expect(openInviteGone('2026-12-05T22:42:00Z', at - 1_500, true)).toBe('gone');
	expect(openInviteGone('2026-12-05T22:42:00Z', at + 500, true)).toBe('gone');
});

test('C-25 §6, §7: accept and decline post to the invite, and each refusal is its outcome', async () => {
	const seen: string[] = [];
	const host = { by: { singerId: 's-sam' }, since: '', locks: [], all: false };
	const reply = (r: unknown) => async (path: string) => (seen.push(path), r) as never;
	expect(await answerInvite('inv 1', 'accept', reply({ ok: true, data: { host } }))).toEqual({
		kind: 'accepted',
		host
	});
	expect(await answerInvite('inv-1', 'decline', reply({ ok: true, data: {} }))).toEqual({ kind: 'declined' });
	expect(seen).toEqual(['/api/room/host/handover/inv%201/accept', '/api/room/host/handover/inv-1/decline']);
	const err = (code: string) => reply({ ok: false, code, retryable: false });
	expect(await answerInvite('i', 'accept', err('invite_expired'))).toEqual({ kind: 'expired' });
	for (const code of ['stale', 'forbidden', 'not_found'])
		expect(await answerInvite('i', 'accept', err(code)), code).toEqual({ kind: 'void' });
	expect(await answerInvite('i', 'accept', err('internal'))).toEqual({ kind: 'failed' });
	expect(await answerInvite('i', 'accept', err('network'))).toEqual({ kind: 'failed' });
});

test('C-25 §6: an unanswered invite is the handle dot, over the locks, until it expires; none while you sing', () => {
	const nowMs = Date.parse('2026-12-05T22:40:00Z');
	const base = {
		meId: 's-sam',
		host: { by: { singerId: 's-alex' }, since: '', locks: ['skip' as const], all: false },
		hostName: 'Alex',
		toFix: 0,
		started: true,
		singing: false,
		nowMs
	};
	const invite = { id: 'inv-1', expiresAt: '2026-12-05T22:41:42Z' };
	expect(dotOf({ ...base, invite })).toEqual({ key: 'host-invite:inv-1', reason: 'Alex wants to make you the host' });
	expect(dotOf({ ...base, invite, nowMs: nowMs + 200_000 })?.key).toBe('lock:s-alex:skip');
	expect(dotOf({ ...base, invite, singing: true })).toBeNull();
	expect(dotOf(base)?.key).toBe('lock:s-alex:skip');
});
