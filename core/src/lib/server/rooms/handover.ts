// D-02 hand-over: the host (or anyone, while the room has none) invites one person to be host; the invitee accepts
// or declines within 2 minutes. The invite is a `host_invites` row, decided by the server's clock. See
// docs/SERVER.md#the-room-host. shortcut: the invite on the snapshot, Cancel, and the answer event back to the
// inviter are D-40 (ENC-API-140).

import type { HostInvite, HostState } from '../../contract/roles';
import type { ErrorCode } from '../../contract';
import type { EncoreApp } from '../app';

const iso = (ms: number) => new Date(ms).toISOString();

export type HandoverResult<T> = { ok: true; data: T } | { ok: false; status: number; code: ErrorCode };
const fail = (status: number, code: ErrorCode): { ok: false; status: number; code: ErrorCode } => ({
	ok: false,
	status,
	code
});

/** `POST /api/room/host/handover { to }`. Replaces a pending invite; tells only the invitee (`host.invite`). */
export function sendInvite(app: EncoreApp, fromId: string, to: unknown): HandoverResult<{ invite: HostInvite }> {
	if (typeof to !== 'string' || !to) return fail(400, 'bad_request');
	if (to === fromId) return fail(400, 'bad_request');
	const host = app.rooms.host(app.activeRoomId);
	if (host && host.by.singerId !== fromId) return fail(403, 'forbidden');
	if (app.singers.byId(to)?.roomId !== app.activeRoomId) return fail(404, 'not_found');
	const row = app.rooms.invite(app.activeRoomId, host ? fromId : null, to, app.now());
	app.toSinger?.(to, {
		t: 'event',
		e: { kind: 'host.invite', id: row.id, from: { singerId: fromId }, expiresAt: iso(row.expiresAt) }
	});
	return { ok: true, data: { invite: { id: row.id, to: { singerId: to }, expiresAt: iso(row.expiresAt) } } };
}

/** `POST …/handover/{id}/accept|decline`. Only the invitee answers; an answer past `expires_at`, or to an invite
 *  already settled, is `410 invite_expired`; one whose inviter is no longer the host is `409 stale`. */
export function answerInvite(
	app: EncoreApp,
	singerId: string,
	id: string,
	answer: 'accept' | 'decline'
): HandoverResult<{ host?: HostState }> {
	const row = app.rooms.inviteById(id);
	if (!row || row.roomId !== app.activeRoomId) return fail(404, 'not_found');
	if (row.toSingerId !== singerId) return fail(403, 'forbidden');
	const now = app.now();
	if (row.status !== 'pending') return fail(410, 'invite_expired');
	if (now >= row.expiresAt) {
		app.rooms.settleInvite(id, 'expired');
		return fail(410, 'invite_expired');
	}
	if (answer === 'decline') {
		app.rooms.settleInvite(id, 'declined');
		return { ok: true, data: {} };
	}
	// The hand-over is the inviter's: if hosting moved since (or someone took a hostless room), it is void.
	const host = app.rooms.host(app.activeRoomId);
	if ((host?.by.singerId ?? null) !== row.fromSingerId) {
		app.rooms.settleInvite(id, 'expired');
		return fail(409, 'stale');
	}
	if (!app.rooms.settleInvite(id, 'accepted')) return fail(410, 'invite_expired');
	const next = host
		? app.rooms.handHost(app.activeRoomId, singerId, now)
		: app.rooms.takeHost(app.activeRoomId, singerId, now).host;
	app.roomChanged?.({ key: 'notice.hostNow', by: next.by, at: iso(now) });
	return { ok: true, data: { host: next } };
}
