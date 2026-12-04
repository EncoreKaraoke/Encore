// D-36 `search_log`: settled searches that matched a song, behind the door's chips. Written by song search alone.
import { and, desc, eq, gte, inArray, lt, ne, or, sql } from 'drizzle-orm';
import type { DB } from '../db/index';
import { searchLog } from '../db/schema';
import { ulid } from '../../contract';
import type { HistoryOwner } from '../nights/repository';

/** A row is kept this long, then deleted on a later write. */
const KEEP_MS = 7 * 86_400_000;
/** Each chip row shows at most this many. */
const CHIPS = 6;
/** A query replaces this singer's rows this recent that it extends ("c", "ca" under "car", #2498). */
const COLLAPSE_MS = 5 * 60_000;

export class SearchLog {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	/** One settled query. The week-old rows, and this singer's recent rows that are prefixes of it, go in the same
	 *  transaction. */
	log(roomId: string, owner: HistoryOwner, q: string, now: number): void {
		this.#db.transaction((tx) => {
			tx.delete(searchLog)
				.where(lt(searchLog.at, now - KEEP_MS))
				.run();
			tx.delete(searchLog)
				.where(
					and(
						eq(searchLog.roomId, roomId),
						eq(searchLog.singerId, owner.singerId),
						gte(searchLog.at, now - COLLAPSE_MS),
						ne(searchLog.q, q),
						sql`substr(${q}, 1, length(${searchLog.q})) = ${searchLog.q}`
					)
				)
				.run();
			tx.insert(searchLog)
				.values({ id: ulid(now), roomId, singerId: owner.singerId, personId: owner.personId, q, at: now })
				.run();
		});
	}

	/** The week-old rows, for the daily sweep, so they go even when nobody searches. */
	sweep(now: number): void {
		this.#db
			.delete(searchLog)
			.where(lt(searchLog.at, now - KEEP_MS))
			.run();
	}

	/** Delete me: the person's rows and those of every singer row of theirs. */
	forgetPerson(personId: string, singerIds: string[]): void {
		const person = eq(searchLog.personId, personId);
		this.#db
			.delete(searchLog)
			.where(singerIds.length ? or(person, inArray(searchLog.singerId, singerIds)) : person)
			.run();
	}

	/** This person's last distinct queries, newest first: the singer's, and their kept person's on any phone. */
	recent(owner: HistoryOwner): string[] {
		const mine = owner.personId
			? or(eq(searchLog.singerId, owner.singerId), eq(searchLog.personId, owner.personId))
			: eq(searchLog.singerId, owner.singerId);
		return this.#db
			.select({ q: searchLog.q })
			.from(searchLog)
			.where(mine)
			.groupBy(searchLog.q)
			.orderBy(desc(sql`max(${searchLog.at})`))
			.limit(CHIPS)
			.all()
			.map((r) => r.q);
	}

	/** The room's queries since `since` that at least two people used, most people first. A person is their kept
	 *  person when known, else the singer. */
	tonight(roomId: string, since: number): string[] {
		const who = sql`coalesce(${searchLog.personId}, ${searchLog.singerId})`;
		return this.#db
			.select({ q: searchLog.q })
			.from(searchLog)
			.where(and(eq(searchLog.roomId, roomId), gte(searchLog.at, since)))
			.groupBy(searchLog.q)
			.having(sql`count(distinct ${who}) >= 2`)
			.orderBy(desc(sql`count(distinct ${who})`), desc(sql`max(${searchLog.at})`))
			.limit(CHIPS)
			.all()
			.map((r) => r.q);
	}
}
