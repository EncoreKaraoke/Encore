// Room repository: a party is named by an `id` (the internal handle the rest of the rooms chain scopes playback/queue/singers to) and a `code` (short, human-typeable join code, phone/QR). Deliberately minimal and foundational — creates a room and looks one up by code; per-room playback/queue/singer scoping builds ON this table being real. Kept out of $lib/contract on purpose: the wire contract carries no Room today, and room work is scoped not to cross the shared package boundary.

import { randomInt } from 'node:crypto';
import { and, asc, eq, isNull, ne, or } from 'drizzle-orm';
import type { DB } from '../db/index';
import { readOnce } from '../db/row-cache';
import { hostAsks, hostInvites, nights, queueEntries, roomLocks, rooms } from '../db/schema';
import { openNight, type OpenNight } from '../nights/open-night';
import { ulid, CODE_ALPHABET, CODE_LENGTH } from '../../contract';
import { ROOM_CONTROLS, type HostState, type PersonRef, type RoomControl } from '../../contract/roles';
import type { Phase, PhasePending } from '../../contract/state';
import { fixturesOn } from '../loopback';

// The join-code vocabulary lives in $lib/contract/room-code, so the phone's six-segment entry rejects exactly the characters this server rejects, with no second copy to drift.

/** A persisted room. Shape mirrors the `rooms` table row. */
export interface Room {
	id: string;
	code: string;
	createdAt: number;
}

const CODE_LETTERS = CODE_ALPHABET.replace(/[0-9]/g, '');
const CODE_DIGITS = CODE_ALPHABET.replace(/[A-Z]/g, '');
const CODE_LETTER_COUNT = 4;

/** Mint a random join code in D-19's shape: 4 letters then 2 digits, all from CODE_ALPHABET (no O, I, L, 0 or 1). */
export function mintRoomCode(): string {
	let code = '';
	for (let i = 0; i < CODE_LENGTH; i++) {
		const from = i < CODE_LETTER_COUNT ? CODE_LETTERS : CODE_DIGITS;
		code += from[randomInt(from.length)];
	}
	return code;
}

/** The public room columns: the seat holder stays off every {@link Room}, since only the TV seat reads it. */
const ROOM = { id: rooms.id, code: rooms.code, createdAt: rooms.createdAt };

export class RoomRepository {
	#db: DB;
	/** The clock a write with no time of its own (a phase change) opens the room's night at. */
	#now: () => number;
	constructor(db: DB, now: () => number = Date.now) {
		this.#db = db;
		this.#now = now;
	}

	/** The whole `rooms` row, kept until a write to `rooms` (db/row-cache.ts): every per-room getter below reads it. */
	#row(id: string) {
		return readOnce(this.#db, `rooms:${id}`, () => this.#db.select().from(rooms).where(eq(rooms.id, id)).all()[0]);
	}

	/** The room's locked controls in ROOM_CONTROLS order, kept like {@link #row}; a hand-written unknown one is dropped. */
	#locks(id: string): RoomControl[] {
		const rows = readOnce(this.#db, `room_locks:${id}`, () =>
			this.#db.select({ control: roomLocks.control }).from(roomLocks).where(eq(roomLocks.roomId, id)).all()
		);
		return ROOM_CONTROLS.filter((c) => rows.some((r) => r.control === c));
	}

	/** Replace the room's locks with exactly `locks`. */
	#setLocks(id: string, locks: readonly RoomControl[]): void {
		this.#db.delete(roomLocks).where(eq(roomLocks.roomId, id)).run();
		if (locks.length)
			this.#db
				.insert(roomLocks)
				.values([...new Set(locks)].map((control) => ({ roomId: id, control })))
				.run();
	}

	/** Whether a room other than `roomId` has turn `turnId` in its line on disk: phones mint turn ids (#5706). */
	turnHeldElsewhere(roomId: string, turnId: string): boolean {
		return !!this.#db
			.select({ id: queueEntries.id })
			.from(queueEntries)
			.where(and(eq(queueEntries.id, turnId), ne(queueEntries.roomId, roomId)))
			.get();
	}

	/** Create a room, minting an `id` and a unique join `code`. Retries on a code collision (the `rooms_code_idx` unique constraint) so the caller always gets a room whose code is genuinely free; throws only after exhausting retries, since a persistent failure there is a bug, not a normal path. `mintCode` is injectable so the retry branch is deterministically testable. */
	create(now: number, opts: { attempts?: number; mintCode?: () => string } = {}): Room {
		const attempts = opts.attempts ?? 5;
		const mint = opts.mintCode ?? mintRoomCode;
		let lastErr: unknown;
		for (let i = 0; i < attempts; i++) {
			const room: Room = { id: ulid(now), code: mint(), createdAt: now };
			try {
				this.#db
					.insert(rooms)
					.values({ ...room, codeExpiresAt: now + CODE_IDLE_MS })
					.run();
				return room;
			} catch (err) {
				// A UNIQUE violation on the code means we drew a code already in use: draw again. Anything else is a real error and should surface immediately.
				if (!isUniqueViolation(err)) throw err;
				lastErr = err;
			}
		}
		throw new Error(`could not mint a free room code after ${attempts} attempts`, { cause: lastErr });
	}

	/** The single active party for this core: boot mints exactly one room (the identity phones join and the QR advertises), so this returns it, minting one on first boot. A caller wanting a SPECIFIC room resolves by code instead. Oldest-first so a box with multiple rows still resolves to the room it has been advertising, not a newer one after restart. */
	ensureActive(now: number): Room {
		const existing = this.#db.select(ROOM).from(rooms).orderBy(asc(rooms.createdAt)).all()[0];
		if (existing) return existing;
		return this.create(now);
	}

	/** Look a room up by its join code, or null if no room carries it. */
	byCode(code: string): Room | null {
		if (!code) return null;
		return this.#db.select(ROOM).from(rooms).where(eq(rooms.code, code)).all()[0] ?? null;
	}

	/** Look a room up by its internal id, or null. */
	byId(id: string): Room | null {
		if (!id) return null;
		const row = this.#row(id);
		return row ? { id: row.id, code: row.code, createdAt: row.createdAt } : null;
	}

	/** The screen holding this room's TV seat, or null when it is free. See $lib/server/rooms/tv-seat. */
	tvSeat(id: string): string | null {
		return this.#row(id)?.tvSeat ?? null;
	}

	setTvSeat(id: string, tvSeat: string | null): void {
		this.#db.update(rooms).set({ tvSeat }).where(eq(rooms.id, id)).run();
	}

	/** The room's TV (the seat's `roomTv`), or null before one is named. See $lib/server/rooms/tv-seat. */
	roomTv(id: string): string | null {
		return this.#row(id)?.roomTv ?? null;
	}

	setRoomTv(id: string, roomTv: string | null): void {
		this.#db.update(rooms).set({ roomTv }).where(eq(rooms.id, id)).run();
	}

	/** D-19: a new code for the room. The old one is kept as `previousCode` (a join with it is told it expired, and the
	 *  TV shows it struck for 10 min); sessions are untouched, so phones already in stay in. Retries a code collision. */
	rotateCode(id: string, now: number, mintCode: () => string = mintRoomCode): Room | null {
		const room = this.byId(id);
		if (!room) return null;
		for (let i = 0; i < 5; i++) {
			const code = mintCode();
			if (code === room.code) continue;
			try {
				this.#db
					.update(rooms)
					.set({
						code,
						previousCode: room.code,
						previousCodeUntil: now + PREVIOUS_CODE_MS,
						codeExpiresAt: now + CODE_IDLE_MS
					})
					.where(eq(rooms.id, id))
					.run();
				return { ...room, code };
			} catch (err) {
				if (!isUniqueViolation(err)) throw err;
			}
		}
		throw new Error('could not mint a free room code for the rotation');
	}

	/** The room an expired code used to name, or null. Never the room's current code. */
	byPreviousCode(code: string): Room | null {
		if (!code) return null;
		return this.#db.select(ROOM).from(rooms).where(eq(rooms.previousCode, code)).all()[0] ?? null;
	}

	/** Someone is here: the code lives another 12 h from now. */
	keepCodeAlive(id: string, now: number): void {
		this.#db
			.update(rooms)
			.set({ codeExpiresAt: now + CODE_IDLE_MS })
			.where(eq(rooms.id, id))
			.run();
	}

	codeState(id: string): {
		codeExpiresAt: number | null;
		previousCode: string | null;
		previousCodeUntil: number | null;
	} {
		const row = this.#row(id);
		return {
			codeExpiresAt: row?.codeExpiresAt ?? null,
			previousCode: row?.previousCode ?? null,
			previousCodeUntil: row?.previousCodeUntil ?? null
		};
	}

	/** The room's stored opt-in host (D-02), or null when the room has none. `away` is not stored: `hostNow()`
	 *  (room-gate.ts) adds it from presence, and `invite` is added per socket from {@link pendingInvite}. */
	host(id: string): HostState | null {
		const row = this.#row(id);
		if (!row?.hostSingerId) return null;
		return {
			by: { singerId: row.hostSingerId },
			since: new Date(row.hostSince ?? 0).toISOString(),
			locks: this.#locks(id),
			all: row.hostLockAll
		};
	}

	/** Make `singerId` host again with the state they stopped with (D-40 Undo), `since` unchanged. Only into a room with
	 *  no host, like {@link takeHost}. */
	restoreHost(
		id: string,
		singerId: string,
		r: { locks: readonly RoomControl[]; all: boolean; since: number }
	): boolean {
		return this.#db.transaction(() => {
			const rows = this.#db
				.update(rooms)
				.set({ hostSingerId: singerId, hostSince: r.since, hostLockAll: r.all })
				.where(and(eq(rooms.id, id), isNull(rooms.hostSingerId)))
				.returning({ id: rooms.id })
				.all();
			if (rows.length) this.#setLocks(id, r.locks);
			return rows.length > 0;
		});
	}

	/** Take host for `singerId`. One host per room: the UPDATE only lands on a room with none, so two at once can't both
	 *  win. The current host taking it again is a no-op that keeps `since`. */
	takeHost(id: string, singerId: string, now: number): { host: HostState; taken: boolean } {
		this.#db.transaction(() => {
			const taken = this.#db
				.update(rooms)
				.set({ hostSingerId: singerId, hostSince: now, hostLockAll: false })
				.where(and(eq(rooms.id, id), isNull(rooms.hostSingerId)))
				.returning({ id: rooms.id })
				.all();
			if (taken.length) this.#setLocks(id, []);
		});
		const host = this.host(id)!;
		return { host, taken: host.by.singerId !== singerId };
	}

	/** Lock exactly these controls, and Lock everything on or off (it keeps the single locks); taking host locked none. */
	setHostLocks(id: string, locks: readonly RoomControl[], { all = false }: { all?: boolean } = {}): void {
		this.#db.transaction(() => {
			this.#db.update(rooms).set({ hostLockAll: all }).where(eq(rooms.id, id)).run();
			this.#setLocks(id, locks);
		});
	}

	/** No host, and its locks go with it. */
	releaseHost(id: string): void {
		this.#db.transaction(() => {
			this.#db
				.update(rooms)
				.set({ hostSingerId: null, hostSince: null, hostLockAll: false })
				.where(eq(rooms.id, id))
				.run();
			this.#setLocks(id, []);
		});
		// Every pending hand-over goes with the host (D-02).
		this.endInvites(id, 'cancelled');
	}

	/** The room's open night (#5429), whose row keeps the night's phase, Start, End and One more song. */
	#night(id: string) {
		return openNight(this.#db, id);
	}

	/** Writes `set` to the room's open night. With none, `at` opens one, not yet begun (the next night's row, as
	 *  `NightLog.nightOf` names it); without `at` there is nothing to write (a clear on a night with none of it). */
	#setNight(id: string, set: Partial<OpenNight>, at?: number): void {
		const night = this.#night(id)?.id;
		if (night) return void this.#db.update(nights).set(set).where(eq(nights.id, night)).run();
		if (at === undefined || !this.#row(id)) return;
		this.#db
			.insert(nights)
			.values({ id: ulid(at), roomId: id, startedAt: at, status: 'open', ...set })
			.run();
	}

	/** The room's stored phase (D-22). `since` is ms; a night that never switched reads the room's creation. */
	phase(id: string): StoredPhase {
		const row = this.#row(id);
		if (!row) return { phase: 'warmup', mode: 'auto', lastCall: false, since: 0 };
		const n = this.#night(id);
		return {
			phase: n?.phase ?? 'warmup',
			mode: n?.phaseMode ?? 'auto',
			lastCall: n?.lastCall ?? false,
			since: n?.phaseSince ?? row.createdAt,
			...(n?.phaseHeld && { held: JSON.parse(n.phaseHeld) as PhasePending })
		};
	}

	setPhase(id: string, patch: Partial<StoredPhase>): void {
		const { phase, mode, lastCall, since, held } = patch;
		this.#setNight(
			id,
			{
				...(phase && { phase }),
				...(mode && { phaseMode: mode }),
				...(lastCall !== undefined && { lastCall }),
				...(since !== undefined && { phaseSince: since }),
				...(held !== undefined && { phaseHeld: held && JSON.stringify(held) })
			},
			since ?? this.#now()
		);
	}

	/** Hand host to `singerId` (an accepted invite): `since` restarts, and the room's locks stay as they were. */
	handHost(id: string, singerId: string, now: number): HostState {
		this.#db.update(rooms).set({ hostSingerId: singerId, hostSince: now }).where(eq(rooms.id, id)).run();
		return this.host(id)!;
	}

	/** A new hand-over invite. One per room: a pending one is replaced (it becomes `cancelled`). `from` is null when
	 *  the room had no host, a plain invite to take it; `askedBy` is who sent it either way. */
	invite(roomId: string, from: string | null, askedBy: string, to: string, now: number): InviteRow {
		this.endInvites(roomId, 'cancelled');
		const row: InviteRow = {
			id: ulid(now),
			roomId,
			fromSingerId: from,
			askedBy,
			toSingerId: to,
			createdAt: now,
			expiresAt: now + HOST_INVITE_MS,
			status: 'pending'
		};
		this.#db.insert(hostInvites).values(row).run();
		return row;
	}

	/** The room's pending, unexpired invite (one per room), which both phones' state is rebuilt from (D-40, AR-04). */
	pendingInvite(roomId: string, now: number): InviteRow | null {
		const row = this.#db
			.select()
			.from(hostInvites)
			.where(and(eq(hostInvites.roomId, roomId), eq(hostInvites.status, 'pending')))
			.all()[0] as InviteRow | undefined;
		return row && now < row.expiresAt ? row : null;
	}

	/** Record an ask about `control` unless this person asked about it within `windowMs`. @returns whether it counts. */
	ask(roomId: string, singerId: string, control: string, now: number, windowMs: number): boolean {
		const key = and(eq(hostAsks.roomId, roomId), eq(hostAsks.singerId, singerId), eq(hostAsks.control, control));
		const last = this.#db.select({ at: hostAsks.at }).from(hostAsks).where(key).all()[0];
		if (last && now - last.at < windowMs) return false;
		this.#db
			.insert(hostAsks)
			.values({ roomId, singerId, control, at: now })
			.onConflictDoUpdate({ target: [hostAsks.roomId, hostAsks.singerId, hostAsks.control], set: { at: now } })
			.run();
		return true;
	}

	inviteById(id: string): InviteRow | null {
		return (this.#db.select().from(hostInvites).where(eq(hostInvites.id, id)).all()[0] as InviteRow) ?? null;
	}

	/** Settle one invite; only a pending one moves. @returns whether it was pending. The read and the write are one
	 *  synchronous step on bun:sqlite, so two answers cannot both see it pending. */
	settleInvite(id: string, status: Exclude<InviteStatus, 'pending'>): boolean {
		if (this.inviteById(id)?.status !== 'pending') return false;
		this.#db.update(hostInvites).set({ status }).where(eq(hostInvites.id, id)).run();
		return true;
	}

	/** End a room's pending invites, or only those to or from `singerId` (who left). */
	endInvites(roomId: string, status: 'cancelled' | 'expired', singerId?: string): void {
		const pending = and(eq(hostInvites.roomId, roomId), eq(hostInvites.status, 'pending'));
		// `asked_by` covers `from_singer_id`: a host's hand-over is asked by that host.
		const who = singerId ? or(eq(hostInvites.toSingerId, singerId), eq(hostInvites.askedBy, singerId)) : undefined;
		this.#db
			.update(hostInvites)
			.set({ status })
			.where(who ? and(pending, who) : pending)
			.run();
	}

	/** The featured crate (D-09): its id, and the singer who featured it by hand (null: the phase did). */
	featured(id: string): { crateId: string | null; by: string | null } {
		const row = this.#row(id);
		return { crateId: row?.featuredCrateId ?? null, by: row?.featuredCrateId ? (row.featuredBy ?? null) : null };
	}

	setFeatured(id: string, crateId: string | null, by: string | null, now: number): void {
		this.#db
			.update(rooms)
			.set({ featuredCrateId: crateId, featuredBy: crateId ? by : null, featuredAt: crateId ? now : null })
			.where(eq(rooms.id, id))
			.run();
	}

	/** D-23: when the night was ended, while its Undo is open (the open night is `ending`); null otherwise. */
	endedAt(id: string): number | null {
		return this.#night(id)?.endingAt ?? null;
	}

	/** D-23/D-39: End now (`ending`, with who ended it) or its Undo (`open` again, with nobody). */
	setEndedAt(id: string, at: number | null, by: PersonRef | null = null): void {
		const who = at === null ? null : by;
		this.#setNight(
			id,
			{
				status: at === null ? 'open' : 'ending',
				endingAt: at,
				// `''` is nobody (a One more song whose asker's phone was deleted), never a participant id.
				endedBySingerId: who?.singerId || null,
				endedByPersonId: who?.personId ?? null,
				endedPaused: false
			},
			at ?? undefined
		);
	}

	/** The close's last step: the ending night is closed, and the next one starts with none of its live state. A
	 *  snapshot mid-close may have closed it already and opened the next (open-night.ts), which stays open. */
	closeNight(id: string): void {
		const night = this.#night(id);
		if (night?.status === 'ending')
			this.#db.update(nights).set({ status: 'closed', endingAt: null }).where(eq(nights.id, night.id)).run();
	}

	/** D-23: the end paused the song on stage, so its Undo plays it on (#4085). Cleared by every `setEndedAt`. */
	endedPaused(id: string): boolean {
		return this.#night(id)?.endedPaused ?? false;
	}

	setEndedPaused(id: string, paused: boolean): void {
		this.#setNight(id, { endedPaused: paused });
	}

	/** D-39: who ended the night, kept with `ending_at`. */
	endedBy(id: string): PersonRef | null {
		const r = this.#night(id);
		return r?.status === 'ending' && r.endedBySingerId
			? { singerId: r.endedBySingerId, ...(r.endedByPersonId ? { personId: r.endedByPersonId } : {}) }
			: null;
	}

	/** D-39: when Start the party was pressed, or null. */
	startedAt(id: string): number | null {
		return this.#night(id)?.partyStartedAt ?? null;
	}

	/** Sets `party_started_at` once; false when it was set already (two Starts at once: the second is stale). The read
	 *  and the write are one synchronous step on bun:sqlite, as `settleInvite`'s are. */
	start(id: string, at: number): boolean {
		if (this.startedAt(id) !== null) return false;
		this.#setNight(id, { partyStartedAt: at }, at);
		return true;
	}

	/** D-39 "One more song, then end": the turn, who asked (a singer, null once their phone is deleted: the request
	 *  stays, blanked) and when; null when none. */
	endAfter(id: string): { turnId: string; bySingerId: string | null; at: number } | null {
		const r = this.#night(id);
		return r?.endAfterTurnId && r.endAfterAt !== null
			? { turnId: r.endAfterTurnId, bySingerId: r.endAfterBySingerId, at: r.endAfterAt }
			: null;
	}

	/** A new or moved One more song turn hasn't reached the stage yet, so this clears `end_after_staged_at` too. */
	setEndAfter(id: string, v: { turnId: string; bySingerId: string | null; at: number } | null): void {
		this.#setNight(
			id,
			{
				endAfterTurnId: v?.turnId ?? null,
				endAfterBySingerId: v?.bySingerId ?? null,
				endAfterAt: v?.at ?? null,
				endAfterStagedAt: null
			},
			v?.at
		);
	}

	/** Has One more song's turn reached the stage (#2548)? */
	endAfterStaged(id: string): boolean {
		return this.#night(id)?.endAfterStagedAt != null;
	}

	/** One more song's turn is on stage: when it leaves, it was sung. */
	setEndAfterStaged(id: string, at: number): void {
		this.#setNight(id, { endAfterStagedAt: at });
	}
}

export interface StoredPhase {
	phase: Phase;
	mode: 'auto' | 'manual';
	lastCall: boolean;
	since: number;
	/** A pick by hand held for the song's end (#5360); null clears it. */
	held?: PhasePending | null;
}

/** D-02: a hand-over invite is answered within 2 minutes (R12), or it expires. A fixtures build may shorten it with
 *  `ENCORE_HOST_INVITE_MS`, so C-25's AT-07 probe waits for core's own expiry in seconds (#3744). */
export const HOST_INVITE_MS =
	fixturesOn() && Number(process.env.ENCORE_HOST_INVITE_MS) > 0
		? Number(process.env.ENCORE_HOST_INVITE_MS)
		: 2 * 60_000;

export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';

/** A `host_invites` row. */
export interface InviteRow {
	id: string;
	roomId: string;
	fromSingerId: string | null;
	askedBy: string;
	toSingerId: string;
	createdAt: number;
	expiresAt: number;
	status: InviteStatus;
}

/** D-19, OD-15: a code expires after this long with nobody here. */
export const CODE_IDLE_MS = 12 * 3_600_000;
/** How long the TV shows the struck old code after a rotation. */
export const PREVIOUS_CODE_MS = 10 * 60_000;

/** True when the error is a SQLite UNIQUE constraint violation (bun:sqlite surfaces it in the message). */
function isUniqueViolation(err: unknown): boolean {
	const msg = err instanceof Error ? err.message : String(err);
	return /UNIQUE constraint failed/i.test(msg);
}
