// Your night: each singer's own turns, grouped into nights, for their recap. See docs/SERVER.md#your-night.

import {
	and,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	ne,
	notInArray,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import type { DB } from '../db/index';
import { nightDiscards, nightOptOuts, nights, people, performanceCheers, performances } from '../db/schema';
import { namedMidClose, openNight, takeOpen } from './open-night-repository';
import { ulid } from '../../contract';
import type { PersonRef } from '../../contract/roles';

/** A room's night ends after this long with no turn; the next turn starts a new one. */
export const NIGHT_GAP_MS = 6 * 3_600_000;
/** A guest's turns go after this; a kept person's stay until Delete me. */
export const GUEST_NIGHTS_RETENTION_MS = 90 * 86_400_000;
export const NIGHT_SWEEP_EVERY_MS = 86_400_000;
/** DL-BLD-59: a skipped turn counts as sung after this much playback; under it, it was a wrong pick or false start. */
export const SUNG_MIN_PLAY_MS = 30_000;

/** `cut`: still on stage when End the night closed it (#5357). It never counts as sung, as the finale's totals, read
 *  in the Undo window before it was written, never counted it; it is ended at End now, not at the close. */
export type TurnEnd = 'finished' | 'skipped' | 'failed' | 'cut';

export interface Turn {
	roomId: string;
	singerId: string;
	personId: string | null;
	mediaId: string;
	entryId: string;
	startedAt: number;
	endedAt: number;
	end: TurnEnd;
	keyShift: number;
	guideLevel: number | null;
	/** A joined duet's partner (D-07); absent for a solo. */
	partnerSingerId?: string | null;
	partnerPersonId?: string | null;
	/** D-35 `nights.place`: the room's name, written when the night's first turn makes the row. */
	place?: string | null;
}

export interface TurnCounts {
	keyChanges: number;
	/** Who cheered, one entry per person (keyed by person id once kept, else singer id), and when they first did (D-06). */
	cheerers: Map<string, { by: PersonRef; at: number }>;
}

const noCounts = (): TurnCounts => ({ keyChanges: 0, cheerers: new Map() });

/** Whose history a read or delete covers: tonight's singer, and their kept person when the device proves it. */
export interface HistoryOwner {
	singerId: string;
	personId: string | null;
}

export interface NightSummary {
	id: string;
	startedAt: number;
	endedAt: number;
	songs: number;
}

export type Performance = typeof performances.$inferSelect;
export type Night = typeof nights.$inferSelect;

/** D-35: a night whose rows of `owner` go when it ends instead of being kept: Delete history (tonight is kept for the
 *  room's live recap) or Keep turned off mid-night. */
interface Discard {
	roomId: string;
	nightId: string;
	owner: HistoryOwner;
	why: 'history' | 'keep';
	/** Delete history: they had sung before tonight, so tonight's recap still does not count them a first (D-17). */
	sangBefore?: boolean;
	/** When the night was found ended. Kept for UNKEPT_HOLD_MS after, since the turn End the night stopped is written
	 *  just after the close (`recordTurn` defers it), and the next settle drops it too. */
	settledAt?: number;
}

/** A turn as the room's recap reads it (D-17): a kept row, or one held in memory for someone who opted out. */
export interface RecapTurn {
	roomId: string;
	entryId: string;
	singerId: string;
	personId: string | null;
	partnerSingerId: string | null;
	partnerPersonId: string | null;
	mediaId: string;
	startedAt: number;
	endedAt: number;
	end: TurnEnd;
	/** People who cheered. */
	cheers: number;
	/** The singer said "Don't keep my nights": never written, counted in the recap, never named. */
	unkept?: true;
}

/** How long an unkept turn is held for the recap: as far back as "Tonight" looks. */
export const UNKEPT_HOLD_MS = 48 * 3_600_000;

export class NightLog {
	#db: DB;
	/** Key changes and cheers for each turn on stage, flushed into its row when it ends.
	 *  shortcut: in memory, so a restart mid-song loses that song's counts; persist them if that ever matters. */
	#tally = new Map<string, TurnCounts>();
	/** `finishedBy`, read once per singer: every snapshot of every socket asks. */
	#finished = new Map<string, number>();
	/** Per room, when End the night closed its night (D-23): a turn that starts after it begins the next night. Read
	 *  back from `nights.closed_at` at start (#2486), so a restart inside NIGHT_GAP_MS still knows. */
	#closedAt = new Map<string, number>();
	/** Per room, who ended that close (D-39), for a night whose first row is written after it. */
	#closedBy = new Map<string, PersonRef | null>();
	/** Tonight's turns of people who opted out, so the recap counts them (OD-12). In memory only, never written:
	 *  a restart forgets them, which under-counts rather than keeps what they asked not to be kept. */
	#unkept: RecapTurn[] = [];
	/** By entry: the partner of a KEPT duet row who opted out, never written to the row (#2434), held so tonight's
	 *  recap still counts them. Same in-memory rule as `#unkept`. */
	#unkeptPartners = new Map<string, { partnerSingerId: string; partnerPersonId: string | null; endedAt: number }>();
	/** Mirrors `night_discards` (#2481), so a restart before the night ends still drops what was asked. */
	#discards: Discard[] = [];
	#version = 0;

	constructor(db: DB) {
		this.#db = db;
		this.#discards = db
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
		// Each room's latest close (#2486).
		for (const r of db
			.select({ roomId: nights.roomId, at: sql<number>`max(${nights.closedAt})` })
			.from(nights)
			.where(isNotNull(nights.closedAt))
			.groupBy(nights.roomId)
			.all())
			this.#closedAt.set(r.roomId, Number(r.at));
		for (const [roomId, at] of this.#closedAt) this.#closedBy.set(roomId, this.lastClosed(roomId, at)?.by ?? null);
	}

	/** The id the room's next night takes when its first turn is recorded (`nightOf`): its open night not yet begun
	 *  (`ended_at` null, #4051, #5429), so a restart before that turn keeps the id. */
	#named(roomId: string, db: Pick<DB, 'select'> = this.#db): string | undefined {
		const n =
			db === this.#db
				? openNight(this.#db, roomId)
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
	#last(roomId: string, db: Pick<DB, 'select'> = this.#db) {
		const r = db
			.select({ id: nights.id, startedAt: nights.startedAt, endedAt: nights.endedAt })
			.from(nights)
			.where(and(eq(nights.roomId, roomId), isNotNull(nights.endedAt)))
			.orderBy(desc(nights.endedAt))
			.limit(1)
			.all()[0];
		return r && { ...r, endedAt: r.endedAt! };
	}

	/** At boot (#2481): drop what a Delete history or Keep off asked for, for each night that ended while we were down. */
	settlePending(now: number): void {
		this.#settle(now);
		this.#dropEmptyClosed(now);
	}

	/** #5779: closed nights left with no turn, as a discard's drop or a lapse with none held leaves them. Only past
	 *  UNKEPT_HOLD_MS, which outlasts the night gap and the cold /ended window, so no read of a recent close moves. A
	 *  discard still on the night goes with it (`ON DELETE CASCADE`): `#settle` has applied it by then, and a settled
	 *  one expires after the same hold. */
	#dropEmptyClosed(now: number): void {
		const at = sql`coalesce(${nights.closedAt}, ${nights.endedAt}, ${nights.startedAt})`;
		this.#db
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

	#discardKey(d: Discard) {
		return and(
			eq(nightDiscards.nightId, d.nightId),
			eq(nightDiscards.singerId, d.owner.singerId),
			eq(nightDiscards.why, d.why)
		);
	}

	/** Bumped by every write, so a cached recap knows to rebuild. */
	get version(): number {
		return this.#version;
	}

	#counts(entryId: string) {
		let t = this.#tally.get(entryId);
		if (!t) {
			// Only the turn on stage counts, so one that left another way (removed, its song deleted) goes here.
			this.#tally.clear();
			this.#tally.set(entryId, (t = noCounts()));
		}
		return t;
	}

	keyChanged(entryId: string): void {
		this.#counts(entryId).keyChanges++;
	}

	/** One person's cheer: a second from the same person adds nothing (D-06 counts people). */
	cheered(entryId: string, by: PersonRef, at: number): void {
		const { cheerers } = this.#counts(entryId);
		const key = by.personId ?? by.singerId;
		if (!cheerers.has(key)) cheerers.set(key, { by, at });
	}

	/** A turn's counts, taken the moment it ends. */
	take(entryId: string): TurnCounts {
		const counts = this.#tally.get(entryId) ?? noCounts();
		this.#tally.delete(entryId);
		return counts;
	}

	/** One row per entry. A failed turn sung again on Try again keeps its row and takes the later outcome. */
	record(turn: Turn, counts: TurnCounts): void {
		this.#version++;
		this.#finished.delete(turn.singerId);
		// The lead keeps their nights, the partner did not: the row is the lead's alone (OD-12, #2434).
		if (turn.partnerSingerId && !this.isRecording([turn.partnerSingerId, turn.partnerPersonId ?? null])) {
			this.#holdPartner(turn.entryId, turn.partnerSingerId, turn.partnerPersonId ?? null, turn.endedAt);
			turn = { ...turn, partnerSingerId: null, partnerPersonId: null };
		} else this.#unkeptPartners.delete(turn.entryId);
		this.#db.transaction((tx) => {
			const last = this.#last(turn.roomId, tx);
			let nightId: string;
			if (last && this.#continues(turn.roomId, last, turn.startedAt)) {
				nightId = last.id;
				tx.update(nights)
					// A turn End the night stopped can land after its night's songless row (`close`), so it moves the start.
					.set({ startedAt: Math.min(last.startedAt, turn.startedAt), endedAt: Math.max(last.endedAt, turn.endedAt) })
					.where(eq(nights.id, nightId))
					.run();
			} else {
				// The night's very first song, stopped by End the night: the close came before this row began, so it is
				// stored here, or a restart would forget it (#2486).
				const closed = this.#closedAt.get(turn.roomId);
				const closes = closed !== undefined && turn.startedAt < closed;
				const by = closes ? this.#closedBy.get(turn.roomId) : null;
				const begun = {
					startedAt: turn.startedAt,
					endedAt: turn.endedAt,
					place: turn.place ?? null,
					closedAt: closes ? closed : null,
					endedBySingerId: by?.singerId ?? null,
					endedByPersonId: by?.personId ?? null
				};
				// The row the snapshot already named for this night, if it named one (`nightOf`), begins; a new one takes
				// the live state of the night that lapsed (open-night-repository.ts).
				nightId = this.#named(turn.roomId, tx) ?? ulid(turn.startedAt);
				tx.insert(nights)
					.values({ id: nightId, roomId: turn.roomId, ...begun })
					.onConflictDoUpdate({ target: nights.id, set: begun })
					.run();
				takeOpen(tx, turn.roomId, nightId);
			}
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
			const { people } = tx
				.select({ people: sql<number>`count(*)` })
				.from(performanceCheers)
				.where(eq(performanceCheers.performanceId, id))
				.get()!;
			tx.update(performances).set({ cheers: people }).where(eq(performances.id, id)).run();
		});
	}

	#owns(owner: HistoryOwner) {
		return owner.personId
			? or(eq(performances.singerId, owner.singerId), eq(performances.personId, owner.personId))
			: eq(performances.singerId, owner.singerId);
	}

	/** The owner's turns as the singer or a joined duet's partner (D-07): what D-35 counts as "your songs". */
	#sings(owner: HistoryOwner) {
		const asPartner = owner.personId
			? or(eq(performances.partnerSingerId, owner.singerId), eq(performances.partnerPersonId, owner.personId))
			: eq(performances.partnerSingerId, owner.singerId);
		return or(this.#owns(owner), asPartner);
	}

	/** D-35: the owner's sung turns (DL-BLD-59) in their ENDED nights, with each night's row, oldest first. A night
	 *  still going, or one a Delete history or Keep off will drop when it ends, is not in it. */
	historyOf(owner: HistoryOwner, now: number, nightId?: string): { p: Performance; n: Night }[] {
		this.#settle(now);
		return this.#db
			.select({ p: performances, n: nights })
			.from(performances)
			.innerJoin(nights, eq(nights.id, performances.nightId))
			.where(and(this.#sings(owner), this.#sung(), nightId === undefined ? undefined : eq(nights.id, nightId)))
			.orderBy(performances.startedAt)
			.all()
			.filter(({ n }) => this.#ended(n.roomId, n.id, now));
	}

	/** D-35 NightRecap's room-wide half: the most-sung song that night (the earliest first sung on a tie) and how many
	 *  people sang, singers and joined partners alike, from every sung turn of the night, not only the caller's. */
	nightTotals(nightId: string): { topMediaId: string | null; singers: number } {
		const rows = this.#db
			.select()
			.from(performances)
			.where(and(eq(performances.nightId, nightId), this.#sung()))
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

	/** A night is over once it is not the room's current one, nor the id the room's next night will take. */
	#ended(roomId: string, nightId: string, now: number): boolean {
		const current = this.currentNight(roomId, now);
		return current !== nightId && (current !== null || this.#named(roomId) !== nightId);
	}

	/** Drops what a discard marked, for each night that has ended since. */
	#settle(now: number): void {
		const old = this.#discards.filter((d) => d.settledAt !== undefined && d.settledAt <= now - UNKEPT_HOLD_MS);
		if (old.length) {
			this.#discards = this.#discards.filter((d) => !old.includes(d));
			this.#db.transaction((tx) => {
				for (const d of old) tx.delete(nightDiscards).where(this.#discardKey(d)).run();
			});
		}
		const due = this.#discards.filter((d) => this.#ended(d.roomId, d.nightId, now));
		if (!due.length) return;
		this.#db.transaction((tx) => {
			for (const d of due) {
				if (d.settledAt === undefined) {
					d.settledAt = now;
					tx.update(nightDiscards).set({ settledAt: now }).where(this.#discardKey(d)).run();
				}
				this.#dropNights(tx, d.owner, [d.nightId], now);
			}
		});
	}

	/** The owner's own rows in `nightIds` and their name on others' duets, then any of those nights left empty. A
	 *  turn the recap still reads is held for it instead, unnamed, as Keep off holds it (D-17, OD-12). */
	#dropNights(
		tx: Pick<DB, 'delete' | 'update' | 'select' | 'selectDistinct'>,
		owner: HistoryOwner,
		nightIds: string[],
		now: number
	) {
		if (!nightIds.length) return;
		const inThem = inArray(performances.nightId, nightIds);
		const recent = gte(performances.endedAt, now - UNKEPT_HOLD_MS);
		for (const p of tx
			.select()
			.from(performances)
			.where(and(inThem, this.#owns(owner), recent))
			.all()) {
			this.#unkept = this.#unkept.filter((t) => t.entryId !== p.entryId);
			const { roomId, entryId, singerId, personId, partnerSingerId, partnerPersonId, mediaId } = p;
			const { startedAt, endedAt, end, cheers } = p;
			this.#unkept.push({
				roomId,
				entryId,
				singerId,
				personId,
				partnerSingerId,
				partnerPersonId,
				mediaId,
				startedAt,
				endedAt,
				end,
				cheers,
				unkept: true
			});
		}
		this.#drop(tx, and(inThem, this.#owns(owner)));
		const partner = owner.personId
			? or(eq(performances.partnerSingerId, owner.singerId), eq(performances.partnerPersonId, owner.personId))
			: eq(performances.partnerSingerId, owner.singerId);
		for (const p of tx
			.select()
			.from(performances)
			.where(and(inThem, partner, recent))
			.all())
			this.#holdPartner(p.entryId, p.partnerSingerId!, p.partnerPersonId, p.endedAt);
		tx.update(performances).set({ partnerSingerId: null, partnerPersonId: null }).where(and(inThem, partner)).run();
		const kept = new Set(
			tx
				.selectDistinct({ id: performances.nightId })
				.from(performances)
				.where(inThem)
				.all()
				.map((r) => r.id)
		);
		const empty = nightIds.filter((id) => !kept.has(id));
		// A night not yet closed carries the room's live state and the close's crash marker (#5773): it stays, and the
		// settle after its close drops it.
		if (empty.length)
			tx.delete(nights)
				.where(and(inArray(nights.id, empty), eq(nights.status, 'closed')))
				.run();
	}

	/** Nights whose rows of this person a discard will drop: already out of "You sang last time" (D-10). */
	#discarded(personId: string): string[] {
		return this.#discards.filter((d) => d.owner.personId === personId).map((d) => d.nightId);
	}

	/** The owner's nights, newest first. Times span the owner's own turns, so no one else's reach them. Only a song
	 *  sung (DL-BLD-59) counts, in the songs and the times, as the history list reads it (`historyOf`): never a failed
	 *  turn, a skip under 30 s or a song cut by End now. A night with none is not one of the owner's. */
	nightsFor(owner: HistoryOwner): NightSummary[] {
		return this.#db
			.select({
				id: performances.nightId,
				startedAt: sql<number>`min(${performances.startedAt})`,
				endedAt: sql<number>`max(${performances.endedAt})`,
				songs: sql<number>`count(*)`
			})
			.from(performances)
			.where(and(this.#owns(owner), this.#sung()))
			.groupBy(performances.nightId)
			.orderBy(desc(sql`2`))
			.all()
			.map((n) => ({ ...n, startedAt: Number(n.startedAt), endedAt: Number(n.endedAt), songs: Number(n.songs) }));
	}

	/** The owner's own turns in one night, oldest first; null when they sang none in it. */
	night(owner: HistoryOwner, nightId: string): { night: NightSummary; turns: Performance[] } | null {
		const turns = this.#db
			.select()
			.from(performances)
			.where(and(eq(performances.nightId, nightId), this.#owns(owner)))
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
		return this.#db.select().from(performances).where(this.#owns(owner)).orderBy(performances.endedAt).all();
	}

	#holdPartner(entryId: string, partnerSingerId: string, partnerPersonId: string | null, endedAt: number): void {
		for (const [id, p] of this.#unkeptPartners)
			if (p.endedAt <= endedAt - UNKEPT_HOLD_MS) this.#unkeptPartners.delete(id);
		this.#unkeptPartners.set(entryId, { partnerSingerId, partnerPersonId, endedAt });
	}

	/** The turn of someone who opted out, held for the recap instead of written. Try again replaces it, as a row. */
	holdUnkept(turn: Turn, counts: TurnCounts): void {
		this.#version++;
		const kept = this.#unkept.filter((t) => t.entryId !== turn.entryId && t.endedAt > turn.endedAt - UNKEPT_HOLD_MS);
		this.#unkept = [
			...kept,
			{
				roomId: turn.roomId,
				entryId: turn.entryId,
				singerId: turn.singerId,
				personId: turn.personId,
				partnerSingerId: turn.partnerSingerId ?? null,
				partnerPersonId: turn.partnerPersonId ?? null,
				mediaId: turn.mediaId,
				startedAt: turn.startedAt,
				endedAt: turn.endedAt,
				end: turn.end,
				cheers: counts.cheerers.size,
				unkept: true
			}
		];
	}

	/** The room's turns that started at or after `since`, kept and unkept, oldest first: what the recap reads. */
	recapTurns(roomId: string, since: number): RecapTurn[] {
		const rows = this.#db
			.select()
			.from(performances)
			.where(and(eq(performances.roomId, roomId), gte(performances.startedAt, since)))
			.all()
			.map((p): RecapTurn => ({
				roomId: p.roomId,
				entryId: p.entryId,
				singerId: p.singerId,
				personId: p.personId,
				partnerSingerId: p.partnerSingerId ?? this.#unkeptPartners.get(p.entryId)?.partnerSingerId ?? null,
				partnerPersonId: p.partnerPersonId ?? this.#unkeptPartners.get(p.entryId)?.partnerPersonId ?? null,
				mediaId: p.mediaId,
				startedAt: p.startedAt,
				endedAt: p.endedAt,
				end: p.end,
				cheers: p.cheers
			}));
		const held = this.#unkept.filter((t) => t.roomId === roomId && t.startedAt >= since);
		return [...rows, ...held].sort((a, b) => a.startedAt - b.startedAt);
	}

	/** Whether this singer, or the person they are kept as, sang a song (DL-BLD-59) that started before `before`. */
	sangBefore(owner: HistoryOwner, before: number): boolean {
		const same = (o: HistoryOwner) =>
			o.singerId === owner.singerId || (!!owner.personId && o.personId === owner.personId);
		if (this.#discards.some((d) => d.sangBefore && d.settledAt === undefined && same(d.owner))) return true;
		return (
			this.#db
				.select({ id: performances.id })
				.from(performances)
				.where(and(this.#owns(owner), lt(performances.startedAt, before), this.#sung()))
				.limit(1)
				.all().length > 0
		);
	}

	/** Tonight's singer's songs sung to the end (D-20 `sungTonight`): a failed or skipped turn is not one. A singer
	 *  is one night, so their rows are tonight's. Someone who doesn't keep their nights is not counted, as on "Tonight". */
	finishedBy(singerId: string, personOf: () => string | null): number {
		let n = this.#finished.get(singerId);
		if (n === undefined) {
			n = !this.isRecording([singerId, personOf()])
				? 0
				: this.#db
						.select({ n: sql<number>`count(*)` })
						.from(performances)
						.where(and(eq(performances.singerId, singerId), eq(performances.end, 'finished')))
						.get()!.n;
			this.#finished.set(singerId, n);
		}
		return n;
	}

	/** Deletes the performances `where` picks and who cheered them. Returns how many performances went. */
	#drop(tx: Pick<DB, 'delete'>, where: SQL | undefined): number {
		this.#version++;
		this.#finished.clear();
		const ids = tx
			.delete(performances)
			.where(where)
			.returning({ id: performances.id })
			.all()
			.map((r) => r.id);
		if (ids.length) tx.delete(performanceCheers).where(inArray(performanceCheers.performanceId, ids)).run();
		return ids.length;
	}

	/** The room's night still going at `now` (its last turn under NIGHT_GAP_MS ago), or null. */
	currentNight(roomId: string, now: number): string | null {
		const last = this.#last(roomId);
		return last && this.#continues(roomId, last, now) ? last.id : null;
	}

	/** Does a turn at `at` belong to `last`? Under NIGHT_GAP_MS after it, and not past an End the night that closed it.
	 *  The turn End the night stopped started before the close, so it is still written into the closed night. */
	#continues(roomId: string, last: { startedAt: number; endedAt: number }, at: number): boolean {
		const closed = this.#closedAt.get(roomId);
		if (closed !== undefined && last.startedAt <= closed && at >= closed) return false;
		return at - last.endedAt < NIGHT_GAP_MS;
	}

	/** D-23: End the night closes the room's night at `at` (`nights.ended_at`); the next turn starts a new one. `by`
	 *  is who ended it (D-39, `nights.ended_by_*`). `onRollback` takes the close back from memory when the command it
	 *  runs in throws, so a retry closes again rather than reading it as done (#5774). */
	close(
		roomId: string,
		at: number,
		by: PersonRef | null = null,
		onRollback: (undo: () => void) => void = () => {}
	): void {
		// The same close again (a boot finishing one a crash cut short, #3825) is done already.
		if (this.#closedAt.get(roomId) === at) return;
		this.#version++;
		// Read against the close before this one, so a night that close ended is never this one.
		const id = this.currentNight(roomId, at - 1);
		const ended = { closedAt: at, endedBySingerId: by?.singerId ?? null, endedByPersonId: by?.personId ?? null };
		const hadDiscards = this.#discards;
		// Asked for this night already: the same ask made for the named row goes with it.
		const onId = (d: Discard) =>
			hadDiscards.some((x) => x.nightId === id && x.why === d.why && x.owner.singerId === d.owner.singerId);
		let moved: Discard[] = [];
		// One transaction, and memory follows only once it commits, so a failed close keeps the named row (#4061).
		this.#db.transaction((tx) => {
			const named = this.#named(roomId, tx);
			if (id) {
				// A next night named while this one had lapsed, before a turn End the night stopped brought it back: its
				// live state comes back here, and it goes, never begun, or a restart would name it again.
				takeOpen(tx, roomId, id);
				if (named) {
					// A Delete history or Keep off asked in the lapse was for tonight: it moves here, not out with the row (#5774).
					moved = hadDiscards.filter((d) => d.nightId === named);
					for (const d of moved)
						if (!onId(d)) tx.update(nightDiscards).set({ nightId: id }).where(this.#discardKey(d)).run();
					tx.delete(nights).where(eq(nights.id, named)).run();
				}
				tx.update(nights)
					.set({ endedAt: sql`max(${nights.endedAt}, ${at})`, ...ended })
					.where(eq(nights.id, id))
					.run();
			}
			// A night ended before its first song still begins, under the id its snapshots named (`nightOf`), so a cold
			// /ended finds it after the window (D-39). A turn End the night stopped joins it (`record`).
			else {
				const begun = { startedAt: at, endedAt: at };
				const night = named ?? ulid(at);
				tx.insert(nights)
					.values({ id: night, roomId, ...begun })
					.onConflictDoUpdate({ target: nights.id, set: begun })
					.run();
				takeOpen(tx, roomId, night);
				tx.update(nights).set(ended).where(eq(nights.id, night)).run();
			}
		});
		const [hadAt, hadBy] = [this.#closedAt.get(roomId), this.#closedBy.get(roomId)];
		if (moved.length)
			this.#discards = hadDiscards.flatMap((d) => (!moved.includes(d) ? [d] : onId(d) ? [] : [{ ...d, nightId: id! }]));
		onRollback(() => {
			this.#version++;
			if (moved.length) this.#discards = hadDiscards;
			if (hadAt === undefined) this.#closedAt.delete(roomId);
			else this.#closedAt.set(roomId, hadAt);
			if (hadBy === undefined) this.#closedBy.delete(roomId);
			else this.#closedBy.set(roomId, hadBy);
		});
		this.#closedAt.set(roomId, at);
		this.#closedBy.set(roomId, by);
		// What Delete history or Keep off kept only for tonight goes now (D-35).
		this.#settle(at);
	}

	/** D-39 cold /ended: the room's latest night End the night closed at or after `since`, with who ended it. */
	lastClosed(
		roomId: string,
		since: number
	): { id: string; startedAt: number; closedAt: number; by: PersonRef | null } | null {
		const r = this.#db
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
		return this.#startedAt(id) ?? null;
	}

	#startedAt(id: string): number | undefined {
		return this.#db
			.select({ at: nights.startedAt })
			.from(nights)
			.where(and(eq(nights.id, id), isNotNull(nights.endedAt)))
			.all()[0]?.at;
	}

	/** D-39: the room's last End the night before `at`, or null. */
	closedBefore(roomId: string, at: number): number | null {
		const r = this.#db
			.select({ at: sql<number | null>`max(${nights.closedAt})` })
			.from(nights)
			.where(and(eq(nights.roomId, roomId), lt(nights.closedAt, at)))
			.get();
		return r?.at ?? null;
	}

	/** D-39 cold /ended: did any of these ids (a singer's, a person's) sing in the room over [from, to), as lead or
	 *  partner, a kept turn or one held unkept (D-17 scope), or cheer a turn there? */
	tookPart(roomId: string, ids: string[], from: number, to: number): boolean {
		const mine = (id: string | null) => !!id && ids.includes(id);
		const sang = this.recapTurns(roomId, from).some(
			(t) =>
				t.startedAt < to && (mine(t.singerId) || mine(t.personId) || mine(t.partnerSingerId) || mine(t.partnerPersonId))
		);
		if (sang || !ids.length) return sang;
		return !!this.#db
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

	/** When End the night last closed this room's night (D-23), or null. */
	closedAt(roomId: string): number | null {
		return this.#closedAt.get(roomId) ?? null;
	}

	/** D-20 `RoomView.nightId`: the night still going, else the id the next one will take, so a night has one id from
	 *  its first snapshot on and every night a new one. It is `nights.id` (D-39's `EndedView.nightId`). */
	nightOf(roomId: string, now: number): string {
		const current = this.currentNight(roomId, now);
		if (current) return current;
		const named = this.#named(roomId);
		if (named) return named;
		// Its row, not yet begun, so a restart before its first turn keeps the id phones were sent (#4051). It is the
		// room's open night now, with the live state of one that lapsed.
		const next = ulid(now);
		this.#db.transaction((tx) => {
			tx.insert(nights).values({ id: next, roomId, startedAt: now }).run();
			takeOpen(tx, roomId, next);
		});
		return next;
	}

	/** DL-BLD-59: finished, or skipped (End song included) after SUNG_MIN_PLAY_MS. A failed turn never counts.
	 *  shortcut: playback is end minus start, so a pause counts as played; store played time if that matters. */
	#sung() {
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
		return this.#db
			.select({ mediaId: performances.mediaId })
			.from(performances)
			.where(and(eq(performances.roomId, roomId), gte(performances.endedAt, since), this.#sung()))
			.groupBy(performances.mediaId)
			.orderBy(desc(sql`count(*)`), desc(sql`sum(${performances.cheers})`), desc(sql`max(${performances.endedAt})`))
			.all()
			.map((r) => r.mediaId);
	}

	/** D-10 sung tonight: the night's songs, newest first, each once. */
	nightSongs(nightId: string): string[] {
		return this.#db
			.select({ mediaId: performances.mediaId })
			.from(performances)
			.where(and(eq(performances.nightId, nightId), this.#sung()))
			.groupBy(performances.mediaId)
			.orderBy(desc(sql`max(${performances.endedAt})`))
			.all()
			.map((r) => r.mediaId);
	}

	/** D-10 you sang last time: a kept person's songs from their latest night other than `tonight`, in the order sung. */
	lastNightSongs(personId: string, tonight: string | null): string[] {
		const gone = this.#discarded(personId);
		const mine = and(
			eq(performances.personId, personId),
			this.#sung(),
			gone.length ? notInArray(performances.nightId, gone) : undefined
		);
		const last = this.#db
			.select({ nightId: performances.nightId })
			.from(performances)
			.where(tonight ? and(mine, ne(performances.nightId, tonight)) : mine)
			.orderBy(desc(performances.endedAt))
			.limit(1)
			.all()[0];
		if (!last) return [];
		return this.#db
			.select({ mediaId: performances.mediaId })
			.from(performances)
			.where(and(mine, eq(performances.nightId, last.nightId)))
			.groupBy(performances.mediaId)
			.orderBy(sql`min(${performances.endedAt})`)
			.all()
			.map((r) => r.mediaId);
	}

	/** D-35 Delete history: the owner's rows in ENDED nights, then the nights left with none, and their part in others'
	 *  duets. Tonight in `roomId` stays, so the room's live recap (D-17) does not move; it is dropped when it ends, as
	 *  with Keep off. Returns how many of the owner's nights went. */
	deleteFor(owner: HistoryOwner, roomId: string, now: number): number {
		this.#settle(now);
		const nightId = this.nightOf(roomId, now);
		const start = this.#startedAt(nightId) ?? now;
		this.#discard({ roomId, nightId, owner, why: 'history', sangBefore: this.sangBefore(owner, start) });
		return this.#db.transaction((tx) => {
			const ended = tx
				.selectDistinct({ id: nights.id, roomId: nights.roomId })
				.from(performances)
				.innerJoin(nights, eq(nights.id, performances.nightId))
				.where(this.#sings(owner))
				.all()
				.filter((n) => this.#ended(n.roomId, n.id, now))
				.map((n) => n.id);
			this.#dropNights(tx, owner, ended, now);
			return ended.length;
		});
	}

	#discard(d: Discard): void {
		const same = (o: HistoryOwner) => o.singerId === d.owner.singerId && o.personId === d.owner.personId;
		if (this.#discards.some((x) => x.nightId === d.nightId && x.why === d.why && same(x.owner))) return;
		this.#discards.push(d);
		this.#db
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

	/** Keep me: tonight's turns so far become the person's, and so do their cheers, drops waiting on the night's end
	 *  and "Don't keep my nights": every row under the person, so their delete takes it. */
	linkPerson(singerId: string, personId: string, now: number): void {
		this.#version++;
		for (const t of this.#unkept) {
			if (t.singerId === singerId) t.personId = personId;
			if (t.partnerSingerId === singerId) t.partnerPersonId = personId;
		}
		for (const p of this.#unkeptPartners.values()) if (p.partnerSingerId === singerId) p.partnerPersonId = personId;
		for (const t of this.#tally.values()) {
			const c = t.cheerers.get(singerId);
			if (!c) continue;
			t.cheerers.delete(singerId);
			if (!t.cheerers.has(personId)) t.cheerers.set(personId, { ...c, by: { ...c.by, personId } });
		}
		for (const d of this.#discards) if (d.owner.singerId === singerId) d.owner = { ...d.owner, personId };
		this.#finished.delete(singerId);
		this.#db.transaction((tx) => {
			tx.update(performances).set({ personId }).where(eq(performances.singerId, singerId)).run();
			tx.update(performanceCheers).set({ personId }).where(eq(performanceCheers.singerId, singerId)).run();
			tx.update(nightDiscards).set({ personId }).where(eq(nightDiscards.singerId, singerId)).run();
			// A duet they sang as the partner is theirs too, on any phone or night (#3882).
			tx.update(performances)
				.set({ partnerPersonId: personId })
				.where(eq(performances.partnerSingerId, singerId))
				.run();
			const optedOut = tx.select().from(nightOptOuts).where(eq(nightOptOuts.singerId, singerId)).all().length > 0;
			if (optedOut) tx.insert(nightOptOuts).values({ personId, createdAt: now }).onConflictDoNothing().run();
		});
	}

	/** An account merge: who ended a close, the drops waiting on a night's end, and the cheers on the song on now, in
	 *  memory, are the surviving person's (the stored rows move in the merge). */
	movePerson(fromId: string, intoId: string): void {
		for (const [roomId, by] of this.#closedBy)
			if (by?.personId === fromId) this.#closedBy.set(roomId, { ...by, personId: intoId });
		for (const t of this.#tally.values()) {
			const c = t.cheerers.get(fromId);
			if (!c) continue;
			t.cheerers.delete(fromId);
			if (!t.cheerers.has(intoId)) t.cheerers.set(intoId, { ...c, by: { ...c.by, personId: intoId } });
		}
		for (const d of this.#discards) if (d.owner.personId === fromId) d.owner = { ...d.owner, personId: intoId };
	}

	/** Delete me, before the person's row goes and takes every turn, cheer, drop and opt-out kept under them (the
	 *  counts on others' turns stay: a number, no one's data): what is held in memory, and the duets and ended nights
	 *  of others that name one of their phones staying tonight as a guest. */
	forgetPerson(personId: string, singerIds: string[]): void {
		const theirs = (singer: string | null, person: string | null) =>
			person === personId || (!!singer && singerIds.includes(singer));
		this.#forget(theirs);
		this.#version++;
		this.#finished.clear();
		this.#db.transaction((tx) => {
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
		});
	}

	/** The guest prune's ids, out of memory: a cheer, a held turn or a close naming one would be written back. */
	forgetGuests(singerIds: string[]): void {
		if (singerIds.length) this.#forget((singer) => !!singer && singerIds.includes(singer));
	}

	/** Drops what memory holds of whoever `theirs` picks: the song on now's cheer (recording that turn would write it
	 *  back), held turns and partners, pending drops (nothing left to drop, #3826) and who ended a close. */
	#forget(theirs: (singer: string | null, person: string | null) => boolean): void {
		for (const t of this.#tally.values())
			for (const [k, c] of t.cheerers) if (theirs(c.by.singerId, c.by.personId ?? null)) t.cheerers.delete(k);
		this.#unkept = this.#unkept.filter((t) => !theirs(t.singerId, t.personId));
		for (const t of this.#unkept)
			if (theirs(t.partnerSingerId, t.partnerPersonId)) t.partnerSingerId = t.partnerPersonId = null;
		for (const [id, p] of this.#unkeptPartners)
			if (theirs(p.partnerSingerId, p.partnerPersonId)) this.#unkeptPartners.delete(id);
		this.#discards = this.#discards.filter((d) => !theirs(d.owner.singerId, d.owner.personId));
		for (const [roomId, by] of this.#closedBy)
			if (by && theirs(by.singerId, by.personId ?? null)) this.#closedBy.set(roomId, null);
	}

	/** Recording is on unless the singer, or the person they are kept as, said "Don't keep my nights". */
	isRecording(subjects: (string | null)[]): boolean {
		const ids = subjects.filter((s): s is string => !!s);
		return this.#db.select().from(nightOptOuts).where(this.#optedOut(ids)).all().length === 0;
	}

	/** Ids are a participant's or a person's; both are ULIDs, so one list matches either column. */
	#optedOut(ids: string[]) {
		return or(inArray(nightOptOuts.singerId, ids), inArray(nightOptOuts.personId, ids));
	}

	/** `tonight`: the caller's room, whose night still going is then not written when it ends either (D-35); turning
	 *  Keep back on before it ends keeps it again. */
	setRecording(subjects: string[], on: boolean, now: number, tonight?: { roomId: string; owner: HistoryOwner }): void {
		this.#version++;
		this.#finished.clear();
		this.#settle(now);
		if (on) {
			this.#discards = this.#discards.filter((d) => d.why !== 'keep' || !subjects.includes(d.owner.singerId));
			this.#db
				.delete(nightDiscards)
				.where(and(eq(nightDiscards.why, 'keep'), inArray(nightDiscards.singerId, subjects)))
				.run();
			this.#db.delete(nightOptOuts).where(this.#optedOut(subjects)).run();
			return;
		}
		if (tonight) this.#discard({ ...tonight, nightId: this.nightOf(tonight.roomId, now), why: 'keep' });
		this.#db.transaction((tx) => {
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
			// Their part in someone else's kept duet goes too (#2434), moved to the in-memory hold so tonight's recap still
			// counts them; the row stays the lead's.
			const asPartner = or(
				inArray(performances.partnerSingerId, subjects),
				inArray(performances.partnerPersonId, subjects)
			);
			for (const p of tx.select().from(performances).where(asPartner).all())
				if (p.partnerSingerId && p.endedAt > now - UNKEPT_HOLD_MS)
					this.#holdPartner(p.entryId, p.partnerSingerId, p.partnerPersonId, p.endedAt);
			tx.update(performances).set({ partnerSingerId: null, partnerPersonId: null }).where(asPartner).run();
		});
	}

	/** Daily: guests' turns past the retention window, then any closed night left with none (#5779). Opt-outs stay. */
	sweepGuests(now: number): number {
		const cutoff = now - GUEST_NIGHTS_RETENTION_MS;
		const dropped = this.#db.transaction((tx) =>
			this.#drop(tx, and(isNull(performances.personId), lte(performances.endedAt, cutoff)))
		);
		this.#dropEmptyClosed(now);
		return dropped;
	}
}
