// Guests' lyrics problem reports (D-29): one open report per person per song; the admin lists and closes them.
import { and, count, desc, eq, isNull, or } from 'drizzle-orm';
import type { DB } from '../db/index';
import { lyricsReports, media, participants } from '../db/schema';
import { ulid, type LyricsReportKind, type LyricsReportRow, type Slot } from '../../contract';

export const LYRICS_REPORT_KINDS: readonly LyricsReportKind[] = ['timing', 'words', 'wrong-song', 'other'];
export const NOTE_MAX = 140;
/** A reported line is cut to this many characters rather than refused: the guest didn't type it. */
export const LINE_MAX = 200;
/** A closed report can be reopened this long after its close (D-46, the toast's Undo). */
export const REOPEN_WINDOW_MS = 10_000;

export interface Reporter {
	singerId: string;
	personId?: string | null;
}

export class LyricsReports {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	/** 'duplicate' while this person (or this singer, for a guest) already has an open report on the song. `line`: the
	 *  lyric line the guest was on, when they reported from the song. */
	open(
		mediaId: string,
		by: Reporter,
		kind: LyricsReportKind,
		note: string | null,
		now: number,
		line: string | null = null
	): 'ok' | 'duplicate' {
		const mine = by.personId
			? or(eq(lyricsReports.bySingerId, by.singerId), eq(lyricsReports.byPersonId, by.personId))
			: eq(lyricsReports.bySingerId, by.singerId);
		return this.#db.transaction((tx) => {
			const open = tx
				.select({ id: lyricsReports.id })
				.from(lyricsReports)
				.where(and(eq(lyricsReports.mediaId, mediaId), isNull(lyricsReports.closedAt), mine))
				.get();
			if (open) return 'duplicate';
			tx.insert(lyricsReports)
				.values({
					id: ulid(now),
					mediaId,
					bySingerId: by.singerId,
					byPersonId: by.personId ?? null,
					kind,
					line,
					note,
					createdAt: now
				})
				.run();
			return 'ok';
		});
	}

	/** Keep me: tonight's reports so far are the person's, so Delete me (the person's delete) takes them, note and
	 *  all (#3826). */
	linkPerson(singerId: string, personId: string): void {
		this.#db.update(lyricsReports).set({ byPersonId: personId }).where(eq(lyricsReports.bySingerId, singerId)).run();
	}

	/** How many are open: the admin snapshot's count for the view chip, nav badge and tab dot. */
	countOpen(): number {
		return this.#db.select({ n: count() }).from(lyricsReports).where(isNull(lyricsReports.closedAt)).get()?.n ?? 0;
	}

	/** A-11's inbox: open reports, newest first. */
	listOpen(): LyricsReportRow[] {
		return this.#db
			.select({
				id: lyricsReports.id,
				mediaId: lyricsReports.mediaId,
				title: media.title,
				kind: lyricsReports.kind,
				line: lyricsReports.line,
				note: lyricsReports.note,
				singerId: lyricsReports.bySingerId,
				personId: lyricsReports.byPersonId,
				name: participants.displayName,
				slot: participants.slot,
				createdAt: lyricsReports.createdAt
			})
			.from(lyricsReports)
			.leftJoin(media, eq(media.id, lyricsReports.mediaId))
			.leftJoin(participants, eq(participants.id, lyricsReports.bySingerId))
			.where(isNull(lyricsReports.closedAt))
			.orderBy(desc(lyricsReports.createdAt), desc(lyricsReports.id))
			.all()
			.map((r) => ({
				id: r.id,
				mediaId: r.mediaId,
				// A song deleted since the report keeps its row readable.
				title: r.title ?? '',
				kind: r.kind,
				...(r.line ? { line: r.line } : {}),
				...(r.note ? { note: r.note } : {}),
				by: {
					// '' once the guest who sent it was pruned: the report names nobody, as its blank name says.
					singerId: r.singerId ?? '',
					...(r.personId ? { personId: r.personId } : {}),
					name: r.name ?? '',
					...(r.slot ? { slot: r.slot as Slot } : {})
				},
				at: new Date(r.createdAt).toISOString()
			}));
	}

	/** 'not_found' when there is no such report or it is already closed. */
	close(id: string, reason: 'fixed' | 'not-a-problem', by: string, now: number): 'ok' | 'not_found' {
		const closed = this.#db
			.update(lyricsReports)
			.set({ closedAt: now, closedBy: by, closedReason: reason })
			.where(and(eq(lyricsReports.id, id), isNull(lyricsReports.closedAt)))
			.returning({ id: lyricsReports.id })
			.all();
		return closed.length ? 'ok' : 'not_found';
	}

	/** D-46 kind (b): take back a close within `windowMs` of it. 'not_found' for no such closed report, or one whose
	 *  song is gone; 'expired' past the window. */
	reopen(
		id: string,
		now: number,
		songExists: (mediaId: string) => boolean,
		windowMs = REOPEN_WINDOW_MS
	): 'ok' | 'not_found' | 'expired' | 'stale' {
		const row = this.#db
			.select({ mediaId: lyricsReports.mediaId, closedAt: lyricsReports.closedAt })
			.from(lyricsReports)
			.where(eq(lyricsReports.id, id))
			.get();
		if (!row || row.closedAt === null || !songExists(row.mediaId)) return 'not_found';
		if (now - row.closedAt > windowMs) return 'expired';
		try {
			this.#db
				.update(lyricsReports)
				.set({ closedAt: null, closedBy: null, closedReason: null })
				.where(eq(lyricsReports.id, id))
				.run();
		} catch {
			// One open report per person per song: the same guest reported this song again inside the window.
			return 'stale';
		}
		return 'ok';
	}

	/** Close every open report on one song (D-46: its lyrics were saved, or the song was deleted). How many closed. */
	closeForMedia(mediaId: string, reason: 'fixed' | 'not-a-problem', by: string, now: number): number {
		return this.#db
			.update(lyricsReports)
			.set({ closedAt: now, closedBy: by, closedReason: reason })
			.where(and(eq(lyricsReports.mediaId, mediaId), isNull(lyricsReports.closedAt)))
			.returning({ id: lyricsReports.id })
			.all().length;
	}
}
