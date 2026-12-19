// The saved workers' rows (`workers`, D-15 B1). What a row holds and how A-07 reads it is saved-workers.ts.
import { and, count, eq, inArray, isNotNull, isNull, lte, notInArray } from 'drizzle-orm';
import type { DB } from '../db/index';
import { workers } from '../db/schema';
import type { WorkerSession } from './registry';
import {
	savedHello,
	savedHelloOf,
	storedSettings,
	WORKER_NAME_MAX,
	WORKER_OFFLINE_KEEP_MS,
	WORKER_ROWS_MAX,
	type SavedModels,
	type StoredWorkerSettings
} from './saved-workers';

export type WorkerRow = typeof workers.$inferSelect;

export class SavedWorkers {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	/** A hello: the first one names the worker after its id; later ones refresh what it said and when. A new worker
	 *  past `WORKER_ROWS_MAX` saved ones is not saved (DL-BLD-35): false, and it still works, just unlisted. */
	seen(session: WorkerSession, now: number): boolean {
		const lastHello = JSON.stringify(savedHello(session));
		return this.#db.transaction((tx) => {
			const known = tx.select({ id: workers.id }).from(workers).where(eq(workers.id, session.workerId)).get();
			if (known) {
				// A forgotten worker that says hello again is back, its settings with it (D-46).
				tx.update(workers)
					.set({ lastSeen: now, lastHello, forgottenAt: null })
					.where(eq(workers.id, session.workerId))
					.run();
				return true;
			}
			const n = tx.select({ n: count() }).from(workers).get()?.n ?? 0;
			if (n >= WORKER_ROWS_MAX) return false;
			const name = [...session.workerId].slice(0, WORKER_NAME_MAX).join('');
			tx.insert(workers).values({ id: session.workerId, name, firstSeen: now, lastSeen: now, lastHello }).run();
			return true;
		});
	}

	/** A catalogue: keeps its aligner and speech-to-text ids in `last_hello` (at most 32 each). A worker never
	 *  saved is left unsaved. */
	catalogued(workerId: string, models: SavedModels): void {
		const row = this.get(workerId);
		if (!row) return;
		const hello = savedHelloOf(row.lastHello);
		hello.models = { aligners: models.aligners.slice(0, 32), asr: models.asr.slice(0, 32) };
		this.#db
			.update(workers)
			.set({ lastHello: JSON.stringify(hello) })
			.where(eq(workers.id, workerId))
			.run();
	}

	/** Its socket closed: the time A-07 shows as "last seen". */
	left(workerId: string, now: number): void {
		this.#db.update(workers).set({ lastSeen: now }).where(eq(workers.id, workerId)).run();
	}

	/** Every saved worker but the forgotten ones, which are gone from A-07 at once (D-46). */
	all() {
		return this.#db.select().from(workers).where(isNull(workers.forgottenAt)).all();
	}

	get(workerId: string) {
		return (
			this.#db
				.select()
				.from(workers)
				.where(and(eq(workers.id, workerId), isNull(workers.forgottenAt)))
				.get() ?? null
		);
	}

	rename(workerId: string, name: string): boolean {
		// A forgotten worker (inside its Undo window) is not renamed or reconfigured, as `get` does not see it (#4786).
		const hit = this.#db
			.update(workers)
			.set({ name })
			.where(and(eq(workers.id, workerId), isNull(workers.forgottenAt)));
		return hit.returning({ id: workers.id }).all().length > 0;
	}

	/** Its own settings as stored, or null for a worker never saved. Read the overrides through `normalizeOverrides`
	 *  against the current profile: a profile change can make a stored field match it. */
	settings(workerId: string): StoredWorkerSettings | null {
		const row = this.get(workerId);
		return row ? storedSettings(row.settings) : null;
	}

	/** Replaces its own settings; false for a worker never saved. */
	setSettings(workerId: string, settings: StoredWorkerSettings): boolean {
		const { overrides, off } = settings;
		const stored = JSON.stringify({ ...overrides, ...(off.length ? { off } : {}) });
		const hit = this.#db
			.update(workers)
			.set({ settings: stored })
			.where(and(eq(workers.id, workerId), isNull(workers.forgottenAt)));
		return hit.returning({ id: workers.id }).all().length > 0;
	}

	/** D-46 Forget: hidden now; `purge` deletes the row once the 10 s Undo window is over. */
	forget(workerId: string, now: number): boolean {
		const hit = this.#db
			.update(workers)
			.set({ forgottenAt: now })
			.where(and(eq(workers.id, workerId), isNull(workers.forgottenAt)));
		return hit.returning({ id: workers.id }).all().length > 0;
	}

	/** D-46 Restore: back as it was, settings and all; false once the row is gone. */
	restore(workerId: string): boolean {
		const hit = this.#db
			.update(workers)
			.set({ forgottenAt: null })
			.where(and(eq(workers.id, workerId), isNotNull(workers.forgottenAt)));
		return hit.returning({ id: workers.id }).all().length > 0;
	}

	/** Deletes the workers forgotten at or before `before` (each Forget's timer, and boot for a restart in the window). */
	purge(before: number): number {
		return this.#db
			.delete(workers)
			.where(and(isNotNull(workers.forgottenAt), lte(workers.forgottenAt, before)))
			.returning({ id: workers.id })
			.all().length;
	}

	/** #3668: stamps every connected worker seen at `now`, so a crash (no `left`) leaves it at most a day stale, then
	 *  deletes the others last seen `WORKER_OFFLINE_KEEP_MS` ago. A forgotten row is left to `purge` and its Undo. */
	pruneOffline(now: number, live: (workerId: string) => boolean): number {
		return this.#db.transaction((tx) => {
			const kept = isNull(workers.forgottenAt);
			const ids = tx.select({ id: workers.id }).from(workers).where(kept).all();
			const liveIds = ids.map((w) => w.id).filter(live);
			if (liveIds.length) tx.update(workers).set({ lastSeen: now }).where(inArray(workers.id, liveIds)).run();
			return tx
				.delete(workers)
				.where(and(kept, notInArray(workers.id, liveIds), lte(workers.lastSeen, now - WORKER_OFFLINE_KEEP_MS)))
				.returning({ id: workers.id })
				.all().length;
		});
	}
}
