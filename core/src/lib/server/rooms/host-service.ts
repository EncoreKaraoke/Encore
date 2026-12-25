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

/** `POST /api/room/host/ask { control }`: nudges the host's phones (`host.asked`). Nothing else is kept. */
export function askHost(app: RoomsDeps, singerId: string, control: unknown): HostResult<Record<string, never>> {
	if (control !== 'host' && !isControl(control)) return fail(400, 'bad_request');
	const host = app.rooms.host(app.activeRoomId);
	if (!host || host.by.singerId === singerId) return fail(403, 'forbidden');
	if (!app.rooms.invites.ask(app.activeRoomId, singerId, control, app.now(), ASK_COOLDOWN_MS))
		return fail(429, 'cooldown');
	const singer = app.singers.byId(singerId);
	const by = singer?.personId ? { singerId, personId: singer.personId } : { singerId };
	app.outbox.toSinger(host.by.singerId, { t: 'event', e: { kind: 'host.asked', by, control: control as AskTarget } });
	return { ok: true, data: {} };
}
