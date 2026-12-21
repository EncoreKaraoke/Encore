// D-02/D-40 hand-over: the host (or anyone, while the room has none) invites one person to be host; the invitee accepts
// or declines within 2 minutes, or the host cancels. The invite is a `host_invites` row, decided by the server's clock;
// both phones' state (`HostState.invite`, `MeView.hostInvite`) is rebuilt from it. See docs/SERVER.md#the-room-host.

import type { HostInvite, HostState, MyHostInvite } from '../../contract/roles';
import type { ErrorCode } from '../../contract';
import type { RoomsDeps } from './deps';
import type { SingersDeps } from '../singers/deps';
import { roomMembership } from '../singers/join';
import type { InviteRow } from './invite-repository';

const iso = (ms: number) => new Date(ms).toISOString();

export type HandoverResult<T> = { ok: true; data: T } | { ok: false; status: number; code: ErrorCode };
const fail = (status: number, code: ErrorCode): { ok: false; status: number; code: ErrorCode } => ({
	ok: false,
	status,
	code
});

/** The pending invite as the host's phone (`invite`) and the invitee's (`mine`, for `to`) see it; empty when none. */
export function inviteViews(app: RoomsDeps): { invite?: HostInvite; to?: string; mine?: MyHostInvite } {
	const row = app.rooms.invites.pendingInvite(app.activeRoomId, app.now());
	if (!row) return {};
	const expiresAt = iso(row.expiresAt);
	return {
		invite: { id: row.id, to: { singerId: row.toSingerId }, expiresAt },
		to: row.toSingerId,
		mine: { id: row.id, from: { singerId: row.askedBy }, expiresAt }
	};
}

/** Tell whoever sent it how it ended (C-23's toasts), host or not. */
function tellInviter(app: RoomsDeps, row: InviteRow, answer: 'declined' | 'expired'): void {
	app.outbox.toSinger(row.askedBy, {
		t: 'event',
		e: { kind: 'host.invite-answer', id: row.id, answer, by: { singerId: row.toSingerId } }
	});
}

/** The invite ran out: settle it, tell the inviter, and clear both phones' state. A no-op once it was answered. */
export function expireInvite(app: RoomsDeps, id: string): boolean {
	const row = app.rooms.invites.inviteById(id);
	if (!row || !app.rooms.invites.settleInvite(id, 'expired')) return false;
	tellInviter(app, row, 'expired');
	app.outbox.roomChanged();
	return true;
}

/** D-02: the pending invite ends because someone left or hosting ended; call it before `releaseHost`, which would end
 *  it unsaid. Each side still there hears it as `expireInvite` tells it (#4941): the inviter that it expired (C-23's
 *  toast), the invitee that it no longer holds (`reason: 'stale'`, C-25's toast). With `singerId`, only an invite to
 *  or from them (who left). The caller's own broadcast clears both phones' state. */
export function voidInvites(app: RoomsDeps, singerId?: string): void {
	const row = app.rooms.invites.pendingInvite(app.activeRoomId, app.now());
	if (!row || (singerId && row.toSingerId !== singerId && row.askedBy !== singerId)) return;
	if (!app.rooms.invites.settleInvite(row.id, row.toSingerId === singerId ? 'expired' : 'cancelled')) return;
	// The inviter hears only an invitee leaving; one whose own hosting ended knows why.
	if (row.toSingerId === singerId) tellInviter(app, row, 'expired');
	if (row.toSingerId !== singerId)
		app.outbox.toSinger(row.toSingerId, {
			t: 'event',
			e: { kind: 'host.invite-cancelled', id: row.id, reason: 'stale', from: { singerId: row.askedBy } }
		});
}

/** `POST /api/room/host/handover { to }`. Replaces a pending invite (its invitee hears `host.invite-cancelled`); tells
 *  the new invitee (`host.invite`); both phones' state carries it until it is answered, cancelled or expires. */
// Asking whether the invitee is here reads the singers' own deps.
export function sendInvite(
	app: RoomsDeps & SingersDeps,
	fromId: string,
	to: unknown
): HandoverResult<{ invite: HostInvite }> {
	if (typeof to !== 'string' || !to) return fail(400, 'bad_request');
	if (to === fromId) return fail(400, 'bad_request');
	const host = app.rooms.host(app.activeRoomId);
	if (host && host.by.singerId !== fromId) return fail(403, 'forbidden');
	// Only someone in the room now (here or away): not a singer who left, was removed or went home.
	const { here, away } = roomMembership(app, app.activeRoomId);
	if (![...here, ...away].some((s) => s.id === to)) return fail(404, 'not_found');
	const replaced = app.rooms.invites.pendingInvite(app.activeRoomId, app.now());
	const row = app.rooms.invites.invite(app.activeRoomId, host ? fromId : null, fromId, to, app.now());
	if (replaced)
		app.outbox.toSinger(replaced.toSingerId, { t: 'event', e: { kind: 'host.invite-cancelled', id: replaced.id } });
	app.outbox.toSinger(to, {
		t: 'event',
		e: { kind: 'host.invite', id: row.id, from: { singerId: fromId }, expiresAt: iso(row.expiresAt) }
	});
	// The server decides expiry; the phones' countdown is display only.
	setTimeout(() => expireInvite(app, row.id), row.expiresAt - app.now()).unref?.();
	app.outbox.roomChanged();
	return { ok: true, data: { invite: { id: row.id, to: { singerId: to }, expiresAt: iso(row.expiresAt) } } };
}

/** `DELETE /api/room/host/handover/{id}`: whoever sent it takes it back, the host or anyone in a hostless room; the
 *  invitee's sheet closes. Still theirs once they are no longer host: its accept is `409 stale` by then, so taking it
 *  back only closes that sheet. */
export function cancelInvite(app: RoomsDeps, singerId: string, id: string): HandoverResult<Record<string, never>> {
	const row = app.rooms.invites.inviteById(id);
	if (!row || row.roomId !== app.activeRoomId) return fail(404, 'not_found');
	if (row.askedBy !== singerId) return fail(403, 'forbidden');
	if (row.status !== 'pending' || app.now() >= row.expiresAt) {
		expireInvite(app, id);
		return fail(410, 'invite_expired');
	}
	if (!app.rooms.invites.settleInvite(id, 'cancelled')) return fail(410, 'invite_expired');
	app.outbox.toSinger(row.toSingerId, { t: 'event', e: { kind: 'host.invite-cancelled', id } });
	app.outbox.roomChanged();
	return { ok: true, data: {} };
}

/** `POST …/handover/{id}/accept|decline`. Only the invitee answers; an answer past `expires_at`, or to an invite
 *  already settled, is `410 invite_expired`; one whose inviter is no longer the host is `409 stale`. A decline tells
 *  the inviter (`host.invite-answer`); an accept is told by `room.patch { host }` and `notice.hostNow`. */
export function answerInvite(
	app: RoomsDeps,
	singerId: string,
	id: string,
	answer: 'accept' | 'decline'
): HandoverResult<{ host?: HostState }> {
	const row = app.rooms.invites.inviteById(id);
	if (!row || row.roomId !== app.activeRoomId) return fail(404, 'not_found');
	if (row.toSingerId !== singerId) return fail(403, 'forbidden');
	const now = app.now();
	if (row.status !== 'pending') return fail(410, 'invite_expired');
	if (now >= row.expiresAt) {
		expireInvite(app, id);
		return fail(410, 'invite_expired');
	}
	if (answer === 'decline') {
		app.rooms.invites.settleInvite(id, 'declined');
		tellInviter(app, row, 'declined');
		app.outbox.roomChanged();
		return { ok: true, data: {} };
	}
	// The hand-over is the inviter's: if hosting moved since (or someone took a hostless room), it is void.
	const host = app.rooms.host(app.activeRoomId);
	if ((host?.by.singerId ?? null) !== row.fromSingerId) {
		app.rooms.invites.settleInvite(id, 'expired');
		app.outbox.roomChanged();
		return fail(409, 'stale');
	}
	if (!app.rooms.invites.settleInvite(id, 'accepted')) return fail(410, 'invite_expired');
	const next = host
		? app.rooms.handHost(app.activeRoomId, singerId, now)
		: app.rooms.takeHost(app.activeRoomId, singerId, now).host;
	app.outbox.roomChanged({ key: 'notice.hostNow', by: next.by, at: iso(now) });
	return { ok: true, data: { host: next } };
}
