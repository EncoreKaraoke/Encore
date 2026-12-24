// `track_matches` (#6103): one row per outside track the matcher looked up, matched to a YouTube origin or a miss.
// Kept 30 days; each write clears the rows older than that. See docs/SERVER.md#outside-lists.
import { eq, lt } from 'drizzle-orm';
import type { DB } from '../db/index';
import { trackMatches } from '../db/schema';

export type TrackMatchRow = typeof trackMatches.$inferSelect;

export class TrackMatches {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	get(trackKey: string): TrackMatchRow | undefined {
		return this.#db.select().from(trackMatches).where(eq(trackMatches.trackKey, trackKey)).all()[0];
	}

	/** Writes one answer, first clearing every row matched before `olderThan`. */
	put(row: TrackMatchRow, olderThan: number): void {
		this.#db.delete(trackMatches).where(lt(trackMatches.matchedAt, olderThan)).run();
		this.#db.insert(trackMatches).values(row).onConflictDoUpdate({ target: trackMatches.trackKey, set: row }).run();
	}
}
