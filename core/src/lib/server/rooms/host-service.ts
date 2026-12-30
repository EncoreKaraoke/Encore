// D-40 on top of D-02: Take host with the Undo of Stop being host, the locks with Lock everything as a flag, and Ask
// the host. See docs/SERVER.md#the-room-host.
import {
	GRANTABLE_CONTROLS,
	ROOM_CONTROLS,
	isGrantable,
	type AskTarget,
	type GrantableControl,
	type HostState,
	type RoomControl
} from '../../contract/roles';
import type { ErrorCode } from '../../contract';
import type { RoomsDeps } from './deps';
import { perApp } from '../per-app';
import { voidInvites } from './handover';
import type { SingersDeps } from '../singers/deps';
import { roomMembership } from '../singers/join';

const iso = (ms: number) => new Date(ms).toISOString();

/** D-40: Stop being host can be undone this long, by the same singer. In this process only, like the signer's key. */
export const RESTORE_MS = 5_000;
/** D-40: one ask per person per target in this window; a second is `429 cooldown`. */
export const ASK_COOLDOWN_MS = 2 * 60_000;
/** #6162: an ask to take host left unanswered this long lets the asker take it (settings.md §4 "You can take it in
 *  2:00"), on the server's clock. */
export const TAKEOVER_MS = 2 * 60_000;
/** D-40: more host writes than this a minute per singer is `429 rate_limited`. */
const WRITES_PER_MINUTE = 20;

export type HostResult<T> =
	{ ok: true; data: T } | { ok: false; status: number; code: ErrorCode; detail?: Record<string, string> };
const fail = (status: number, code: ErrorCode, detail?: Record<string, string>) =>
	({ ok: false, status, code, ...(detail && { detail }) }) as const;

interface Stopped {
	locks: RoomControl[];
	all: boolean;
	since: number;
	until: number;
}
const stopped = perApp('host-service.stopped', () => new Map<string, Stopped>());
const writes = perApp('host-service.writes', () => new Map<string, number[]>());

/** Counts a host write; false past 20 a minute for this singer. */
export function takeHostWrite(app: RoomsDeps, singerId: string): boolean {
	const now = app.now();
	const all = writes(app);
	const recent = (all.get(singerId) ?? []).filter((t) => now - t < 60_000);
	if (recent.length >= WRITES_PER_MINUTE) return false;
	all.set(singerId, [...recent, now]);
	return true;
}

const isControl = (c: unknown): c is RoomControl => ROOM_CONTROLS.includes(c as RoomControl);

/** `POST /api/room/host { restore? }`. The current host again is the same state (idempotent). With `restore`, the
 *  singer who stopped within 5 s gets that exact state back, `since` unchanged; after it, `410 undo_expired`. */
export function takeHost(app: RoomsDeps, singerId: string, restore: unknown): HostResult<{ host: HostState }> {
	const room = app.activeRoomId;
	const was = app.rooms.host(room);
	if (was?.by.singerId === singerId) return { ok: true, data: { host: was } };
	if (was) return fail(409, 'host_taken', { host: was.by.singerId });
	const now = app.now();
	if (restore !== undefined) {
		const kept = stopped(app).get(singerId);
		if (!kept || kept.until <= now) return fail(410, 'undo_expired');
		stopped(app).delete(singerId);
		if (!app.rooms.restoreHost(room, singerId, kept))
			return fail(409, 'host_taken', { host: app.rooms.host(room)?.by.singerId ?? '' });
	} else {
		const { host, taken } = app.rooms.takeHost(room, singerId, now);
		if (taken) return fail(409, 'host_taken', { host: host.by.singerId });
	}
	const host = app.rooms.host(room)!;
	// An invite sent while the room had no host is not the new host's to answer for (#5311): it ends, its invitee told.
	voidInvites(app);
	app.outbox.roomChanged({ key: 'notice.host', by: host.by, at: iso(now) });
	return { ok: true, data: { host } };
}

/** `DELETE /api/room/host`: no host, and its locks and Lock everything go; the state is kept 5 s for Undo. */
export function stopHost(app: RoomsDeps, singerId: string): HostResult<Record<string, never>> {
	const room = app.activeRoomId;
	const host = app.rooms.host(room);
	if (host?.by.singerId !== singerId) return fail(403, 'forbidden');
	const now = app.now();
	stopped(app).set(singerId, {
		locks: host.locks,
		all: host.all,
		since: Date.parse(host.since),
		until: now + RESTORE_MS
	});
	// Their hand-over goes with hosting (D-02), and its invitee hears why (#4941).
	voidInvites(app);
	app.rooms.releaseHost(room);
	app.outbox.roomChanged({ key: 'notice.release', by: host.by, at: iso(now) });
	return { ok: true, data: {} };
}

/** `PUT /api/room/host/locks { locks, all }`. `all` is required and keeps `locks` as they are under it. */
export function setLocks(
	app: RoomsDeps,
	singerId: string,
	body: Record<string, unknown>
): HostResult<{ host: HostState }> {
	const room = app.activeRoomId;
	const was = app.rooms.host(room);
	if (was?.by.singerId !== singerId) return fail(403, 'forbidden');
	if (!Array.isArray(body.locks) || !body.locks.every(isControl) || typeof body.all !== 'boolean')
		return fail(400, 'bad_request');
	const locks = ROOM_CONTROLS.filter((c) => (body.locks as RoomControl[]).includes(c));
	app.rooms.setHostLocks(room, locks, { all: body.all });
	const host = app.rooms.host(room)!;
	// One `notice.lock` per newly locked control, `what` naming it, and `what: 'all'` when Lock everything turns on;
	// opening tells nobody but the deltas.
	const at = iso(app.now());
	const added: string[] = locks.filter((c) => !was.locks.includes(c));
	if (body.all && !was.all) added.push('all');
	if (added.length || locks.length !== was.locks.length || body.all !== was.all)
		app.outbox.roomChanged(...added.map((what) => ({ key: 'notice.lock' as const, by: host.by, what, at })));
	return { ok: true, data: { host } };
}

/** `PUT /api/room/people/{id}/grants { controls }` (#6222): the host lets this person use exactly `controls` through
 *  a lock. The host only (`403`); `controls` only `skip` and `sound` (`400`); never the host themselves (`400`, they
 *  hold everything); someone in the room (`404`). The whole set each time, so a repeat is the same state. */
export function setGrants(
	app: RoomsDeps & SingersDeps,
	singerId: string,
	targetId: string,
	body: Record<string, unknown>
): HostResult<{ controls: GrantableControl[] }> {
	const room = app.activeRoomId;
	if (app.rooms.host(room)?.by.singerId !== singerId) return fail(403, 'forbidden');
	if (!Array.isArray(body.controls) || !body.controls.every(isGrantable)) return fail(400, 'bad_request');
	if (targetId === singerId) return fail(400, 'bad_request');
	// In the room as People lists them, here or away: someone who left or was removed is not.
	const { here, away } = roomMembership(app, room);
	if (![...here, ...away].some((s) => s.id === targetId)) return fail(404, 'not_found');
	const controls = GRANTABLE_CONTROLS.filter((c) => (body.controls as GrantableControl[]).includes(c));
	app.rooms.setGrants(room, targetId, controls);
	// No notice: the room hears nothing; the host's phones and the person's own see it in the next frame.
	app.outbox.roomChanged();
	return { ok: true, data: { controls } };
}

/** When this person may take host from `host` (#6162), on the server's clock: 2 minutes after their ask to take it,
 *  if they asked this host (after its `since`), have not cancelled, and the host has not answered with a hand-over
 *  invite to them since. Null when no ask qualifies. Whether they are device-proven is the caller's to check. */
function takeoverAt(app: RoomsDeps, singerId: string, host: HostState): number | null {
	const room = app.activeRoomId;
	const ask = app.rooms.invites.hostAsk(room, singerId);
	if (!ask || ask.cancelled || ask.at < Date.parse(host.since)) return null;
	if (app.rooms.invites.invitedSince(room, host.by.singerId, singerId, ask.at)) return null;
	return ask.at + TAKEOVER_MS;
}

/** `POST /api/room/host { takeover: true }` (#6162): take host from a host who left an ask to take it unanswered for
 *  2 minutes. Only a device-proven kept person (`proven`: the session's person matches this phone's kept device),
 *  never a session cookie alone. The host goes by the release path (their hand-over voided, locks and grants gone),
 *  then the taker holds it with nothing locked; the room, the old host's phones too, hears `notice.host`. */
export function takeOver(app: RoomsDeps, singerId: string, proven: boolean): HostResult<{ host: HostState }> {
	const room = app.activeRoomId;
	const was = app.rooms.host(room);
	if (!was) return fail(409, 'stale');
	if (was.by.singerId === singerId) return { ok: true, data: { host: was } };
	if (!proven) return fail(403, 'forbidden');
	const at = takeoverAt(app, singerId, was);
	if (at === null) return fail(409, 'host_taken', { host: was.by.singerId });
	const now = app.now();
	if (now < at) return fail(429, 'cooldown', { takeAt: iso(at) });
	// One synchronous step on bun:sqlite: nobody else can take the room between the release and the take.
	voidInvites(app);
	app.rooms.releaseHost(room);
	const { host, taken } = app.rooms.takeHost(room, singerId, now);
	if (taken) return fail(409, 'host_taken', { host: host.by.singerId });
	app.rooms.invites.endHostAsk(room, singerId, { drop: true });
	app.outbox.roomChanged({ key: 'notice.host', by: host.by, at: iso(now) });
	return { ok: true, data: { host } };
}

/** `POST /api/room/host/ask { control }`: nudges the host's phones (`host.asked`). For `control: 'host'`, a
 *  device-proven asker (`proven`) also gets `takeAt`, when they may take host (#6162); a cooldown carries it again in
 *  `detail`, so a reload counts from the same time. */
export function askHost(
	app: RoomsDeps,
	singerId: string,
	control: unknown,
	proven = false
): HostResult<{ takeAt?: string }> {
	if (control !== 'host' && !isControl(control)) return fail(400, 'bad_request');
	const host = app.rooms.host(app.activeRoomId);
	if (!host || host.by.singerId === singerId) return fail(403, 'forbidden');
	const takeAt = () => {
		const at = control === 'host' && proven ? takeoverAt(app, singerId, host) : null;
		return at === null ? {} : { takeAt: iso(at) };
	};
	if (!app.rooms.invites.ask(app.activeRoomId, singerId, control, app.now(), ASK_COOLDOWN_MS)) {
		const again = takeAt();
		return fail(429, 'cooldown', again.takeAt ? again : undefined);
	}
	const singer = app.singers.byId(singerId);
	const by = singer?.personId ? { singerId, personId: singer.personId } : { singerId };
	app.outbox.toSinger(host.by.singerId, { t: 'event', e: { kind: 'host.asked', by, control: control as AskTarget } });
	return { ok: true, data: takeAt() };
}

/** `DELETE /api/room/host/ask` (#6162): take back the ask to take host. It no longer leads to a takeover; the
 *  cooldown stays. Idempotent. */
export function cancelAsk(app: RoomsDeps, singerId: string): HostResult<Record<string, never>> {
	app.rooms.invites.endHostAsk(app.activeRoomId, singerId);
	return { ok: true, data: {} };
}
