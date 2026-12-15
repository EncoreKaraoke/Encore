// Singer repository + session tokens. Singers are ephemeral identities (name + color) — no signup wall (ARCHITECTURE §1/§10). A crypto session token is minted on join and stored in a cookie; subsequent requests resolve the singer by that token.

import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gte, inArray, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import type { DB } from '../db/index';
import { participants, roomLocks, rooms } from '../db/schema';
import { capText, ulid, type Singer, type Slot } from '../../contract';

/** A host's delete blanks `rooms.host_singer_id` (`SET NULL`); the locks they set go with them (#5429), as on a
 *  release, so a room with no host holds none, nor its Lock everything. */
function dropHostlessLocks(db: Pick<DB, 'delete' | 'select' | 'update'>): void {
	const hostless = db.select({ id: rooms.id }).from(rooms).where(isNull(rooms.hostSingerId));
	db.delete(roomLocks).where(inArray(roomLocks.roomId, hostless)).run();
	db.update(rooms)
		.set({ hostLockAll: false })
		.where(and(isNull(rooms.hostSingerId), eq(rooms.hostLockAll, true)))
		.run();
}

/** A singer AS STORED: the wire {@link Singer} plus the `room_id` scoping key, surfaced because the server scopes the roster and in-room name-uniqueness by it. A phone DOES learn its own room id — `/api/join` returns it in the response body deliberately. What strips `room_id` is the ROSTER: {@link SingerRepository.listPublic} (and any other wire projection, e.g. /api/me) drops it, since a roster entry of someone else has no use for it and the public shape is the wire `Singer`. */
export type StoredSinger = Singer & { roomId: string; personId: string | null };

/** The wire shape: no token, and none of the server-side keys. */
export function publicSinger(s: Singer | StoredSinger): Omit<Singer, 'sessionToken'> {
	const { sessionToken: _t, roomId: _r, personId: _p, ...rest } = s as Partial<StoredSinger> & Singer;
	return rest;
}

/** A stored row as a singer, its slot typed. */
function asSinger(row: typeof participants.$inferSelect): StoredSinger {
	return { ...row, slot: row.slot as Slot };
}

export const SESSION_COOKIE = 'encore_singer';

/** Cryptographically-strong, URL-safe session token (NOT the ulid helper — that's for entry ids). */
export function mintSessionToken(): string {
	return randomBytes(24).toString('base64url');
}

/** What the DB holds for a token. A lookup by this hash leaks nothing a timing attack could use: the input is 192 random bits. */
export function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

/** A minted token is 32 base64url chars and its hash is 64 hex chars, so a row of any other length predates hashing. */
const HASH_LENGTH = 64;

/** A display name as it is stored: trimmed and capped. The name-taken check keys on this too, so it compares like with like. */
export const storedDisplayName = (name: string): string => capText(name.trim(), 32);

const byIdQuery = (db: DB) =>
	db
		.select()
		.from(participants)
		.where(eq(participants.id, sql.placeholder('id')))
		.prepare();

export class SingerRepository {
	#db: DB;
	#byId: ReturnType<typeof byIdQuery> | null = null;
	constructor(db: DB) {
		this.#db = db;
	}

	/** Create a singer IN a room, minting id + session token. `roomId` is the party this singer belongs to — the room `/api/join` resolved (an explicit code or the active room) — scoping the roster, `least-recently-sung` ordering, and presence sweep to one party. The wire `Singer` carries no room field (unchanged contract); the joining phone still learns its own room, since /api/join returns `roomId` beside the singer. The returned `sessionToken` is the only copy of the plain token: the row stores its hash. */
	create(displayName: string, slot: Slot, now: number, roomId: string, personId: string | null = null): Singer {
		const singer: Singer = {
			id: ulid(now),
			displayName: storedDisplayName(displayName) || 'Guest',
			slot,
			sessionToken: mintSessionToken(),
			joinedAt: now
		};
		this.#db
			.insert(participants)
			.values({ ...singer, sessionToken: hashToken(singer.sessionToken), roomId, personId })
			.run();
		return singer;
	}

	/** Link this night to a kept person and swap its token, so a copy of the old cookie (one planted from another
	 *  port, say) never becomes the kept person. Returns the new plain token. */
	linkPerson(id: string, personId: string): string {
		const token = mintSessionToken();
		this.#db
			.update(participants)
			.set({ personId, sessionToken: hashToken(token) })
			.where(eq(participants.id, id))
			.run();
		return token;
	}

	byPerson(personId: string): StoredSinger[] {
		return this.#db.select().from(participants).where(eq(participants.personId, personId)).all().map(asSinger);
	}

	unlinkPerson(id: string): void {
		this.#db.update(participants).set({ personId: null }).where(eq(participants.id, id)).run();
	}

	delete(id: string): void {
		this.#db.transaction((tx) => {
			tx.delete(participants).where(eq(participants.id, id)).run();
			dropHostlessLocks(tx);
		});
	}

	/** Resolve the singer behind a session token (from the cookie), or null. Carries `roomId`; its `sessionToken` is the stored hash. */
	bySessionToken(token: string | undefined | null): StoredSinger | null {
		if (!token) return null;
		const row = this.#db
			.select()
			.from(participants)
			.where(eq(participants.sessionToken, hashToken(token)))
			.all()[0];
		return row ? asSinger(row) : null;
	}

	/** One-time, idempotent boot step: hash any token stored before hashing, so the cookies phones already hold keep working. */
	hashLegacyTokens(): number {
		const legacy = this.#db
			.select({ id: participants.id, token: participants.sessionToken })
			.from(participants)
			.where(sql`length(${participants.sessionToken}) != ${HASH_LENGTH}`)
			.all();
		this.#db.transaction((tx) => {
			for (const row of legacy)
				tx.update(participants)
					.set({ sessionToken: hashToken(row.token) })
					.where(eq(participants.id, row.id))
					.run();
		});
		return legacy.length;
	}

	/** Prepared once: every phone reaction reads its singer, and building the select again each time was about a
	 *  tenth of a song's CPU with 30 phones cheering (#4246). */
	byId(id: string): StoredSinger | null {
		const row = (this.#byId ??= byIdQuery(this.#db)).all({ id })[0];
		return row ? asSinger(row) : null;
	}

	/** Each singer's person, or null when not kept, in one read; an id with no row is left out. */
	personIds(ids: readonly string[]): Map<string, string | null> {
		if (!ids.length) return new Map();
		const rows = this.#db
			.select({ id: participants.id, personId: participants.personId })
			.from(participants)
			.where(inArray(participants.id, [...new Set(ids)]))
			.all();
		return new Map(rows.map((r) => [r.id, r.personId]));
	}

	/** Change a singer's name and colour slot. The session token is deliberately untouched — renaming is not re-joining, so the phone keeps its cookie and its place in the rotation. */
	updateProfile(id: string, displayName: string, slot: Slot): StoredSinger | null {
		const next = storedDisplayName(displayName);
		if (!next) return null;
		this.#db.update(participants).set({ displayName: next, slot }).where(eq(participants.id, id)).run();
		return this.byId(id);
	}

	/** End this singer's session: the token is replaced by one nobody holds, so the old cookie, wherever a copy of it
	 *  is (another tab's socket reconnecting, a saved request), resolves to no one. The row stays for the sing history. */
	endSession(id: string): string | null {
		const was = this.#db.select().from(participants).where(eq(participants.id, id)).all()[0]?.sessionToken ?? null;
		this.#db
			.update(participants)
			.set({ sessionToken: hashToken(mintSessionToken()) })
			.where(eq(participants.id, id))
			.run();
		return was;
	}

	/** Puts back the session `endSession` ended (its returned hash): a removal undone (D-24) lets the same phone in. */
	restoreSession(id: string, hashed: string): void {
		this.#db.update(participants).set({ sessionToken: hashed }).where(eq(participants.id, id)).run();
	}

	/** Stamp that this singer has STARTED a song — drives `least-recently-sung` ordering. Records only that they sang and when, never what, matching the privacy line the `plays` table draws (no singer id there). Idempotent: called from the one place a song becomes current. */
	markSang(singerId: string, now: number): void {
		this.#db.update(participants).set({ lastSungAt: now }).where(eq(participants.id, singerId)).run();
	}

	/** Tonight's roster: who joined since the party started (`since`, null before Start), plus everyone in `keep`.
	 *  One prepared statement for every call (#4246): every room broadcast reads it, once per phone reaction mid-song.
	 *  `keep` goes in as one JSON array, and a null `since` makes `joined_at >= NULL` null, so only `keep` admits a row,
	 *  as before Start. */
	listTonight(roomId: string, since: number | null, keep: Iterable<string>): Omit<Singer, 'sessionToken'>[] {
		return (this.#tonight ??= tonightQuery(this.#db))
			.all({ roomId, since, keep: JSON.stringify([...new Set(keep)]) })
			.map((row) => publicSinger(asSinger(row)));
	}
	#tonight: ReturnType<typeof tonightQuery> | null = null;

	/** Daily, after the guest turn and playlist sweeps: guest rows idle since `cutoff`, and what each column naming
	 *  them says at its foreign key (docs/SERVER.md#schema-and-migrations). `live` is kept: a guest back on an old
	 *  cookie is in the room before they sing, and the in-memory queue names its singers. Answers the ids that went. */
	pruneIdleGuests(cutoff: number, live: Iterable<string> = []): string[] {
		const idle = and(
			isNull(participants.personId),
			lte(participants.joinedAt, cutoff),
			or(isNull(participants.lastSungAt), lte(participants.lastSungAt, cutoff)),
			notInArray(participants.id, [...new Set(live)])
		);
		return this.#db.transaction((tx) => {
			const gone = tx.delete(participants).where(idle).returning({ id: participants.id }).all();
			if (gone.length) dropHostlessLocks(tx);
			return gone.map((r) => r.id);
		});
	}

	/** A ROOM's singers, without session tokens (safe to broadcast). Scoped by `room_id` — feeds room membership and the in-room name-uniqueness check, neither of which may see another room's singers; the broadcast roster is `listTonight`. `room_id` is a server-side key, stripped alongside `sessionToken`. */
	listPublic(roomId: string): Omit<Singer, 'sessionToken'>[] {
		return this.#db
			.select()
			.from(participants)
			.where(eq(participants.roomId, roomId))
			.all()
			.map((row) => publicSinger(asSinger(row)));
	}
}

/** Parse our session token out of a Cookie header. */
export function readSessionToken(cookieHeader: string | null): string | undefined {
	if (!cookieHeader) return undefined;
	for (const part of cookieHeader.split(';')) {
		const [k, v] = part.trim().split('=');
		if (k === SESSION_COOKIE) return v;
	}
	return undefined;
}

/** {@link SingerRepository.listTonight}'s statement, with `keep` as one JSON array so its shape never changes. */
const tonightQuery = (db: DB) =>
	db
		.select()
		.from(participants)
		.where(
			and(
				eq(participants.roomId, sql.placeholder('roomId')),
				or(
					gte(participants.joinedAt, sql.placeholder('since')),
					sql`${participants.id} in (select value from json_each(${sql.placeholder('keep')}))`
				)
			)
		)
		.prepare();
