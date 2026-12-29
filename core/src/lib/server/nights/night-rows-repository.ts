// Your night's rows: every query and write on the night tables that needs nothing held in memory. NightLog
// (repository.ts) extends it with the rules over what it holds: the turn on stage, unkept turns, discards, closes.

import { and, desc, eq, gte, inArray, isNotNull, lt, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import type { DB } from '../db/index';
import { nightDiscards, nightOptOuts, nights, people, performanceCheers, performances, songPrefs } from '../db/schema';
import { namedMidClose, openNight } from './open-night-repository';
import { SongPrefsLog } from '../songs/prefs-repository';
import { ulid } from '../../contract';
import type { PersonRef } from '../../contract/roles';
import {
	SUNG_MIN_PLAY_MS,
	UNKEPT_HOLD_MS,
	type Discard,
	type HistoryOwner,
	type NightSummary,
	type Turn,
	type TurnCounts
} from './night-types';

export type Performance = typeof performances.$inferSelect;
export type Night = typeof nights.$inferSelect;

export class NightRows {
	protected readonly db: DB;
	/** NEW-05: the key and guide each owner saved per song, over what their history remembers. */
	readonly prefs: SongPrefsLog;

	constructor(db: DB) {
		this.db = db;
		this.prefs = new SongPrefsLog(db);
	}

	/** `night_discards` (#2481), so a restart before the night ends still drops what was asked. */
	protected storedDiscards(): Discard[] {
		return this.db
			.select()
			.from(nightDiscards)
			.all()
			.map((r) => ({
				roomId: r.roomId,
				nightId: r.nightId,
				owner: { singerId: r.singerId, personId: r.personId },
				why: r.why,
				sangBefore: r.sangBefore,
				...(r.settledAt === null ? {} : { settledAt: r.settledAt })
			}));
	}

	/** Each room's latest close (#2486). */
	protected latestCloses(): { roomId: string; at: number }[] {
		return this.db
			.select({ roomId: nights.roomId, at: sql<number>`max(${nights.closedAt})` })
			.from(nights)
			.where(isNotNull(nights.closedAt))
			.groupBy(nights.roomId)
			.all()
			.map((r) => ({ roomId: r.roomId, at: Number(r.at) }));
	}

	/** The id the room's next night takes when its first turn is recorded (`nightOf`): its open night not yet begun
	 *  (`ended_at` null, #4051, #5429), so a restart before that turn keeps the id. */
	protected named(roomId: string, db: Pick<DB, 'select'> = this.db): string | undefined {
		const n =
			db === this.db
				? openNight(this.db, roomId)
				: db
						.select({ id: nights.id, endedAt: nights.endedAt, closedAt: nights.closedAt })
						.from(nights)
						.where(and(eq(nights.roomId, roomId), ne(nights.status, 'closed')))
						.all()[0];
		if (n?.endedAt === null) return n.id;
		// The close is in progress (its night is still `ending`): a snapshot meanwhile named a row it opens at its end.
		return n && n.closedAt !== null ? namedMidClose(db, roomId) : undefined;
	}

	/** The room's latest night that has begun (a turn or End the night gave it `ended_at`), or undefined. */
	protected last(roomId: string, db: Pick<DB, 'select'> = this.db) {
		const r = db
			.select({ id: nights.id, startedAt: nights.startedAt, endedAt: nights.endedAt })
			.from(nights)
			.where(and(eq(nights.roomId, roomId), isNotNull(nights.endedAt)))
			.orderBy(desc(nights.endedAt))
			.limit(1)
			.all()[0];
		return r && { ...r, endedAt: r.endedAt! };
	}

	/** #5779: closed nights left with no turn, as a discard's drop or a lapse with none held leaves them. Only past
	 *  UNKEPT_HOLD_MS, which outlasts the night gap and the cold /ended window, so no read of a recent close moves. A
	 *  discard still on the night goes with it (`ON DELETE CASCADE`): `settle` has applied it by then, and a settled
	 *  one expires after the same hold. */
	protected dropEmptyClosed(now: number): void {
		const at = sql`coalesce(${nights.closedAt}, ${nights.endedAt}, ${nights.startedAt})`;
		this.db
			.delete(nights)
			.where(
				and(
					eq(nights.status, 'closed'),
					// Begun only: a row a snapshot named mid-close has no `ended_at` until the close's last step opens it.
					isNotNull(nights.endedAt),
					lte(at, now - UNKEPT_HOLD_MS),
					sql`not exists (select 1 from ${performances} where ${performances.nightId} = ${nights.id})`
				)
			)
			.run();
	}

	protected discardKey(d: Discard) {
		return and(
			eq(nightDiscards.nightId, d.nightId),
			eq(nightDiscards.singerId, d.owner.singerId),
			eq(nightDiscards.why, d.why)
		);
	}

	protected storeDiscard(d: Discard): void {
		this.db
			.insert(nightDiscards)
			.values({
				roomId: d.roomId,
				nightId: d.nightId,
				singerId: d.owner.singerId,
				personId: d.owner.personId,
				why: d.why,
				sangBefore: !!d.sangBefore
			})
			.onConflictDoNothing()
			.run();
	}

	/** "Don't keep my nights" for each subject. */
	protected optOut(tx: Pick<DB, 'select' | 'insert'>, subjects: string[], now: number): void {
		// A subject is a participant or a person; the row names it in the column its kind is keyed by.
		const persons = new Set(
			tx
				.select({ id: people.id })
				.from(people)
				.where(inArray(people.id, subjects))
				.all()
				.map((r) => r.id)
		);
		for (const id of subjects)
			tx.insert(nightOptOuts)
				.values(persons.has(id) ? { personId: id, createdAt: now } : { singerId: id, createdAt: now })
				.onConflictDoNothing()
				.run();
	}

	/** The owner's sung turns (DL-BLD-59), with each night's row, oldest first; one night's when `nightId` is given. */
	protected sungRows(owner: HistoryOwner, nightId?: string): { p: Performance; n: Night }[] {
		return this.db
			.select({ p: performances, n: nights })
			.from(performances)
			.innerJoin(nights, eq(nights.id, performances.nightId))
			.where(and(this.sings(owner), this.sung(), nightId === undefined ? undefined : eq(nights.id, nightId)))
			.orderBy(performances.startedAt)
			.all();
	}

	/** Every night the owner has a turn in, as the singer or a joined duet's partner. */
	protected nightsSungIn(tx: Pick<DB, 'selectDistinct'>, owner: HistoryOwner): { id: string; roomId: string }[] {
		return tx
			.selectDistinct({ id: nights.id, roomId: nights.roomId })
			.from(performances)
			.innerJoin(nights, eq(nights.id, performances.nightId))
			.where(this.sings(owner))
			.all();
	}

	/** The turn's row in `nightId`, and who cheered it. A turn sung again on Try again keeps its row. */
	protected writeTurn(tx: Pick<DB, 'insert' | 'select' | 'update'>, turn: Turn, counts: TurnCounts, nightId: string) {
		const { place: _place, ...performed } = turn;
		const row = { ...performed, keyChanges: counts.keyChanges, nightId };
		const { id } = tx
			.insert(performances)
			.values({ id: ulid(turn.endedAt), ...row })
			.onConflictDoUpdate({
				target: performances.entryId,
				set: {
					endedAt: row.endedAt,
					end: row.end,
					keyShift: row.keyShift,
					guideLevel: row.guideLevel,
					partnerSingerId: row.partnerSingerId ?? null,
					partnerPersonId: row.partnerPersonId ?? null,
					keyChanges: sql`${performances.keyChanges} + ${row.keyChanges}`
				}
			})
			.returning({ id: performances.id })
			.get()!;
		// A turn sung again on Try again keeps its row, so someone who cheered both times is still one person.
		const cheers = [...counts.cheerers.values()].map(({ by, at }) => ({
			performanceId: id,
			singerId: by.singerId,
			personId: by.personId ?? null,
			at
		}));
		if (cheers.length) tx.insert(performanceCheers).values(cheers).onConflictDoNothing().run();
		this.#recount(tx, id);
	}

	#recount(tx: Pick<DB, 'select' | 'update'>, id: string) {
		const { people } = tx
			.select({ people: sql<number>`count(*)` })
			.from(performanceCheers)
			.where(eq(performanceCheers.performanceId, id))
			.get()!;
		tx.update(performances).set({ cheers: people }).where(eq(performances.id, id)).run();
	}

	/** One more person who cheered a turn already written (#6331); none while its row is still to come. */
	protected addCheerer(entryId: string, by: PersonRef, at: number) {
		this.db.transaction((tx) => {
			const row = tx.select({ id: performances.id }).from(performances).where(eq(performances.entryId, entryId)).get();
			if (!row) return;
			const cheer = { performanceId: row.id, singerId: by.singerId, personId: by.personId ?? null, at };
			tx.insert(performanceCheers).values(cheer).onConflictDoNothing().run();
			this.#recount(tx, row.id);
		});
	}

	protected owns(owner: HistoryOwner) {
		return owner.personId
			? or(eq(performances.singerId, owner.singerId), eq(performances.personId, owner.personId))
			: eq(performances.singerId, owner.singerId);
	}

	/** The owner's turns as the singer or a joined duet's partner (D-07): what D-35 counts as "your songs". */
	protected sings(owner: HistoryOwner) {
		const asPartner = owner.personId
			? or(eq(performances.partnerSingerId, owner.singerId), eq(performances.partnerPersonId, owner.personId))
			: eq(performances.partnerSingerId, owner.singerId);
		return or(this.owns(owner), asPartner);
	}

	/** D-35 NightRecap's room-wide half: the most-sung song that night (the earliest first sung on a tie) and how many
	 *  people sang, singers and joined partners alike, from every sung turn of the night, not only the caller's. */
	nightTotals(nightId: string): { topMediaId: string | null; singers: number } {
		const rows = this.db
			.select()
			.from(performances)
			.where(and(eq(performances.nightId, nightId), this.sung()))
			.orderBy(performances.startedAt)
			.all();
		const times = new Map<string, number>();
		const people = new Set<string>();
		for (const r of rows) {
			times.set(r.mediaId, (times.get(r.mediaId) ?? 0) + 1);
			people.add(r.personId ?? r.singerId);
			if (r.partnerSingerId) people.add(r.partnerPersonId ?? r.partnerSingerId);
		}
		let topMediaId: string | null = null;
		for (const [id, n] of times) if (topMediaId === null || n > times.get(topMediaId)!) topMediaId = id;
		return { topMediaId, singers: people.size };
	}

	/** The owner's nights, newest first. Times span the owner's own turns, so no one else's reach them. Only a song
	 *  sung (DL-BLD-59) counts, in the songs and the times, as the history list reads it (`historyOf`): never a failed
	 *  turn, a skip under 30 s or a song cut by End now. A night with none is not one of the owner's. */
	nightsFor(owner: HistoryOwner): NightSummary[] {
		return this.db
			.select({
				id: performances.nightId,
				startedAt: sql<number>`min(${performances.startedAt})`,
				endedAt: sql<number>`max(${performances.endedAt})`,
				songs: sql<number>`count(*)`
			})
			.from(performances)
			.where(and(this.owns(owner), this.sung()))
			.groupBy(performances.nightId)
			.orderBy(desc(sql`2`))
			.all()
			.map((n) => ({ ...n, startedAt: Number(n.startedAt), endedAt: Number(n.endedAt), songs: Number(n.songs) }));
	}

	/** The owner's own turns in one night, oldest first; null when they sang none in it. */
	night(owner: HistoryOwner, nightId: string): { night: NightSummary; turns: Performance[] } | null {
		const turns = this.db
			.select()
			.from(performances)
			.where(and(eq(performances.nightId, nightId), this.owns(owner)))
			.orderBy(performances.startedAt)
			.all();
		if (turns.length === 0) return null;
		const night = {
			id: nightId,
			startedAt: turns[0]!.startedAt,
			endedAt: Math.max(...turns.map((t) => t.endedAt)),
			songs: turns.length
		};
		return { night, turns };
	}

	/** Every turn the owner can read, oldest first: what "Your songs" and the export are built from. */
	turnsFor(owner: HistoryOwner): Performance[] {
		return this.db.select().from(performances).where(this.owns(owner)).orderBy(performances.endedAt).all();
	}

	/** Whether the owner's rows hold a song sung (DL-BLD-59) that started before `before`. */
	protected sangInRows(owner: HistoryOwner, before: number): boolean {
		return (
			this.db
				.select({ id: performances.id })
				.from(performances)
				.where(and(this.owns(owner), lt(performances.startedAt, before), this.sung()))
				.limit(1)
				.all().length > 0
		);
	}

	/** How many songs the singer's rows hold sung to the end. */
	protected finishedRows(singerId: string): number {
		return this.db
			.select({ n: sql<number>`count(*)` })
			.from(performances)
			.where(and(eq(performances.singerId, singerId), eq(performances.end, 'finished')))
			.get()!.n;
	}

	/** D-39 cold /ended: the room's latest night End the night closed at or after `since`, with who ended it. */
	lastClosed(
		roomId: string,
		since: number
	): { id: string; startedAt: number; closedAt: number; by: PersonRef | null } | null {
		const r = this.db
			.select()
			.from(nights)
			.where(and(eq(nights.roomId, roomId), gte(nights.closedAt, since)))
			.orderBy(desc(nights.closedAt))
			.limit(1)
			.all()[0];
		if (!r || r.closedAt === null) return null;
		const by = r.endedBySingerId
			? { singerId: r.endedBySingerId, ...(r.endedByPersonId ? { personId: r.endedByPersonId } : {}) }
			: null;
		return { id: r.id, startedAt: r.startedAt, closedAt: r.closedAt, by };
	}

	/** D-39: when the room's night `id` started, or null when it has not begun (nothing sung, not ended). */
	startedAtOf(id: string): number | null {
		return this.startedAt(id) ?? null;
	}

	protected startedAt(id: string): number | undefined {
		return this.db
			.select({ at: nights.startedAt })
			.from(nights)
			.where(and(eq(nights.id, id), isNotNull(nights.endedAt)))
			.all()[0]?.at;
	}

	/** D-39: the room's last End the night before `at`, or null. */
	closedBefore(roomId: string, at: number): number | null {
		const r = this.db
			.select({ at: sql<number | null>`max(${nights.closedAt})` })
			.from(nights)
			.where(and(eq(nights.roomId, roomId), lt(nights.closedAt, at)))
			.get();
		return r?.at ?? null;
	}

	/** D-39 cold /ended: did any of these ids (a singer's, a person's) cheer a turn in the room over [from, to)? */
	protected cheeredIn(roomId: string, ids: string[], from: number, to: number): boolean {
		return !!this.db
			.select({ id: performances.id })
			.from(performanceCheers)
			.innerJoin(performances, eq(performances.id, performanceCheers.performanceId))
			.where(
				and(
					eq(performances.roomId, roomId),
					gte(performances.startedAt, from),
					lt(performances.startedAt, to),
					or(inArray(performanceCheers.singerId, ids), inArray(performanceCheers.personId, ids))
				)
			)
			.limit(1)
			.all()[0];
	}

	/** DL-BLD-59: finished, or skipped (End song included) after SUNG_MIN_PLAY_MS. A failed turn never counts.
	 *  shortcut: playback is end minus start, so a pause counts as played; store played time if that matters. */
	protected sung() {
		return or(
			eq(performances.end, 'finished'),
			and(
				eq(performances.end, 'skipped'),
				gte(sql`${performances.endedAt} - ${performances.startedAt}`, SUNG_MIN_PLAY_MS)
			)
		);
	}

	/** D-10 room loves: songs sung in the room since `since`, most sung, then most cheered, then latest. */
	roomFavourites(roomId: string, since: number): string[] {
		return this.db
			.select({ mediaId: performances.mediaId })
			.from(performances)
			.where(and(eq(performances.roomId, roomId), gte(performances.endedAt, since), this.sung()))
			.groupBy(performances.mediaId)
			.orderBy(desc(sql`count(*)`), desc(sql`sum(${performances.cheers})`), desc(sql`max(${performances.endedAt})`))
			.all()
			.map((r) => r.mediaId);
	}

	/** D-10 sung tonight: the night's songs, newest first, each once. */
	nightSongs(nightId: string): string[] {
		return this.db
			.select({ mediaId: performances.mediaId })
			.from(performances)
			.where(and(eq(performances.nightId, nightId), this.sung()))
			.groupBy(performances.mediaId)
			.orderBy(desc(sql`max(${performances.endedAt})`))
			.all()
			.map((r) => r.mediaId);
	}

	/** D-10 you sang last time: a kept person's songs from their latest night other than `tonight` and the nights in
	 *  `gone`, in the order sung. */
	protected songsOfLastNight(personId: string, tonight: string | null, gone: string[]): string[] {
		const mine = and(
			eq(performances.personId, personId),
			this.sung(),
			gone.length ? notInArray(performances.nightId, gone) : undefined
		);
		const last = this.db
			.select({ nightId: performances.nightId })
			.from(performances)
			.where(tonight ? and(mine, ne(performances.nightId, tonight)) : mine)
			.orderBy(desc(performances.endedAt))
			.limit(1)
			.all()[0];
		if (!last) return [];
		return this.db
			.select({ mediaId: performances.mediaId })
			.from(performances)
			.where(and(mine, eq(performances.nightId, last.nightId)))
			.groupBy(performances.mediaId)
			.orderBy(sql`min(${performances.endedAt})`)
			.all()
			.map((r) => r.mediaId);
	}

	/** Keep me's rows: the singer's turns, cheers, drops and duets as a partner become the person's, and so does their
	 *  "Don't keep my nights". */
	protected linkRows(tx: Pick<DB, 'update' | 'select' | 'insert'>, singerId: string, personId: string, now: number) {
		tx.update(performances).set({ personId }).where(eq(performances.singerId, singerId)).run();
		tx.update(performanceCheers).set({ personId }).where(eq(performanceCheers.singerId, singerId)).run();
		tx.update(nightDiscards).set({ personId }).where(eq(nightDiscards.singerId, singerId)).run();
		// A song setting is owned once (`song_prefs_one_owner`), so the person takes it from the singer. NEW-05.
		tx.update(songPrefs).set({ singerId: null, personId }).where(eq(songPrefs.singerId, singerId)).run();
		// A duet they sang as the partner is theirs too, on any phone or night (#3882).
		tx.update(performances).set({ partnerPersonId: personId }).where(eq(performances.partnerSingerId, singerId)).run();
		const optedOut = tx.select().from(nightOptOuts).where(eq(nightOptOuts.singerId, singerId)).all().length > 0;
		if (optedOut) tx.insert(nightOptOuts).values({ personId, createdAt: now }).onConflictDoNothing().run();
	}

	/** Delete me's rows on others' turns and nights: no longer naming the person, nor any of their phones. */
	protected unnameRows(tx: Pick<DB, 'update'>, personId: string, singerIds: string[]) {
		// Someone else's duet stays theirs, without naming the person who asked to be forgotten.
		const asPartner = singerIds.length
			? or(eq(performances.partnerPersonId, personId), inArray(performances.partnerSingerId, singerIds))
			: eq(performances.partnerPersonId, personId);
		tx.update(performances).set({ partnerSingerId: null, partnerPersonId: null }).where(asPartner).run();
		// A night they ended stays the room's, no longer naming who ended it, nor does one still in its Undo window
		// (#3826).
		const endedBy = singerIds.length
			? or(eq(nights.endedByPersonId, personId), inArray(nights.endedBySingerId, singerIds))
			: eq(nights.endedByPersonId, personId);
		tx.update(nights).set({ endedBySingerId: null, endedByPersonId: null }).where(endedBy).run();
	}

	/** Recording is on unless the singer, or the person they are kept as, said "Don't keep my nights". */
	isRecording(subjects: (string | null)[]): boolean {
		const ids = subjects.filter((s): s is string => !!s);
		return this.db.select().from(nightOptOuts).where(this.optedOut(ids)).all().length === 0;
	}

	/** Ids are a participant's or a person's; both are ULIDs, so one list matches either column. */
	protected optedOut(ids: string[]) {
		return or(inArray(nightOptOuts.singerId, ids), inArray(nightOptOuts.personId, ids));
	}
}
