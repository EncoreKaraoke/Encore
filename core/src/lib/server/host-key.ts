// The admin key: who may change settings, read the operator pages and delete songs. See docs/SERVER.md#the-host-key.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { eq, lte, ne } from 'drizzle-orm';
import type { DB } from './db/index';
import { adminSessions } from './db/schema';
import { hashToken } from './singers/repository';
import { cleanToken, codePoints } from './secret-text';

export const ADMIN_COOKIE = 'encore_admin';
/** Today's name, never read (D-03): a browser holding one is signed out and its 401 clears it. */
export const OLD_HOST_COOKIE = 'encore_host';
export const ADMIN_SESSION_MS = 30 * 86_400_000;

/** The `encore_admin` cookie's value out of a Cookie header, or undefined. Only {@link HostKey.isHost} gives it meaning. */
export function readAdminToken(cookieHeader: string | null): string | undefined {
	if (!cookieHeader) return undefined;
	for (const part of cookieHeader.split(';')) {
		const [k, v] = part.trim().split('=');
		if (k === ADMIN_COOKIE) return v || undefined;
	}
	return undefined;
}

/** D-03's boot log line. The key rides in the fragment, which no browser sends to a server. */
export function adminLinkLine(origin: string, bootKey: string | null): string {
	const link = `${origin}/admin#k=`;
	return bootKey
		? `[core] Admin link: ${link}${bootKey}  (open it to sign in to Admin; a new one is made at every start)`
		: `[core] Admin link: ${link}<your ENCORE_ADMIN_TOKEN>`;
}

function digest(value: string): Buffer {
	return createHash('sha256').update(value).digest();
}

/** At least this long, or core refuses to start. Key length is the only brute-force defence: see docs/SERVER.md. */
export const ADMIN_TOKEN_MIN = 24;

/** Why `ENCORE_ADMIN_TOKEN` cannot be used, or null when it is unset or long enough. */
export function adminTokenProblem(raw: string | null | undefined): string | null {
	const token = cleanToken(raw);
	if (!token)
		return raw?.trim()
			? 'ENCORE_ADMIN_TOKEN has no visible characters; set a random one (`openssl rand -base64 24`) or unset it.'
			: null;
	if (codePoints(token) >= ADMIN_TOKEN_MIN) return null;
	return `ENCORE_ADMIN_TOKEN is ${codePoints(token)} characters; it must be at least ${ADMIN_TOKEN_MIN}, or unset it to get a new key at every start.`;
}

export class HostKey {
	#db: DB;
	#key: Buffer;
	/** The minted key, in memory only, for the boot line and an admin's `GET /api/admin/link` (D-30). Null when it came
	 *  from ENCORE_ADMIN_TOKEN, which is never handed back. */
	#minted: string | null;

	constructor(db: DB, adminToken: string | null | undefined) {
		this.#db = db;
		const problem = adminTokenProblem(adminToken);
		if (problem) throw new Error(problem);
		const fixed = cleanToken(adminToken) || null;
		const key = fixed ?? randomBytes(32).toString('base64url');
		this.#key = digest(key);
		this.#minted = fixed ? null : key;
	}

	/** True when ENCORE_ADMIN_TOKEN set the key: no link to show and nothing to rotate. */
	get fixed(): boolean {
		return this.#minted === null;
	}

	/** The current minted key, or null when it is fixed. */
	mintedKey(): string | null {
		return this.#minted;
	}

	/** D-30 rotate: a new minted key, and every OTHER key session signed out. Login sessions have no row, so they stay
	 *  (DL-OWN-08). Null, changing nothing, when the key is fixed. */
	rotate(keep: string | undefined | null): string | null {
		if (this.fixed) return null;
		const key = randomBytes(32).toString('base64url');
		this.#key = digest(key);
		this.#minted = key;
		const others = keep ? ne(adminSessions.tokenHash, hashToken(keep)) : undefined;
		this.#db.delete(adminSessions).where(others).run();
		return key;
	}

	/** Constant-time: both sides are hashed to 32 bytes first, so neither length nor content leaks. */
	matches(presented: unknown): boolean {
		const key = typeof presented === 'string' ? cleanToken(presented) : '';
		if (!key) return false;
		return timingSafeEqual(digest(key), this.#key);
	}

	/** A new admin session. The returned token is the cookie value; only its hash is stored. */
	open(now: number): string {
		const token = randomBytes(32).toString('base64url');
		this.#db
			.insert(adminSessions)
			.values({ tokenHash: hashToken(token), createdAt: now, expiresAt: now + ADMIN_SESSION_MS })
			.run();
		return token;
	}

	/** When this live session ends, or null when the token names no live session. */
	until(token: string | undefined | null, now: number): number | null {
		if (!token) return null;
		const row = this.#db
			.select()
			.from(adminSessions)
			.where(eq(adminSessions.tokenHash, hashToken(token)))
			.all()[0];
		return row && row.expiresAt > now ? row.expiresAt : null;
	}

	isHost(token: string | undefined | null, now: number): boolean {
		return this.until(token, now) !== null;
	}

	/** Signs out this one session (this browser). */
	revoke(token: string | undefined | null): void {
		if (token)
			this.#db
				.delete(adminSessions)
				.where(eq(adminSessions.tokenHash, hashToken(token)))
				.run();
	}

	/** Signs out every key session, this one included. */
	revokeAll(): void {
		this.#db.delete(adminSessions).run();
	}

	pruneExpired(now: number): void {
		this.#db.delete(adminSessions).where(lte(adminSessions.expiresAt, now)).run();
	}
}
