// Your night: each singer's own turns, grouped into nights, for their recap. See docs/SERVER.md#your-night.
// Its rows are night-rows-repository.ts; this file holds what lives in memory and the rules over it.

import { and, eq, gte, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { DB } from '../db/index';
import { nightDiscards, nightOptOuts, nights, performanceCheers, performances } from '../db/schema';
import { takeOpen } from './open-night-repository';
import { NightRows, type Night, type Performance } from './night-rows-repository';
import {
	GUEST_NIGHTS_RETENTION_MS,
	NIGHT_GAP_MS,
	UNKEPT_HOLD_MS,
	type Discard,
	type HistoryOwner,
	type RecapTurn,
	type Turn,
	type TurnCounts
} from './night-types';
import { ulid } from '../../contract';
import type { PersonRef } from '../../contract/roles';

export type { Night, Performance } from './night-rows-repository';
export {
	GUEST_NIGHTS_RETENTION_MS,
	NIGHT_GAP_MS,
	NIGHT_SWEEP_EVERY_MS,
	SUNG_MIN_PLAY_MS,
	UNKEPT_HOLD_MS,
	type HistoryOwner,
	type NightSummary,
	type RecapTurn,
	type Turn,
	type TurnCounts,
	type TurnEnd
} from './night-types';

const noCounts = (): TurnCounts => ({ keyChanges: 0, cheerers: new Map() });

export class NightLog extends NightRows {
	/** Key changes and cheers for each turn on stage, flushed into its row when it ends.
	 *  shortcut: in memory, so a restart mid-song loses that song's counts; persist them if that ever matters. */
	#tally = new Map<string, TurnCounts>();
	/** The turn that last left the stage and its counts, which a late cheer still reaches (#6331).
	 *  shortcut: one turn only, so after two handoffs inside the grace (a quick skip) the older song's late cheers are
	 *  refused `stale`; keep the turns of the last `CHEER_GRACE_MS` if quick skips ever lose cheers people notice. */
	#justEnded: { turnId: string; singerIds: string[]; at: number; counts: TurnCounts } | null = null;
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
		super(db);
		this.#discards = this.storedDiscards();
		for (const r of this.latestCloses()) this.#closedAt.set(r.roomId, r.at);
		for (const [roomId, at] of this.#closedAt) this.#closedBy.set(roomId, this.lastClosed(roomId, at)?.by ?? null);
	}

	/** At boot (#2481): drop what a Delete history or Keep off asked for, for each night that ended while we were down. */
	settlePending(now: number): void {
		this.#settle(now);
		this.dropEmptyClosed(now);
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

	/** One person's `n` cheers: a second from the same person adds no one (D-06 counts people), only cheers (NEW-08). */
	cheered(entryId: string, by: PersonRef, at: number, n = 1): void {
		const counts = this.#counts(entryId);
		const key = by.personId ?? by.singerId;
		if (!counts.cheerers.has(key)) counts.cheerers.set(key, { by, at });
		counts.cheers = (counts.cheers ?? 0) + n;
	}

	/** A turn's counts, taken the moment it ends. With `ended`, the turn is the one a late cheer may still reach. */
	take(entryId: string, ended?: { singerIds: string[]; at: number }): TurnCounts {
		const counts = this.#tally.get(entryId) ?? noCounts();
		this.#tally.delete(entryId);
		if (ended) this.#justEnded = { turnId: entryId, ...ended, counts };
		return counts;
	}

	/** The turn that last left the stage, its singers and when, for a late cheer (#6331). */
	get justEnded(): { turnId: string; singerIds: string[]; endedAt: number } | null {
		const j = this.#justEnded;
		return j && { turnId: j.turnId, singerIds: j.singerIds, endedAt: j.at };
	}

	/** A cheer for the turn that just ended (#6331): into its counts if its row is still to be written, else onto the
	 *  row, or the held unkept turn. A person already counted adds no one. */
	lateCheered(entryId: string, by: PersonRef, at: number, n = 1): void {
		const j = this.#justEnded;
		if (!j || j.turnId !== entryId) return;
		const key = by.personId ?? by.singerId;
		j.counts.cheers = (j.counts.cheers ?? 0) + n;
		if (j.counts.cheerers.has(key)) return;
		j.counts.cheerers.set(key, { by, at });
		this.#version++;
		const held = this.#unkept.find((t) => t.entryId === entryId);
		if (held) held.cheers = j.counts.cheerers.size;
		else this.addCheerer(entryId, by, at);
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
		this.db.transaction((tx) => {
			const last = this.last(turn.roomId, tx);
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
				nightId = this.named(turn.roomId, tx) ?? ulid(turn.startedAt);
				tx.insert(nights)
					.values({ id: nightId, roomId: turn.roomId, ...begun })
					.onConflictDoUpdate({ target: nights.id, set: begun })
					.run();
				takeOpen(tx, turn.roomId, nightId);
			}
			this.writeTurn(tx, turn, counts, nightId);
		});
	}

	/** D-35: the owner's sung turns (DL-BLD-59) in their ENDED nights, with each night's row, oldest first. A night
	 *  still going, or one a Delete history or Keep off will drop when it ends, is not in it. */
	historyOf(owner: HistoryOwner, now: number, nightId?: string): { p: Performance; n: Night }[] {
		this.#settle(now);
		return this.sungRows(owner, nightId).filter(({ n }) => this.#ended(n.roomId, n.id, now));
	}

	/** A night is over once it is not the room's current one, nor the id the room's next night will take. */
	#ended(roomId: string, nightId: string, now: number): boolean {
		const current = this.currentNight(roomId, now);
		return current !== nightId && (current !== null || this.named(roomId) !== nightId);
	}

	/** Drops what a discard marked, for each night that has ended since. */
	#settle(now: number): void {
		const old = this.#discards.filter((d) => d.settledAt !== undefined && d.settledAt <= now - UNKEPT_HOLD_MS);
		if (old.length) {
			this.#discards = this.#discards.filter((d) => !old.includes(d));
			this.db.transaction((tx) => {
				for (const d of old) tx.delete(nightDiscards).where(this.discardKey(d)).run();
			});
		}
		const due = this.#discards.filter((d) => this.#ended(d.roomId, d.nightId, now));
		if (!due.length) return;
		this.db.transaction((tx) => {
			for (const d of due) {
				if (d.settledAt === undefined) {
					d.settledAt = now;
					tx.update(nightDiscards).set({ settledAt: now }).where(this.discardKey(d)).run();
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
			.where(and(inThem, this.owns(owner), recent))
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
		this.#drop(tx, and(inThem, this.owns(owner)));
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
		const rows = this.db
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
		return this.sangInRows(owner, before);
	}

	/** Tonight's singer's songs sung to the end (D-20 `sungTonight`): a failed or skipped turn is not one. A singer
	 *  is one night, so their rows are tonight's. Someone who doesn't keep their nights is not counted, as on "Tonight". */
	finishedBy(singerId: string, personOf: () => string | null): number {
		let n = this.#finished.get(singerId);
		if (n === undefined) {
			n = !this.isRecording([singerId, personOf()]) ? 0 : this.finishedRows(singerId);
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
		const last = this.last(roomId);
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
		this.db.transaction((tx) => {
			const named = this.named(roomId, tx);
			if (id) {
				// A next night named while this one had lapsed, before a turn End the night stopped brought it back: its
				// live state comes back here, and it goes, never begun, or a restart would name it again.
				takeOpen(tx, roomId, id);
				if (named) {
					// A Delete history or Keep off asked in the lapse was for tonight: it moves here, not out with the row (#5774).
					moved = hadDiscards.filter((d) => d.nightId === named);
					for (const d of moved)
						if (!onId(d)) tx.update(nightDiscards).set({ nightId: id }).where(this.discardKey(d)).run();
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

	/** D-39 cold /ended: did any of these ids (a singer's, a person's) sing in the room over [from, to), as lead or
	 *  partner, a kept turn or one held unkept (D-17 scope), or cheer a turn there? */
	tookPart(roomId: string, ids: string[], from: number, to: number): boolean {
		const mine = (id: string | null) => !!id && ids.includes(id);
		const sang = this.recapTurns(roomId, from).some(
			(t) =>
				t.startedAt < to && (mine(t.singerId) || mine(t.personId) || mine(t.partnerSingerId) || mine(t.partnerPersonId))
		);
		if (sang || !ids.length) return sang;
		return this.cheeredIn(roomId, ids, from, to);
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
		const named = this.named(roomId);
		if (named) return named;
		// Its row, not yet begun, so a restart before its first turn keeps the id phones were sent (#4051). It is the
		// room's open night now, with the live state of one that lapsed.
		const next = ulid(now);
		this.db.transaction((tx) => {
			tx.insert(nights).values({ id: next, roomId, startedAt: now }).run();
			takeOpen(tx, roomId, next);
		});
		return next;
	}

	/** D-10 you sang last time: a kept person's songs from their latest night other than `tonight`, in the order sung. */
	lastNightSongs(personId: string, tonight: string | null): string[] {
		return this.songsOfLastNight(personId, tonight, this.#discarded(personId));
	}

	/** D-35 Delete history: the owner's rows in ENDED nights, then the nights left with none, and their part in others'
	 *  duets. Tonight in `roomId` stays, so the room's live recap (D-17) does not move; it is dropped when it ends, as
	 *  with Keep off. Returns how many of the owner's nights went. */
	deleteFor(owner: HistoryOwner, roomId: string, now: number): number {
		this.#settle(now);
		const nightId = this.nightOf(roomId, now);
		const start = this.startedAt(nightId) ?? now;
		this.#discard({ roomId, nightId, owner, why: 'history', sangBefore: this.sangBefore(owner, start) });
		return this.db.transaction((tx) => {
			const ended = this.nightsSungIn(tx, owner)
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
		this.storeDiscard(d);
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
		this.db.transaction((tx) => this.linkRows(tx, singerId, personId, now));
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
		this.db.transaction((tx) => this.unnameRows(tx, personId, singerIds));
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

	/** `tonight`: the caller's room, whose night still going is then not written when it ends either (D-35); turning
	 *  Keep back on before it ends keeps it again. */
	setRecording(subjects: string[], on: boolean, now: number, tonight?: { roomId: string; owner: HistoryOwner }): void {
		this.#version++;
		this.#finished.clear();
		this.#settle(now);
		if (on) {
			this.#discards = this.#discards.filter((d) => d.why !== 'keep' || !subjects.includes(d.owner.singerId));
			this.db
				.delete(nightDiscards)
				.where(and(eq(nightDiscards.why, 'keep'), inArray(nightDiscards.singerId, subjects)))
				.run();
			this.db.delete(nightOptOuts).where(this.optedOut(subjects)).run();
			return;
		}
		if (tonight) this.#discard({ ...tonight, nightId: this.nightOf(tonight.roomId, now), why: 'keep' });
		this.db.transaction((tx) => {
			this.optOut(tx, subjects, now);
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
		const dropped = this.db.transaction((tx) =>
			this.#drop(tx, and(isNull(performances.personId), lte(performances.endedAt, cutoff)))
		);
		this.dropEmptyClosed(now);
		return dropped;
	}
}
