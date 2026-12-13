// Kept people and the phones they are kept on. See docs/SERVER.md#kept-people.

import { createHash, randomBytes } from 'node:crypto';
import { and, eq, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import type { DB } from '../db/index';
import { accountMerges, people, personDevices, personLogins } from '../db/schema';
import { hashToken } from '../singers/repository';
import { movePersonRefs } from './person-refs';
import { ulid, type Slot } from '../../contract';

export const DEVICE_COOKIE = 'encore_device';
/** Over HTTPS the cookie takes the `__Host-` prefix, so a plain-HTTP sibling on this host cannot plant one. */
export const DEVICE_COOKIE_SECURE = `__Host-${DEVICE_COOKIE}`;
export const DEVICE_COOKIE_MAX_AGE_S = 365 * 86_400;
/** A phone not used for this long is signed out on the server, whatever its cookie says. */
export const DEVICE_IDLE_MS = 180 * 86_400_000;

const mintDeviceToken = () => randomBytes(32).toString('base64url');

export interface Person {
	id: string;
	displayName: string;
	slot: Slot;
}

const asPerson = (row: { id: string; displayName: string; slot: number }): Person => ({
	id: row.id,
	displayName: row.displayName,
	slot: row.slot as Slot
});

export type Login = typeof personLogins.$inferSelect;

/** How long the token before a rotation still works, at most; its first use of the new one ends it sooner. */
export const ROTATION_GRACE_MS = 2 * 60_000;

export interface KeptDevice {
	person: Person;
	deviceId: string;
	/** The device's CURRENT plain token: the one presented, or, for a grace use of the previous one, the one it
	 *  rotated to, which the caller re-sends. */
	token: string;
	/** The previous token was presented inside its grace window. */
	viaGrace: boolean;
}

const nextToken = (salt: string, previous: string) =>
	createHash('sha256').update(`${salt}:${previous}`).digest('base64url');

export class PeopleRepository {
	#db: DB;
	/** When the earliest pending grace runs out; 0 until the first tick has looked. Only `rotate` starts a grace. */
	#graceDue = 0;
	#adminName: ReturnType<typeof adminNameQuery> | null = null;
	constructor(db: DB) {
		this.#db = db;
	}

	/** A new person on a new device. The returned token is the cookie value; only its hash is stored. */
	create(displayName: string, slot: Slot, now: number): { person: Person; token: string } {
		const person = asPerson({ id: ulid(now), displayName, slot });
		const token = mintDeviceToken();
		this.#db.transaction((tx) => {
			tx.insert(people).values({ id: person.id, displayName, slot, createdAt: now }).run();
			tx.insert(personDevices)
				.values({ id: ulid(now), personId: person.id, tokenHash: hashToken(token), createdAt: now, lastSeenAt: now })
				.run();
		});
		return { person, token };
	}

	/** The person a device cookie names, or null when it is unknown, signed out, idle too long, or the previous token
	 *  past its grace. Presenting the current token ends the previous one's grace. */
	byDevice(token: string | undefined | null, now: number): KeptDevice | null {
		if (!token) return null;
		const hash = hashToken(token);
		const row = this.#db
			.select({
				deviceId: personDevices.id,
				lastSeenAt: personDevices.lastSeenAt,
				tokenHash: personDevices.tokenHash,
				prevTokenHash: personDevices.prevTokenHash,
				prevValidUntil: personDevices.prevValidUntil,
				rotationSalt: personDevices.rotationSalt,
				id: people.id,
				displayName: people.displayName,
				slot: people.slot
			})
			.from(personDevices)
			.innerJoin(people, eq(people.id, personDevices.personId))
			.where(or(eq(personDevices.tokenHash, hash), eq(personDevices.prevTokenHash, hash)))
			.all()[0];
		if (!row || now - row.lastSeenAt >= DEVICE_IDLE_MS) return null;
		const person = asPerson(row);
		if (row.tokenHash === hash) {
			if (row.prevTokenHash) this.#endGrace(row.deviceId);
			return { deviceId: row.deviceId, person, token, viaGrace: false };
		}
		if (!row.rotationSalt || (row.prevValidUntil ?? 0) <= now) {
			// The salt plus an old cookie would derive the live token, so it goes as soon as it is no use.
			this.#endGrace(row.deviceId);
			return null;
		}
		return { deviceId: row.deviceId, person, token: nextToken(row.rotationSalt, token), viaGrace: true };
	}

	/** The phone's /ws upgrade carries its cookies about a second after a join: seeing the new token there is its
	 *  first use, so the previous token's grace ends then rather than at a later page load. Both cookie names are
	 *  read, since this only ever narrows what is accepted. */
	seenOnSocket(cookieHeader: string | null, now: number): void {
		for (const part of cookieHeader?.split(';') ?? []) {
			const [k, v] = part.trim().split('=');
			if (k === DEVICE_COOKIE || k === DEVICE_COOKIE_SECURE) this.byDevice(v, now);
		}
	}

	/** For the reaper tick: forget every grace that has run out unused. It writes only once the earliest is due
	 *  (#4246); boot's first tick looks, for a grace left from before a restart. */
	clearExpiredGrace(now: number): void {
		if (now < this.#graceDue) return;
		this.#db
			.update(personDevices)
			.set({ prevTokenHash: null, prevValidUntil: null, rotationSalt: null })
			.where(lte(personDevices.prevValidUntil, now))
			.run();
		const [next] = this.#db
			.select({ at: sql<number | null>`min(${personDevices.prevValidUntil})` })
			.from(personDevices)
			.all();
		this.#graceDue = next?.at ?? Infinity;
	}

	#endGrace(deviceId: string): void {
		this.#db
			.update(personDevices)
			.set({ prevTokenHash: null, prevValidUntil: null, rotationSalt: null })
			.where(eq(personDevices.id, deviceId))
			.run();
	}

	/** A new token for this device, derived from the `current` one presented. That one stays valid for
	 *  ROTATION_GRACE_MS or until the new one is first used, so a response lost on the way to the phone does not
	 *  un-keep it; any older copy stops working at once. Returns the new cookie value. */
	rotate(deviceId: string, current: string, now: number): string {
		const salt = randomBytes(16).toString('base64url');
		const token = nextToken(salt, current);
		this.#db
			.update(personDevices)
			.set({
				tokenHash: hashToken(token),
				prevTokenHash: hashToken(current),
				prevValidUntil: now + ROTATION_GRACE_MS,
				rotationSalt: salt,
				lastSeenAt: now
			})
			.where(eq(personDevices.id, deviceId))
			.run();
		this.#graceDue = Math.min(this.#graceDue, now + ROTATION_GRACE_MS);
		return token;
	}

	touch(deviceId: string, now: number): void {
		this.#db.update(personDevices).set({ lastSeenAt: now }).where(eq(personDevices.id, deviceId)).run();
	}

	byId(personId: string): Person | null {
		const row = this.#db
			.select({ id: people.id, displayName: people.displayName, slot: people.slot })
			.from(people)
			.where(eq(people.id, personId))
			.all()[0];
		return row ? asPerson(row) : null;
	}

	/** When each phone was kept and last used, for the export. Never the token or its hash. */
	devicesOf(personId: string): { keptAt: number; lastSeenAt: number }[] {
		return this.#db
			.select({ keptAt: personDevices.createdAt, lastSeenAt: personDevices.lastSeenAt })
			.from(personDevices)
			.where(eq(personDevices.personId, personId))
			.all();
	}

	/** When the person was first kept, or 0 for none. */
	createdAt(personId: string): number {
		return this.#db.select({ at: people.createdAt }).from(people).where(eq(people.id, personId)).get()?.at ?? 0;
	}

	exists(personId: string): boolean {
		return this.#db.select({ id: people.id }).from(people).where(eq(people.id, personId)).all().length > 0;
	}

	update(personId: string, displayName: string, slot: Slot): void {
		this.#db.update(people).set({ displayName, slot }).where(eq(people.id, personId)).run();
	}

	otherDeviceCount(personId: string, deviceId: string): number {
		return this.#db
			.select({ id: personDevices.id })
			.from(personDevices)
			.where(and(eq(personDevices.personId, personId), ne(personDevices.id, deviceId)))
			.all().length;
	}

	signOutOthers(personId: string, deviceId: string): void {
		this.#db
			.delete(personDevices)
			.where(and(eq(personDevices.personId, personId), ne(personDevices.id, deviceId)))
			.run();
	}

	/** Every kept person, with how many phones they are kept on, for the host page. */
	list(): (Person & { phones: number; hasLogin: boolean })[] {
		return this.#db
			.select({
				id: people.id,
				displayName: people.displayName,
				slot: people.slot,
				phones: sql<number>`count(${personDevices.id})`,
				hasLogin: sql<boolean>`exists(select 1 from ${personLogins} where ${personLogins.personId} = ${people.id})`
			})
			.from(people)
			.leftJoin(personDevices, eq(personDevices.personId, people.id))
			.groupBy(people.id)
			.orderBy(people.displayName)
			.all()
			.map((row) => ({ ...asPerson(row), phones: row.phones, hasLogin: row.hasLogin }));
	}

	/** The person, every device, their login and the record of any merge on either side. Their nights are the caller's:
	 *  see `forgetPerson`. */
	delete(personId: string): void {
		this.#db.transaction((tx) => {
			tx.delete(personDevices).where(eq(personDevices.personId, personId)).run();
			tx.delete(personLogins).where(eq(personLogins.personId, personId)).run();
			tx.delete(accountMerges)
				.where(or(eq(accountMerges.personId, personId), eq(accountMerges.intoPersonId, personId)))
				.run();
			tx.delete(people).where(eq(people.id, personId)).run();
		});
	}

	/** Drops idle devices and returns the people left with none and no login, who can no longer come back. */
	pruneIdle(now: number): string[] {
		this.#db
			.delete(personDevices)
			.where(lte(personDevices.lastSeenAt, now - DEVICE_IDLE_MS))
			.run();
		const withDevice = this.#db.selectDistinct({ id: personDevices.personId }).from(personDevices);
		const withLogin = this.#db.select({ id: personLogins.personId }).from(personLogins);
		return this.#db
			.select({ id: people.id })
			.from(people)
			.where(and(notInArray(people.id, withDevice), notInArray(people.id, withLogin)))
			.all()
			.map((r) => r.id);
	}

	/** One more phone for a person, after a login. The returned token is the cookie value; only its hash is stored. */
	addDevice(personId: string, now: number): string {
		const token = mintDeviceToken();
		this.#db
			.insert(personDevices)
			.values({ id: ulid(now), personId, tokenHash: hashToken(token), createdAt: now, lastSeenAt: now })
			.run();
		return token;
	}

	/** Log out: this phone only. */
	deleteDevice(deviceId: string): void {
		this.#db.delete(personDevices).where(eq(personDevices.id, deviceId)).run();
	}

	/** D-14: the name "Asked Ruth at 21:40" shows, the oldest admin login's person; null when nobody has one. Prepared
	 *  once: every room broadcast reads it (#4246). */
	adminName(): string | null {
		const row = (this.#adminName ??= adminNameQuery(this.#db)).all()[0];
		return row?.name ?? null;
	}

	/** How many logins carry the admin flag (A-18's "the last admin login"). */
	adminLoginCount(): number {
		return this.#db.select({ id: personLogins.personId }).from(personLogins).where(eq(personLogins.admin, true)).all()
			.length;
	}

	loginOf(personId: string): Login | null {
		return this.#db.select().from(personLogins).where(eq(personLogins.personId, personId)).all()[0] ?? null;
	}

	/** Turn the admin flag on or off; false when the person has no login to carry it. */
	setAdmin(personId: string, admin: boolean, now: number): boolean {
		const changed = this.#db
			.update(personLogins)
			.set({ admin, updatedAt: now })
			.where(eq(personLogins.personId, personId))
			.returning({ personId: personLogins.personId })
			.all();
		return changed.length > 0;
	}

	/** `username` must already be normalised (see accounts.ts). */
	loginByUsername(username: string): Login | null {
		return this.#db.select().from(personLogins).where(eq(personLogins.username, username)).all()[0] ?? null;
	}

	/** Add or replace the login. A new password clears the failure count and any lock. */
	setLogin(personId: string, username: string, passwordHash: string, now: number): void {
		const fresh = { username, passwordHash, failedCount: 0, lockedUntil: null, updatedAt: now };
		this.#db
			.insert(personLogins)
			.values({ personId, createdAt: now, ...fresh })
			.onConflictDoUpdate({ target: personLogins.personId, set: fresh })
			.run();
	}

	/** A new reset code replaces any earlier one and clears the lock, since the admin is vouching for the owner. */
	setResetCode(personId: string, codeHash: string, expiresAt: number): void {
		this.#db
			.update(personLogins)
			.set({ resetCodeHash: codeHash, resetExpiresAt: expiresAt, failedCount: 0, lockedUntil: null })
			.where(eq(personLogins.personId, personId))
			.run();
	}

	/** Redeem: the new password, the code spent, the lock cleared, and every phone of the person signed out, at once. */
	redeemReset(personId: string, passwordHash: string, now: number): void {
		this.#db.transaction((tx) => {
			tx.update(personLogins)
				.set({
					passwordHash,
					resetCodeHash: null,
					resetExpiresAt: null,
					failedCount: 0,
					lockedUntil: null,
					updatedAt: now
				})
				.where(eq(personLogins.personId, personId))
				.run();
			tx.delete(personDevices).where(eq(personDevices.personId, personId)).run();
		});
	}

	/**
	 * Merge `fromId` into `intoId` in ONE transaction (the admin Accounts page): every column naming the person moves
	 * (`PERSON_REFS`: phones, nights, duets, cheers, playlists, searches, reports); `intoId`'s login wins
	 * and `fromId`'s goes with it. The stricter night choice wins: if either opted out, `intoId` ends up opted out
	 * (#1676). A side whose phones would come out admin without having been is signed out first, as granting admin
	 * does (#4529).
	 */
	merge(fromId: string, intoId: string): void {
		this.#db.transaction((tx) => {
			const loginOf = (id: string) => tx.select().from(personLogins).where(eq(personLogins.personId, id)).get();
			const from = loginOf(fromId);
			const into = loginOf(intoId);
			const admin = into ? into.admin : !!from?.admin;
			for (const [id, was] of [
				[fromId, !!from?.admin],
				[intoId, !!into?.admin]
			] as const)
				if (admin && !was) tx.delete(personDevices).where(eq(personDevices.personId, id)).run();
			movePersonRefs(tx, fromId, intoId);
			const intoHasLogin = tx.select().from(personLogins).where(eq(personLogins.personId, intoId)).all().length > 0;
			if (intoHasLogin) tx.delete(personLogins).where(eq(personLogins.personId, fromId)).run();
			else tx.update(personLogins).set({ personId: intoId }).where(eq(personLogins.personId, fromId)).run();
			tx.delete(people).where(eq(people.id, fromId)).run();
		});
	}

	setLoginFailures(personId: string, failedCount: number, lockedUntil: number | null): void {
		this.#db.update(personLogins).set({ failedCount, lockedUntil }).where(eq(personLogins.personId, personId)).run();
	}

	/** The admin's merges still in their Undo window (`account_merges`, D-46): the one merging `fromId` away, or all. */
	pendingMerge(fromId: string): AccountMerge | undefined {
		const pending = and(eq(accountMerges.personId, fromId), eq(accountMerges.status, 'pending'));
		return this.#db.select().from(accountMerges).where(pending).get();
	}

	pendingMerges(): AccountMerge[] {
		return this.#db.select().from(accountMerges).where(eq(accountMerges.status, 'pending')).all();
	}

	/** A merge still in its window names `personId` as the side it keeps. */
	mergePendingInto(personId: string): boolean {
		const pending = and(eq(accountMerges.intoPersonId, personId), eq(accountMerges.status, 'pending'));
		return !!this.#db.select({ id: accountMerges.id }).from(accountMerges).where(pending).get();
	}

	logMerge(row: typeof accountMerges.$inferInsert): void {
		this.#db.insert(accountMerges).values(row).run();
	}

	mergeApplied(id: string): void {
		this.#db.update(accountMerges).set({ status: 'applied' }).where(eq(accountMerges.id, id)).run();
	}

	/** Undo: the pending merge of `fromId` is undone. */
	mergeUndone(fromId: string): void {
		const pending = and(eq(accountMerges.personId, fromId), eq(accountMerges.status, 'pending'));
		this.#db.update(accountMerges).set({ status: 'undone' }).where(pending).run();
	}
}

export type AccountMerge = typeof accountMerges.$inferSelect;

const adminNameQuery = (db: DB) =>
	db
		.select({ name: people.displayName })
		.from(personLogins)
		.innerJoin(people, eq(people.id, personLogins.personId))
		.where(eq(personLogins.admin, true))
		.orderBy(personLogins.createdAt)
		.limit(1)
		.prepare();
