// Host hand-over invites (D-02, D-40) and the asks a locked control raises (`host_invites`, `host_asks`). The room's
// own row is rooms/repository.ts; the host handover rules are rooms/handover.ts.

import { and, eq, gte, or } from 'drizzle-orm';
import type { DB } from '../db/index';
import { hostAsks, hostInvites } from '../db/schema';
import { ulid } from '../../contract';
import { fixturesOn } from '../loopback';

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

export class InviteRepository {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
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
			.onConflictDoUpdate({
				target: [hostAsks.roomId, hostAsks.singerId, hostAsks.control],
				set: { at: now, cancelled: false }
			})
			.run();
		return true;
	}

	/** This person's last ask to take host (#6162), cancelled or not. */
	hostAsk(roomId: string, singerId: string): { at: number; cancelled: boolean } | null {
		return (
			this.#db
				.select({ at: hostAsks.at, cancelled: hostAsks.cancelled })
				.from(hostAsks)
				.where(and(eq(hostAsks.roomId, roomId), eq(hostAsks.singerId, singerId), eq(hostAsks.control, 'host')))
				.all()[0] ?? null
		);
	}

	/** Cancel takes the ask back: it no longer leads to a takeover, and its cooldown stays (no fresh nudge sooner).
	 *  `drop` removes it, once the takeover it led to is done. */
	endHostAsk(roomId: string, singerId: string, { drop = false }: { drop?: boolean } = {}): void {
		const key = and(eq(hostAsks.roomId, roomId), eq(hostAsks.singerId, singerId), eq(hostAsks.control, 'host'));
		if (drop) this.#db.delete(hostAsks).where(key).run();
		else this.#db.update(hostAsks).set({ cancelled: true }).where(key).run();
	}

	/** Whether `from` sent `to` a hand-over invite at or after `since`, whatever came of it: the host answered the ask. */
	invitedSince(roomId: string, from: string, to: string, since: number): boolean {
		return (
			this.#db
				.select({ id: hostInvites.id })
				.from(hostInvites)
				.where(
					and(
						eq(hostInvites.roomId, roomId),
						eq(hostInvites.fromSingerId, from),
						eq(hostInvites.toSingerId, to),
						gte(hostInvites.createdAt, since)
					)
				)
				.all().length > 0
		);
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
}
