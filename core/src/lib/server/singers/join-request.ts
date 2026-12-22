// D-33: the join preview and the join write, behind `GET /api/join/{code}` and `POST /api/join`. The routes are thin;
// this is where who you are is read (from cookies only), and where a repeated `opId` gets its first answer back.
// See docs/SERVER.md#joining.

import { createHash } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { CODE_LENGTH, type ErrorCode, type Slot } from '../../contract';
import type { JoinPreview, JoinRequest, JoinResult } from '../../contract/join';
import type { EncoreApp } from '../app';
import type { NightEndDeps } from '../nights/deps';
import type { RoomsDeps } from '../rooms/deps';
import type { SingersDeps, SingersRoomDeps } from './deps';
import { AddressBucket } from '../people/accounts';
import { fixturesBuilt, isLoopbackAddress } from '../loopback';
import { perApp } from '../per-app';
import { rotateDevice } from '../people/keep';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE } from '../people/device-cookie';
import { meViewOf } from '../realtime';
import { inviteViews } from '../rooms/handover';
import { hostNow } from '../rooms/room-gate';
import type { Room } from '../rooms/repository';
import { endedView, settleNightEnd } from '../nights/night-end';
import { leaveRoom, nightEndedFor } from './leave';
import { noteRejoin } from './remove';
import type { StoredSinger } from './repository';
import { SESSION_COOKIE } from './session-token';
import {
	CodeExpiredError,
	doJoin,
	NameTakenError,
	NameTooLongError,
	RoomFullError,
	roomFull,
	roomMembership,
	suggestSlot,
	takenSlots
} from './join';

type Req = { request: Request; url: URL; locals: App.Locals };
type Jar = Pick<Cookies, 'get' | 'set'>;
/** A returning join may first take last night's seat out of the room (`leaveRoom`). */
type JoinDeps = NightEndDeps & SingersRoomDeps & Pick<EncoreApp, 'syncRoom'>;

/** A refusal: the status, the D-01 code, and the detail D-33 names for it. */
export interface JoinRefusal {
	status: number;
	code: ErrorCode;
	detail?: Record<string, string>;
	retryAfter?: number;
}

/** The room a code names, or the refusal: `404 not_found`, `410 code_expired` for a rotated-away code (D-19), or
 *  `410 room_ended` while the active room's End the night waits out its Undo (D-39, #5302). */
function roomOf(app: NightEndDeps, code: string): Room | JoinRefusal {
	// An End the night whose Undo ran out expires its code now, even if its timer never fired (D-23).
	settleNightEnd(app);
	const room = app.rooms.byCode(code);
	if (room?.id === app.activeRoomId && endedView(app)) return { status: 410, code: 'room_ended' };
	if (room) return room;
	if (app.rooms.byPreviousCode(code)) return { status: 410, code: 'code_expired' };
	return { status: 404, code: 'not_found' };
}
const refused = (r: Room | JoinRefusal): r is JoinRefusal => 'status' in r;

/** This phone's own singer in this room (still here or away, not gone), from its session cookie alone
 *  (`locals.caller.session`), or null. One from before End the night's close (a phone online through it) is not
 *  tonight's: Join again gives the phone a new singer (#4740). */
function cookieSinger(app: SingersDeps, me: StoredSinger | undefined, roomId: string): StoredSinger | null {
	if (!me || me.roomId !== roomId) return null;
	const { here, away } = roomMembership(app, roomId, { lastNight: true });
	return [...here, ...away].some((s) => s.id === me.id) ? me : null;
}

/** D-33: 30 previews a minute per address (DL-BLD-35), one back every 2 s. */
export const PREVIEW_PER_MINUTE = 30;
const previewBucket = perApp(
	'join.previewBucket',
	() => new AddressBucket(PREVIEW_PER_MINUTE, 60_000 / PREVIEW_PER_MINUTE)
);

// D-33, DL-BLD-35: joins per address, with the log-in's own bucket size and refill (`BUCKET_SIZE` tries, one back
// every `BUCKET_REFILL_MS`), in a bucket of its own so a join burst never spends someone's log-in tries.
const joinLimit = perApp('join.limit', () => ({ bucket: new AddressBucket(), proxyWarned: false }));

/** Take one join try for this address: null to go ahead, or the `429 rate_limited` refusal with `Retry-After`. A
 *  peer on this machine (loopback) is not limited: it can already read the database, and a phone never arrives as
 *  loopback, over the LAN or through Docker's port mapping. That is also how the probe core's phones all join. A
 *  loopback request carrying a forwarding header is a proxy on this machine relaying phones, so it is limited. Only a
 *  fixture build has the exemption at all: in a release build a same-box proxy that drops those headers would make
 *  every phone loopback (#3934 review). */
export function joinRateLimit(app: Pick<EncoreApp, 'now'>, address: string, request: Request): JoinRefusal | null {
	const limit = joinLimit(app);
	if (isLoopbackAddress(address)) {
		const proxied = request.headers.has('x-forwarded-for') || request.headers.has('forwarded');
		if (!proxied && fixturesBuilt()) return null;
		if (proxied && !limit.proxyWarned) {
			limit.proxyWarned = true;
			console.warn(
				'[core] joins arrive through a proxy on this machine, so every phone shares one join limit: set ADDRESS_HEADER (docs/SERVER.md#joining)'
			);
		}
	}
	const b = limit.bucket;
	if (b.take(address, app.now())) return null;
	return { status: 429, code: 'rate_limited', retryAfter: b.retryAfter(address, app.now()) };
}

/** `GET /api/join/{code}`. `you` comes only from this request's cookies; nothing the client sends can produce it. */
export function joinPreview(app: NightEndDeps, code: string, address: string, req: Req): JoinPreview | JoinRefusal {
	const bucket = previewBucket(app);
	if (!bucket.take(address, app.now()))
		return { status: 429, code: 'rate_limited', retryAfter: bucket.retryAfter(address, app.now()) };
	// After the bucket, so a malformed code spends a preview like any other (#5036).
	if (code.length !== CODE_LENGTH) return { status: 400, code: 'bad_request' };
	const room = roomOf(app, code);
	if (refused(room)) return room;
	const { here, away } = roomMembership(app, room.id);
	const members = [...here, ...away];
	const device = req.locals.caller.device;
	const mine = cookieSinger(app, req.locals.caller.session, room.id);
	const you = device
		? { name: device.person.displayName, slot: device.person.slot }
		: mine
			? { name: mine.displayName, slot: mine.slot }
			: undefined;
	const ownIds = new Set([
		...(mine ? [mine.id] : []),
		...(device ? app.singers.byPerson(device.person.id).map((s) => s.id) : [])
	]);
	const { full, cap } = roomFull(app, room.id, device?.person.id ?? mine?.personId ?? undefined);
	const onStage = app.state.entries.find((e) => e.id === app.state.playback.currentEntryId);
	const singing = room.id === app.activeRoomId && onStage ? app.singers.byId(onStage.singerId) : null;
	return {
		// shortcut: rooms have no name yet (no 03 §3 item adds `rooms.name`).
		party: '',
		here: here.filter((s) => !ownIds.has(s.id)).length,
		...(singing && { now: { firstName: singing.displayName.split(/\s+/)[0] ?? singing.displayName } }),
		names: members.map((s) => s.displayName),
		taken: takenSlots(members),
		suggestedSlot: suggestSlot(members.map((s) => s.slot)),
		...(you && { you }),
		full: full && !(mine && !nightEndedFor(app, mine)),
		cap
	};
}

/** 10 min, as D-20's op ledger: a retry after a lost response gets the first answer and makes no second singer. */
export const JOIN_OP_MS = 10 * 60_000;
const JOIN_OPS_MAX = 2_000;
interface Answered {
	at: number;
	/** Who asked and what: only the same caller, body and cookies get this answer (and its token) again. */
	caller: string;
	token: string;
	result: JoinResult;
}

/** The address, the body, and every cookie that could prove a returning join, hashed. An `opId` alone is no
 *  credential: a retry after a lost response sends all of this unchanged, anyone else does not. */
function callerOf(body: JoinRequest, cookies: Jar, address: string): string {
	const proof = [SESSION_COOKIE, DEVICE_COOKIE, DEVICE_COOKIE_SECURE].map((n) => cookies.get(n) ?? '');
	const asked = [body.code, body.returning === true, body.name ?? '', body.slot ?? ''];
	return createHash('sha256')
		.update(JSON.stringify([address, asked, proof]))
		.digest('hex');
}
const answeredByApp = perApp('join.answered', () => new Map<string, Answered>());
function answered(app: Pick<EncoreApp, 'now'>): Map<string, Answered> {
	const m = answeredByApp(app);
	const now = app.now();
	// Insertion order is time order: drop the expired from the front, and the oldest past the cap.
	for (const [id, a] of m) {
		if (now - a.at < JOIN_OP_MS && m.size <= JOIN_OPS_MAX) break;
		m.delete(id);
	}
	return m;
}

/** What a join hands back: the result, and the session token the route sets as `encore_singer`. */
export type Joined = { ok: true; result: JoinResult; token: string } | ({ ok: false } & JoinRefusal);

function meOfSinger(
	app: SingersDeps & RoomsDeps,
	singer: { id: string; displayName: string; slot: Slot; personId?: string | null }
) {
	const me = meViewOf(singer, hostNow(app), app.now(), inviteViews(app));
	return singer.personId ? { ...me, personId: singer.personId, kept: true } : me;
}

/** `POST /api/join`. A first-time join mints a singer; a returning one is proved by this phone's cookies only (R1). */
export function join(app: JoinDeps, body: JoinRequest, cookies: Jar, req: Req, address: string): Joined {
	const caller = callerOf(body, cookies, address);
	const memo = answered(app).get(body.opId);
	// An answer whose session has ended since (Leave, Remove) is no answer to replay: the join runs again.
	const seen = memo && app.singers.bySessionToken(memo.token) ? memo : undefined;
	// A different caller with the same opId is a fresh request; the first answer stays the first caller's. A phone
	// already holding the answer's token (its Set-Cookie landed, its body was lost) is that caller: nothing leaks.
	if (seen && (seen.caller === caller || cookies.get(SESSION_COOKIE) === seen.token)) {
		// A retry after a lost response: a kept phone still holds the device token the first answer rotated away, and
		// reading it inside its grace re-sends the current one, as the lost response would have.
		if (body.returning) void req.locals.caller.device;
		return { ok: true, result: seen.result, token: seen.token };
	}
	const room = roomOf(app, body.code);
	if (refused(room)) return { ok: false, ...room };

	let joined: { result: JoinResult; token: string };
	if (body.returning) {
		// The kept person first: their return rotates the device and ends a copied night. Only a phone that is no kept
		// device, but already one of tonight's singers here, keeps its seat as it is.
		const device = req.locals.caller.device;
		const mine = device ? null : cookieSinger(app, req.locals.caller.session, room.id);
		if (mine && !nightEndedFor(app, mine)) {
			joined = { result: { me: meOfSinger(app, mine) }, token: cookies.get(SESSION_COOKIE)! };
		} else if (mine) {
			// #4740: last night's seat leaves the room, and the phone joins tonight under its name and colour. That seat
			// holds no name or spot tonight (#4811), and could do nothing tonight, so a refused join loses nothing.
			leaveRoom(app, mine);
			const r = tryJoin(app, { displayName: mine.displayName, slot: mine.slot, code: body.code });
			if (!r.ok) return r;
			joined = { result: { me: meOfSinger(app, r.singer) }, token: r.singer.sessionToken };
		} else if (device) {
			const r = tryJoin(app, {
				displayName: device.person.displayName,
				slot: device.person.slot,
				code: body.code,
				personId: device.person.id,
				rotating: !device.viaGrace
			});
			// A fresh device token on every return, so a copied cookie works only until the owner's next join.
			rotateDevice(app, cookies, device, req);
			if (!r.ok) return r;
			joined = {
				result: { me: meOfSinger(app, { ...r.singer, personId: device.person.id }) },
				token: r.singer.sessionToken
			};
		} else {
			return { ok: false, status: 401, code: 'not_joined' };
		}
	} else {
		const r = tryJoin(app, { displayName: body.name!, slot: body.slot!, code: body.code });
		if (!r.ok) return r;
		joined = { result: { me: meOfSinger(app, r.singer) }, token: r.singer.sessionToken };
	}
	if (joined.token !== cookies.get(SESSION_COOKIE)) noteRejoin(app, cookies.get(SESSION_COOKIE));
	if (!seen) answered(app).set(body.opId, { at: app.now(), caller, ...joined });
	return { ok: true, ...joined };
}

/** `doJoin`, its throws turned into D-33's refusals. */
function tryJoin(
	app: Parameters<typeof doJoin>[0],
	input: Parameters<typeof doJoin>[1]
): { ok: true; singer: ReturnType<typeof doJoin>['singer'] } | ({ ok: false } & JoinRefusal) {
	try {
		return { ok: true, singer: doJoin(app, input).singer };
	} catch (e) {
		if (e instanceof NameTakenError)
			return { ok: false, status: 409, code: 'duplicate', detail: { name: e.takenName } };
		if (e instanceof RoomFullError)
			return { ok: false, status: 409, code: 'room_full', detail: { cap: String(e.cap) } };
		if (e instanceof CodeExpiredError) return { ok: false, status: 410, code: 'code_expired' };
		if (e instanceof NameTooLongError) return { ok: false, status: 400, code: 'bad_request' };
		throw e;
	}
}
