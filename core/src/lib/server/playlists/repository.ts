// Playlists (03 D-08): the rows, always read through the caller's own owner. See docs/SERVER.md#playlists.
import { and, asc, eq, gte, inArray, isNotNull, notInArray, or, sql } from 'drizzle-orm';
import type { DB } from '../db/index';
import { participants, playlistItems, playlists } from '../db/schema';
import { ulid } from '../../contract';
import { GUEST_NIGHTS_RETENTION_MS, type HistoryOwner } from '../nights/repository';

export type PlaylistRow = typeof playlists.$inferSelect;
export type PlaylistItemRow = typeof playlistItems.$inferSelect;
/** What a delete took, so a restore within its window puts back exactly that. */
export interface Deleted {
	playlist: PlaylistRow;
	items: PlaylistItemRow[];
}

export class Playlists {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	#owns(owner: HistoryOwner) {
		const singer = and(eq(playlists.ownerKind, 'singer'), eq(playlists.ownerId, owner.singerId));
		return owner.personId
			? or(singer, and(eq(playlists.ownerKind, 'person'), eq(playlists.ownerId, owner.personId)))
			: singer;
	}

	listFor(owner: HistoryOwner): PlaylistRow[] {
		return (
			this.#db
				.select()
				.from(playlists)
				.where(this.#owns(owner))
				// Newest first; the ULID breaks a tie, so two lists made in the same millisecond keep one order.
				.orderBy(sql`${playlists.updatedAt} DESC`, sql`${playlists.id} DESC`)
				.all()
		);
	}

	/** The playlist when `owner` owns it, else null: the one ownership check every id route goes through. */
	get(owner: HistoryOwner, id: string): PlaylistRow | null {
		return (
			this.#db
				.select()
				.from(playlists)
				.where(and(this.#owns(owner), eq(playlists.id, id)))
				.all()[0] ?? null
		);
	}

	itemsOf(ids: string[]): PlaylistItemRow[] {
		if (!ids.length) return [];
		return this.#db
			.select()
			.from(playlistItems)
			.where(inArray(playlistItems.playlistId, ids))
			.orderBy(asc(playlistItems.position))
			.all();
	}

	/** A kept caller's playlist belongs to the person, so every phone of theirs has it; a guest's to tonight's singer. */
	create(owner: HistoryOwner, name: string, now: number): PlaylistRow {
		const row: PlaylistRow = {
			id: ulid(now),
			ownerKind: owner.personId ? 'person' : 'singer',
			ownerId: owner.personId ?? owner.singerId,
			name,
			createdAt: now,
			updatedAt: now
		};
		this.#db.insert(playlists).values(row).run();
		return row;
	}

	rename(owner: HistoryOwner, id: string, name: string, now: number): PlaylistRow | null {
		const row = this.get(owner, id);
		if (!row) return null;
		this.#db.update(playlists).set({ name, updatedAt: now }).where(eq(playlists.id, id)).run();
		return { ...row, name, updatedAt: now };
	}

	remove(owner: HistoryOwner, id: string): Deleted | null {
		return this.#db.transaction((tx) => {
			const playlist = tx
				.select()
				.from(playlists)
				.where(and(this.#owns(owner), eq(playlists.id, id)))
				.all()[0];
			if (!playlist) return null;
			const items = tx.select().from(playlistItems).where(eq(playlistItems.playlistId, id)).all();
			tx.delete(playlistItems).where(eq(playlistItems.playlistId, id)).run();
			tx.delete(playlists).where(eq(playlists.id, id)).run();
			return { playlist, items };
		});
	}

	/** Puts a deleted playlist back. Its owner may have been kept since, so it goes to `owner`'s current home. */
	restore(owner: HistoryOwner, d: Deleted): PlaylistRow {
		const playlist: PlaylistRow = {
			...d.playlist,
			ownerKind: owner.personId ? 'person' : 'singer',
			ownerId: owner.personId ?? owner.singerId
		};
		this.#db.transaction((tx) => {
			tx.insert(playlists).values(playlist).run();
			if (d.items.length) tx.insert(playlistItems).values(d.items).run();
		});
		return playlist;
	}

	/** The list's items in order, after `write` changes them: positions are renumbered 0…n-1 and the list is touched.
	 *  False from `write` (nothing changed) leaves the list as it was. */
	editItems(
		id: string,
		now: number,
		write: (items: PlaylistItemRow[]) => PlaylistItemRow[] | false
	): PlaylistItemRow[] {
		return this.#db.transaction((tx) => {
			const items = tx
				.select()
				.from(playlistItems)
				.where(eq(playlistItems.playlistId, id))
				.orderBy(asc(playlistItems.position))
				.all();
			const next = write(items);
			if (!next) return items;
			tx.delete(playlistItems).where(eq(playlistItems.playlistId, id)).run();
			const placed = next.map((it, position) => ({ ...it, position }));
			if (placed.length) tx.insert(playlistItems).values(placed).run();
			tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, id)).run();
			return placed;
		});
	}

	/** The latest add of each song to anyone's playlist, keyed `source \0 ref`: an add counts as use for eviction. */
	lastAddedByOrigin(): Map<string, number> {
		const rows = this.#db
			.select({
				source: playlistItems.mediaRefSource,
				ref: playlistItems.mediaRef,
				at: sql<number>`max(${playlistItems.addedAt})`
			})
			.from(playlistItems)
			.groupBy(playlistItems.mediaRefSource, playlistItems.mediaRef)
			.all();
		return new Map(rows.map((r) => [`${r.source}\u0000${r.ref}`, r.at]));
	}

	/** Keep me: a guest's playlists become the person's. */
	linkPerson(singerId: string, personId: string): void {
		this.#db
			.update(playlists)
			.set({ ownerKind: 'person', ownerId: personId })
			.where(and(eq(playlists.ownerKind, 'singer'), eq(playlists.ownerId, singerId)))
			.run();
	}

	/** D-34 forget: the person's playlists made tonight (since `since`, the night's join) go back to tonight's singer,
	 *  so the night keeps working; `forgetPerson` then deletes the rest. */
	handBack(personId: string, singerId: string, since: number): void {
		this.#db
			.update(playlists)
			.set({ ownerKind: 'singer', ownerId: singerId })
			.where(and(eq(playlists.ownerKind, 'person'), eq(playlists.ownerId, personId), gte(playlists.createdAt, since)))
			.run();
	}

	/** Delete me: the person's playlists and those of every singer row of theirs, with their items. */
	forgetPerson(personId: string, singerIds: string[]): void {
		const person = and(eq(playlists.ownerKind, 'person'), eq(playlists.ownerId, personId));
		this.#deleteWhere(
			singerIds.length
				? or(person, and(eq(playlists.ownerKind, 'singer'), inArray(playlists.ownerId, singerIds)))!
				: person!
		);
	}

	/** Daily, with the guest nights sweep: a guest's playlists once neither the singer nor a playlist of theirs has
	 *  been active for the retention window. */
	sweepGuests(now: number): number {
		const cutoff = now - GUEST_NIGHTS_RETENTION_MS;
		const recent = this.#db
			.selectDistinct({ id: playlists.ownerId })
			.from(playlists)
			.where(and(eq(playlists.ownerKind, 'singer'), sql`${playlists.updatedAt} > ${cutoff}`));
		// A singer row linked to a person is kept, not a guest, so its playlists wait for Delete me like the person's.
		const activeOrKept = this.#db
			.select({ id: participants.id })
			.from(participants)
			.where(
				or(
					sql`${participants.joinedAt} > ${cutoff}`,
					sql`${participants.lastSungAt} > ${cutoff}`,
					isNotNull(participants.personId)
				)
			);
		return this.#deleteWhere(
			and(
				eq(playlists.ownerKind, 'singer'),
				notInArray(playlists.ownerId, recent),
				notInArray(playlists.ownerId, activeOrKept)
			)!
		);
	}

	#deleteWhere(where: ReturnType<typeof and> & object): number {
		return this.#db.transaction((tx) => {
			const ids = tx
				.select({ id: playlists.id })
				.from(playlists)
				.where(where)
				.all()
				.map((r) => r.id);
			if (!ids.length) return 0;
			tx.delete(playlistItems).where(inArray(playlistItems.playlistId, ids)).run();
			tx.delete(playlists).where(inArray(playlists.id, ids)).run();
			return ids.length;
		});
	}
}
