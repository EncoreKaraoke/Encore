// A pure-ish handler so it unit-tests without HTTP; the route is a thin wrapper around it.

import { graceMsOf, isWaiting, type Singer, type Slot } from '../../contract';
import { guestNameKey, NAME_MAX } from '../../contract/join';
import { singerSlots } from '../../design/tokens';
import type { EncoreApp } from '../app';
import type { Room } from '../rooms/repository';
import { publicSinger, storedDisplayName } from './repository';
import { endOtherSessions } from '../people/keep';

export interface JoinInput {
	displayName: string;
	/** The chosen colour slot (D-27). Absent = the room suggests one at join time. */
	slot?: Slot;
	/** Room join code (TV QR or typed). Absent = the core's single active room ({@link EncoreApp.activeRoomId}); present = that room specifically — an unknown code is refused, never silently defaulted, so a mistyped code can't drop a guest into the wrong party. */
	code?: string;
	/** The kept person this phone returns as, read by the route from the device cookie only. */
	personId?: string;
	/** The device token rotates with this join, so every other night of the person ends, online ones too (#1250). */
	rotating?: boolean;
}

export interface JoinResult {
	singer: Singer;
	/** The room this join landed in — the room identity the session then carries. */
	roomId: string;
}

/** A new name over `NAME_MAX` (UTF-16 code units, D-34): the join's own limit, held here as well as in the request
 *  parser, so no caller can mint a singer the rename would refuse. */
export class NameTooLongError extends Error {
	constructor() {
		super(`display name over ${NAME_MAX} characters`);
	}
}

/** Thrown when the requested display name is already held by someone still in the room. The message IS guest copy — `/api/join` returns it as `error` and JoinLanding renders it verbatim into `.err[role=alert]`, so it must read as a sentence with a next step, not developer text. `takenName` stays for callers and logs. */
export class NameTakenError extends Error {
	// NOT called `name`: Error owns that, and shadowing it stringifies the error as the singer's name.
	readonly takenName: string;
	constructor(takenName: string) {
		super('That name is taken — try another.');
		this.takenName = takenName;
	}
}

/** D-19: the code named a room that has since rotated it. `POST /api/join` answers `410 code_expired`, never the new
 *  code. */
export class CodeExpiredError extends Error {
	constructor() {
		super('That code has changed.');
	}
}

/** Thrown when a join names a room code that resolves to no room (`404 not_found`). */
export class RoomNotFoundError extends Error {
	readonly code: string;
	constructor(code: string) {
		super(`No room is using the code ${code}.`);
		this.code = code;
	}
}

/** Thrown when the party already holds its cap of phones (D-18). `cap` is the number every surface shows. */
export class RoomFullError extends Error {
	readonly cap: number;
	constructor(cap: number) {
		super('This party is full.');
		this.cap = cap;
	}
}

/** Most phones in one party: `ENCORE_MAX_PHONES` when set, else the admin's setting. 0 = no cap (D-18, R7). */
export function phoneCap(app: EncoreApp): number {
	return maxPhonesFromEnv() ?? app.settings.getGlobal().maxPhones;
}

/** `ENCORE_MAX_PHONES` when it holds a whole number; the admin's setting is then read-only (R7). */
export function maxPhonesFromEnv(): number | null {
	const env = process.env.ENCORE_MAX_PHONES?.trim();
	return env && /^\d+$/.test(env) ? Number(env) : null;
}

/**
 * Whether a join would be refused, for `POST /api/join` and the preview alike (D-18). Everyone not gone holds a spot;
 * a kept person coming back to a seat they still hold is never refused.
 */
export function roomFull(app: EncoreApp, roomId: string, personId?: string): { full: boolean; cap: number } {
	const cap = phoneCap(app);
	if (cap === 0) return { full: false, cap };
	const { here, away } = roomMembership(app, roomId);
	const held = new Set([...here, ...away].map((s) => s.id));
	const holdsSeat = !!personId && app.singers.byPerson(personId).some((s) => s.roomId === roomId && held.has(s.id));
	return { full: !holdsSeat && held.size >= cap, cap };
}

/** Case- and whitespace-insensitive, because "dana" and "Dana " are the same person to everyone else; and blind to
 *  zero-width marks and decomposed accents, which look the same too (#3820). */
const nameKey = (name: string): string => guestNameKey(storedDisplayName(name));

/** Codes are minted uppercase (see RoomRepository's CODE_ALPHABET), but a guest types one off a TV, so accept any case and surrounding whitespace and canonicalise to the stored form before lookup. */
const normalizeRoomCode = (code: string): string => code.trim().toUpperCase();

/** What `listPublic` projects onto the wire: no session token, no roomId. */
type Member = Omit<Singer, 'sessionToken'>;

/**
 * Split by whether the phone is reachable. `assertNameFree` refuses a name held by anyone not `gone` — the
 * grace window's point is that a locked phone does not hand your name to the next guest. Read ONCE here so
 * `assertNameFree` and the join preview (`GET /api/join/{code}`) cannot disagree about who is in the room; `here` comes first, so a
 * caller naming only a few people names reachable ones first. A singer from before End the night's close (a phone
 * online through it) is not tonight's: it holds no name and no spot (#4811). `lastNight` keeps them, for the one
 * caller that must find such a seat to replace it (Join again, #4740).
 */
export function roomMembership(
	app: EncoreApp,
	roomId: string,
	o: { lastNight?: boolean } = {}
): { here: Member[]; away: Member[] } {
	const graceMs = graceMsOf(app.settings.getRoom(roomId).presenceGraceMinutes);
	const now = app.now();
	const online = new Set(app.presence.online());
	const closed = o.lastNight ? null : app.nights.closedAt(roomId);
	const here: Member[] = [];
	const away: Member[] = [];
	for (const s of app.singers.listPublic(roomId)) {
		if (closed !== null && s.joinedAt < closed) continue;
		if (online.has(s.id)) {
			here.push(s);
			continue;
		}
		// Not connected: in the room only while the grace clock runs, or while holding a turn.
		if (app.presence.stateOf(s.id, now, graceMs, hasPendingSongs(app, s.id)) !== 'gone') away.push(s);
	}
	return { here, away };
}

/**
 * Scoped to MEMBERSHIP, not the table: `singers` is append-only and file-backed, so an unqualified unique
 * check claims a name FOREVER. Membership returns the name to the pool once its owner is gone and holds it
 * through the grace window otherwise. `except` is a RENAME's own id, or a returning person's own nights.
 */
export function assertNameFree(
	app: EncoreApp,
	roomId: string,
	name: string,
	except?: string | ReadonlySet<string>
): void {
	const key = nameKey(name);
	const skip = (id: string) => (typeof except === 'string' ? id === except : !!except?.has(id));
	// Through `roomMembership`, so the set this refuses from IS the set the join preview describes.
	const { here, away } = roomMembership(app, roomId);
	const clash = [...here, ...away].some((s) => !skip(s.id) && nameKey(s.displayName) === key);
	if (clash) throw new NameTakenError(name);
}

/** #5300: a `gone` seat gave its name back to the pool and its place back to the cap. Once someone takes that name
 *  (a join, a rename, a restore), or the room's last place, the seat's session ends, so its phone is no one here and
 *  joins again (G-01/G-03), where both are checked. Run after the taking. A seat from before End the night's close
 *  is left to Join again (#4740); a seat gone only to a restart keeps its session while nobody takes its name. */
export function endLostSeats(app: EncoreApp, roomId: string, name: string): void {
	const { here, away } = roomMembership(app, roomId);
	const members = new Set([...here, ...away].map((s) => s.id));
	const cap = phoneCap(app);
	const filled = cap > 0 && members.size >= cap;
	const key = nameKey(name);
	const closed = app.nights.closedAt(roomId);
	for (const s of app.singers.listPublic(roomId)) {
		if (members.has(s.id) || (closed !== null && s.joinedAt < closed)) continue;
		if (filled || nameKey(s.displayName) === key) app.singers.endSession(s.id);
	}
}

/** #5377: a `gone` seat's phone that comes back takes a place again only while one is free. Asked at its socket's join
 *  (ws/room.ts) and before Add all books turns over HTTP (a turn in the line keeps a seat, so it would get past this). Two gone seats back after a join filled the gaps would put the room over its cap (D-18), so a
 *  seat that no longer fits has its session ended here, and its phone joins again (G-01/G-03). False when it ended.
 *  A member (here, or away in its grace) always fits; a seat from before End the night's close is left to Join
 *  again (#4740), as in {@link endLostSeats}. */
export function seatFits(app: EncoreApp, singer: { id: string; roomId: string; joinedAt: number }): boolean {
	const cap = phoneCap(app);
	if (cap <= 0) return true;
	const closed = app.nights.closedAt(singer.roomId);
	if (closed !== null && singer.joinedAt < closed) return true;
	const { here, away } = roomMembership(app, singer.roomId);
	if (here.length + away.length < cap || [...here, ...away].some((s) => s.id === singer.id)) return true;
	app.singers.endSession(singer.id);
	return false;
}

/**
 * The person's earlier nights in this room whose queued turns a proven return takes over (docs/SERVER.md#kept-people).
 * Empty while one of them is singing: the room is watching that turn, so the join waits for it as before. Only the
 * active room's queue lives in `app.state`.
 */
function ownQueuedNights(app: EncoreApp, roomId: string, personId: string): Set<string> {
	if (roomId !== app.activeRoomId) return new Set();
	const mine = new Set(
		app.singers
			.byPerson(personId)
			.filter((s) => s.roomId === roomId)
			.map((s) => s.id)
	);
	const entries = app.state.entries.filter((e) => mine.has(e.singerId));
	if (entries.some((e) => e.status === 'playing')) return new Set();
	return new Set(entries.filter(isWaiting).map((e) => e.singerId));
}

/** Whether this singer still holds a turn — the thing that keeps their grace clock unstarted. */
function hasPendingSongs(app: EncoreApp, singerId: string): boolean {
	return app.state.entries.some((e) => e.singerId === singerId && (isWaiting(e) || e.status === 'playing'));
}

/** An explicit code names one room and an unknown one is REFUSED, never silently defaulted; no code lands
 *  in the active room. Resolved before anything is created, so a bad code leaves no orphaned singer row. */
function resolveJoinRoom(app: EncoreApp, rawCode: string): Room {
	if (rawCode) {
		const code = normalizeRoomCode(rawCode);
		const room = app.rooms.byCode(code);
		if (room) return room;
		if (app.rooms.byPreviousCode(code)) throw new CodeExpiredError();
		throw new RoomNotFoundError(rawCode);
	}
	const room = app.rooms.byId(app.activeRoomId);
	// The active room is minted at boot, so this is a guard rather than a path.
	if (!room) throw new Error('no active room');
	return room;
}

const SLOTS = Array.from({ length: singerSlots }, (_, i) => (i + 1) as Slot);

export const isSlot = (v: unknown): v is Slot =>
	Number.isInteger(v) && (v as number) >= 1 && (v as number) <= singerSlots;

/** The server's pick (D-27, R9): the lowest free slot, else the least-used one, the lower on a tie. */
export function suggestSlot(held: readonly Slot[]): Slot {
	const uses = new Map(SLOTS.map((s) => [s, 0]));
	for (const s of held) uses.set(s, (uses.get(s) ?? 0) + 1);
	return SLOTS.reduce((best, s) => (uses.get(s)! < uses.get(best)! ? s : best));
}

/** Who holds each slot in the room, the first to take it (R4A-19: one name), for the join preview. */
export function takenSlots(members: readonly Pick<Member, 'slot' | 'displayName' | 'joinedAt'>[]) {
	const taken: Partial<Record<Slot, string>> = {};
	for (const m of [...members].sort((a, b) => a.joinedAt - b.joinedAt)) taken[m.slot] ??= m.displayName;
	return taken;
}

/**
 * The slot a singer gets, at join AND on a profile edit, so the two cannot disagree. A requested slot is kept even
 * when someone holds it (R9). With none, the server suggests one. `exceptId` leaves the editing singer's own slot out.
 */
export function resolveSingerSlot(
	app: EncoreApp,
	roomId: string,
	requested: { slot?: unknown },
	exceptId?: string
): Slot {
	if (isSlot(requested.slot)) return requested.slot;
	const members = roomMembership(app, roomId);
	return suggestSlot([...members.here, ...members.away].filter((s) => s.id !== exceptId).map((s) => s.slot));
}

/** Validate + create a singer, then broadcast singer:joined. Throws on invalid input. */
export function doJoin(app: EncoreApp, input: JoinInput): JoinResult {
	const room = resolveJoinRoom(app, (input.code ?? '').trim());

	const name = (input.displayName ?? '').trim();
	if (!name) throw new Error('display name required');
	// A returning person keeps the name they already have; only a new name is held to the limit.
	if (!input.personId && name.length > NAME_MAX) throw new NameTooLongError();
	const { full, cap } = roomFull(app, room.id, input.personId);
	if (full) throw new RoomFullError(cap);
	// On the current token every earlier night ends, a copied singer cookie's included. A grace retry only replaces
	// its own night that never got going (no socket, no turn), so a stale copy cannot sign the owner out.
	if (input.personId && input.rotating) {
		endOtherSessions(app, input.personId, '');
	} else if (input.personId) {
		const online = new Set(app.presence.online());
		for (const s of app.singers.byPerson(input.personId)) {
			if (s.roomId !== room.id || online.has(s.id) || hasPendingSongs(app, s.id)) continue;
			app.singers.endSession(s.id);
			app.presence.forget(s.id);
			app.releaseSinger?.(s.id);
		}
	}
	const takeover = input.personId && input.rotating ? ownQueuedNights(app, room.id, input.personId) : new Set<string>();
	// In-room uniqueness: a name is free if no one still in THIS room holds it, the returning person's own nights aside.
	assertNameFree(app, room.id, name, takeover);
	// Resolved HERE, inside one synchronous handler, so phones that read the same room preview still get distinct
	// slots: each join sees every join before it.
	const slot = resolveSingerSlot(app, room.id, input);

	const singer = app.singers.create(name, slot, app.now(), room.id, input.personId ?? null);
	if (takeover.size && app.state.handOverQueued(takeover, singer.id)) app.syncRoom?.();

	// Registered RIGHT NOW (connect then disconnect, an away-ish state), so the name is held across the gap
	// between this HTTP response and the WebSocket opening, without claiming a live socket. The real WS
	// `connect` promotes them, an explicit `leave` frees the name, and the sweep expires them otherwise.
	app.presence.connect(singer.id);
	app.presence.disconnect(singer.id, app.now());
	endLostSeats(app, room.id, name);

	// This broadcast reaches EVERY socket in the room, including a cookie-less spectator, and `singer`
	// carries the session token — the whole auth axis — so it MUST be stripped before the wire.
	app.publish({ type: 'singer:joined', singer: publicSinger(singer) });
	return { singer, roomId: room.id };
}
