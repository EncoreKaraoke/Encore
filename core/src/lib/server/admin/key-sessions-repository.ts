// The admin key's sessions (`admin_sessions`), by token hash. `HostKey` (host-key.ts) decides; this stores. Login
// sessions have no row here (DL-OWN-08).
import { eq, gt, lte, ne } from 'drizzle-orm';
import type { DB } from '../db/index';
import { adminSessions } from '../db/schema';

export class KeySessions {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	open(tokenHash: string, now: number, expiresAt: number): void {
		this.#db.insert(adminSessions).values({ tokenHash, createdAt: now, expiresAt }).run();
	}

	/** When the session ends, or null when no row has this hash. */
	expiresAt(tokenHash: string): number | null {
		const row = this.#db.select().from(adminSessions).where(eq(adminSessions.tokenHash, tokenHash)).all()[0];
		return row ? row.expiresAt : null;
	}

	revoke(tokenHash: string): void {
		this.#db.delete(adminSessions).where(eq(adminSessions.tokenHash, tokenHash)).run();
	}

	/** Every session but `keepHash`'s; every one when it is undefined. */
	revokeOthers(keepHash: string | undefined): void {
		this.#db
			.delete(adminSessions)
			.where(keepHash ? ne(adminSessions.tokenHash, keepHash) : undefined)
			.run();
	}

	openCount(now: number): number {
		return this.#db
			.select({ h: adminSessions.tokenHash })
			.from(adminSessions)
			.where(gt(adminSessions.expiresAt, now))
			.all().length;
	}

	pruneExpired(now: number): void {
		this.#db.delete(adminSessions).where(lte(adminSessions.expiresAt, now)).run();
	}
}
