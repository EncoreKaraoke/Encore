// Crates (03 D-09): the rows, always scoped to one room and to live (not deleted) crates. See docs/SERVER.md#crates.
import { and, asc, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import type { DB } from '../db/index';
import { crateItems, crates } from '../db/schema';
import { ulid, type Phase } from '../../contract';

export type CrateRow = typeof crates.$inferSelect;
export type CrateItemRow = typeof crateItems.$inferSelect;
export interface CratePatch {
	name?: string;
	phase?: Phase | null;
	hidden?: boolean;
	order?: number;
}

/** Move `list[from]` to `to`, both clamped to the list. */
function moved<T>(list: T[], from: number, to: number): T[] {
	const out = [...list];
	const [x] = out.splice(from, 1);
	out.splice(Math.max(0, Math.min(to, out.length)), 0, x!);
	return out;
}

export class Crates {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	#live(roomId: string) {
		return and(eq(crates.roomId, roomId), isNull(crates.deletedAt));
	}

	/** The room's live crates in their order. */
	list(roomId: string): CrateRow[] {
		return this.#db.select().from(crates).where(this.#live(roomId)).orderBy(asc(crates.position)).all();
	}

	/** Every row the room holds, deleted ones awaiting the sweep included: what the room's ceiling counts. */
	countAll(roomId: string): number {
		return this.#db
			.select({ n: sql<number>`count(*)` })
			.from(crates)
			.where(eq(crates.roomId, roomId))
			.get()!.n;
	}

	get(roomId: string, id: string): CrateRow | null {
		return (
			this.#db
				.select()
				.from(crates)
				.where(and(this.#live(roomId), eq(crates.id, id)))
				.all()[0] ?? null
		);
	}

	itemsOf(crateIds: string[]): CrateItemRow[] {
		if (!crateIds.length) return [];
		return this.#db
			.select()
			.from(crateItems)
			.where(inArray(crateItems.crateId, crateIds))
			.orderBy(asc(crateItems.position))
			.all();
	}

	/** A new empty crate, last in the room's order. */
	create(roomId: string, name: string, phase: Phase | null, by: string, now: number): CrateRow {
		const row: CrateRow = {
			id: ulid(now),
			roomId,
			name,
			phase,
			hidden: false,
			position: this.list(roomId).length,
			createdBy: by,
			createdAt: now,
			updatedAt: now,
			deletedAt: null
		};
		this.#db.insert(crates).values(row).run();
		return row;
	}

	patch(roomId: string, id: string, p: CratePatch, now: number): CrateRow | null {
		return this.#db.transaction((tx) => {
			const live = tx.select().from(crates).where(this.#live(roomId)).orderBy(asc(crates.position)).all();
			const at = live.findIndex((c) => c.id === id);
			if (at < 0) return null;
			const set = { updatedAt: now, ...p };
			delete set.order;
			tx.update(crates).set(set).where(eq(crates.id, id)).run();
			if (p.order !== undefined)
				moved(live, at, p.order).forEach((c, i) =>
					tx.update(crates).set({ position: i }).where(eq(crates.id, c.id)).run()
				);
			return tx.select().from(crates).where(eq(crates.id, id)).all()[0]!;
		});
	}

	/** Soft delete: the row and its items stay for the Undo window, and every read skips them. */
	remove(roomId: string, id: string, now: number): CrateRow | null {
		const row = this.get(roomId, id);
		if (!row) return null;
		this.#db.update(crates).set({ deletedAt: now }).where(eq(crates.id, id)).run();
		return row;
	}

	/** Undo a delete: the crate comes back with its items, in its old place. */
	restore(roomId: string, id: string, now: number): CrateRow | null {
		const where = and(eq(crates.roomId, roomId), eq(crates.id, id), isNotNull(crates.deletedAt));
		const row = this.#db.select().from(crates).where(where).all()[0];
		if (!row) return null;
		this.#db.update(crates).set({ deletedAt: null, updatedAt: now }).where(eq(crates.id, id)).run();
		return { ...row, deletedAt: null, updatedAt: now };
	}

	/** Daily: crates deleted before `before`, with their items, for good. */
	purgeDeleted(before: number): number {
		return this.#db.transaction((tx) => {
			const ids = tx
				.select({ id: crates.id })
				.from(crates)
				.where(lte(crates.deletedAt, before))
				.all()
				.map((r) => r.id);
			if (!ids.length) return 0;
			tx.delete(crateItems).where(inArray(crateItems.crateId, ids)).run();
			tx.delete(crates).where(inArray(crates.id, ids)).run();
			return ids.length;
		});
	}

	/** Rewrites the crate's item order to `list` and stamps the crate. */
	#renumber(tx: Pick<DB, 'update'>, crateId: string, list: CrateItemRow[], now: number): void {
		list.forEach((it, i) => tx.update(crateItems).set({ position: i }).where(eq(crateItems.id, it.id)).run());
		tx.update(crates).set({ updatedAt: now }).where(eq(crates.id, crateId)).run();
	}

	/** Appends the song. Null when the crate already holds it. */
	addItem(crateId: string, mediaId: string, now: number): CrateItemRow | null {
		return this.#db.transaction((tx) => {
			const list = tx
				.select()
				.from(crateItems)
				.where(eq(crateItems.crateId, crateId))
				.orderBy(asc(crateItems.position))
				.all();
			if (list.some((i) => i.mediaId === mediaId)) return null;
			const item: CrateItemRow = { id: ulid(now), crateId, mediaId, position: list.length };
			tx.insert(crateItems).values(item).run();
			tx.update(crates).set({ updatedAt: now }).where(eq(crates.id, crateId)).run();
			return item;
		});
	}

	/** The removed item and the index it held, or null when the crate has no such item. */
	removeItem(crateId: string, itemId: string, now: number): { item: CrateItemRow; index: number } | null {
		return this.#db.transaction((tx) => {
			const list = tx
				.select()
				.from(crateItems)
				.where(eq(crateItems.crateId, crateId))
				.orderBy(asc(crateItems.position))
				.all();
			const index = list.findIndex((i) => i.id === itemId);
			if (index < 0) return null;
			tx.delete(crateItems).where(eq(crateItems.id, itemId)).run();
			this.#renumber(
				tx,
				crateId,
				list.filter((i) => i.id !== itemId),
				now
			);
			return { item: list[index]!, index };
		});
	}

	/** The index the item came from; `not_found` for no such item, `bad_index` for a `toIndex` outside the list. */
	moveItem(crateId: string, itemId: string, toIndex: number, now: number): number | 'not_found' | 'bad_index' {
		return this.#db.transaction((tx) => {
			const list = tx
				.select()
				.from(crateItems)
				.where(eq(crateItems.crateId, crateId))
				.orderBy(asc(crateItems.position))
				.all();
			const from = list.findIndex((i) => i.id === itemId);
			if (from < 0) return 'not_found';
			if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= list.length) return 'bad_index';
			this.#renumber(tx, crateId, moved(list, from, toIndex), now);
			return from;
		});
	}
}
