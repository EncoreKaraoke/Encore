// The song's row is the truth about it; `meta/<id>.json` is an export of it. See docs/SERVER.md#media-storage-and-paths.
import { eq, and, desc, getTableColumns, isNotNull, inArray, sql, type SQL } from 'drizzle-orm';
import type { SQLiteUpdateSetSource } from 'drizzle-orm/sqlite-core';
import type { DB } from '../db/index';
import {
	crateItems,
	media,
	mediaLyricsEdits,
	mediaNotSame,
	mediaTags,
	performances,
	playlistItems,
	plays
} from '../db/schema';
import type { Media, LyricsCandidate } from '../../contract';
import { readyToSing, normalizeSongProfile, parseLyricsCandidates } from '../../contract';
import type { LyricsEditSnapshot } from '../jobs/lyrics-edit';
import { parseMadeKeys } from './made-keys';
import { namesOf, type Provenance } from './names';

type MediaRow = typeof media.$inferInsert;

/** The library's facts about a song that `Media` does not carry. */
export type MediaLibrary = Pick<typeof media.$inferSelect, 'addedAt' | 'playCount' | 'lastPlayedAt' | 'kept'>;

/** Everything the database knows about one song: what `meta/<id>.json` holds, and what an import restores. */
export interface MediaExport {
	media: MediaRow;
	tags: { kind: 'genre' | 'tag' | 'mood'; value: string }[];
	lyricsEdits: LyricsEditSnapshot[];
	notSame: string[];
}

/** The `media` table's columns, as the sidecar reader checks a file's fields against them. */
export const MEDIA_COLUMNS = Object.entries(getTableColumns(media)).map(([key, col]) => ({
	key,
	notNull: col.notNull,
	hasDefault: col.hasDefault,
	dataType: col.dataType,
	enumValues: col.enumValues as readonly string[] | undefined
}));

function provenanceOf(raw: string | null): Provenance {
	const parsed = raw ? safeParse(raw) : null;
	return parsed && typeof parsed === 'object' ? (parsed as Provenance) : {};
}

// Translates null (DB) ⇄ undefined (domain) at this seam only, so neither convention leaks across it.
export const toRow = (m: Media): MediaRow => ({
	id: m.id,
	source: m.source,
	sourceRef: m.sourceRef,
	title: m.title,
	artist: m.artist ?? null,
	durationSec: Math.round(m.durationSec),
	thumbnail: m.thumbnail ?? null,
	viewCount: m.viewCount ?? null,
	stemStatus: m.stemStatus,
	lyricsStatus: m.lyricsStatus ?? null,
	mbid: m.mbid ?? null,
	annotationSource: m.annotation?.source ?? null,
	annotationConfidence: m.annotation?.confidence ?? null,
	originalRef: m.originalRef ?? null,
	originalBytes: m.originalBytes ?? null,
	instrumentalRef: m.instrumentalRef ?? null,
	vocalsRef: m.vocalsRef ?? null,
	// Null falls back to the legacy two-element playback path.
	guideMixRef: m.guideMixRef ?? null,
	madeKeys: m.madeKeys ? JSON.stringify(m.madeKeys) : null,
	// Null means "stems never ran", distinct from an all-nulls "ran, found nothing". The gate needs both.
	songProfile: m.songProfile ? JSON.stringify(m.songProfile) : null,
	lyricsRef: m.lyricsRef ?? null,
	// JSON blob, not a table: nothing queries inside the set.
	lyricsCandidates: m.lyricsCandidates?.length ? JSON.stringify(m.lyricsCandidates) : null,
	lyricsOverrideRef: m.lyricsOverrideRef ?? null,
	// Written unconditionally (never `||`) so clearing on a ref pick writes NULL, not a stale re-surfaced `pinnedText` after restart.
	lyricsOverrideText: m.lyricsOverrideText ?? null,
	lyricsEditRev: m.lyricsEditRev ?? null,
	lyricsOffsetMs: m.lyricsOffsetMs ?? null,
	artistCanonical: m.artistCanonical ?? null,
	artistCredit: m.artistCredit ?? null,
	titleCanonical: m.titleCanonical ?? null,
	separatorEngine: m.separator?.engine ?? null,
	separatorModel: m.separator?.model ?? null
});

/** Most songs first, ties alphabetical. Ties break on a BYTE comparison, not `localeCompare`, to match SQLite's BINARY collation. */
function facetCounts(values: string[]): Array<{ value: string; count: number }> {
	const counts = new Map<string, number>();
	for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
	return [...counts]
		.map(([value, count]) => ({ value, count }))
		.sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
}

/** Tolerates null/garbage: a corrupt blob must not brick a hydrate. */
function parseCandidates(raw: string | null): LyricsCandidate[] | undefined {
	if (!raw) return undefined;
	try {
		// READ, not cast: a stored row is as untrusted as the frame it came from, and older rows lack fields.
		const parsed = parseLyricsCandidates(JSON.parse(raw));
		return parsed.length ? parsed : undefined;
	} catch {
		return undefined;
	}
}

/** `null` on garbage rather than throwing, which normalizeSongProfile maps to EMPTY_SONG_PROFILE — so a corrupt blob degrades instead of crashing boot. */
function safeParse(raw: string): unknown {
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

const fromRow = (r: typeof media.$inferSelect): Media => ({
	id: r.id,
	source: r.source,
	sourceRef: r.sourceRef,
	title: r.title,
	artist: r.artist ?? undefined,
	durationSec: r.durationSec,
	thumbnail: r.thumbnail ?? undefined,
	viewCount: r.viewCount ?? undefined,
	stemStatus: r.stemStatus,
	lyricsStatus: r.lyricsStatus ?? undefined,
	mbid: r.mbid ?? undefined,
	// Restored only as a COMPLETE pair: a lone half lets the never-regress check compare against nothing.
	annotation:
		r.annotationSource && r.annotationConfidence
			? {
					source: r.annotationSource as NonNullable<Media['annotation']>['source'],
					confidence: r.annotationConfidence as NonNullable<Media['annotation']>['confidence']
				}
			: undefined,
	originalRef: r.originalRef ?? undefined,
	originalBytes: r.originalBytes ?? undefined,
	instrumentalRef: r.instrumentalRef ?? undefined,
	vocalsRef: r.vocalsRef ?? undefined,
	// A NULL column means no mix — leave it UNDEFINED, which guidePath() reads as the two-element path.
	guideMixRef: r.guideMixRef ?? undefined,
	// Read like a completion's, so a bad blob drops its entries rather than naming another song's files.
	madeKeys: r.madeKeys ? parseMadeKeys(r.id, safeParse(r.madeKeys)) : undefined,
	// NULL → UNDEFINED, which the gate reads as still-processing. A present string is untrusted and re-normalized here, degrading a bad half rather than throwing.
	songProfile: r.songProfile ? normalizeSongProfile(safeParse(r.songProfile)) : undefined,
	lyricsRef: r.lyricsRef ?? undefined,
	lyricsCandidates: parseCandidates(r.lyricsCandidates),
	lyricsOverrideRef: r.lyricsOverrideRef ?? undefined,
	lyricsOverrideText: r.lyricsOverrideText ?? undefined,
	lyricsEditRev: r.lyricsEditRev ?? undefined,
	lyricsOffsetMs: r.lyricsOffsetMs ?? undefined,
	artistCanonical: r.artistCanonical ?? undefined,
	artistCredit: r.artistCredit ?? undefined,
	titleCanonical: r.titleCanonical ?? undefined,
	// A complete pair or nothing, as `annotation`: the upgrade guard ranks the engine and model together.
	separator: r.separatorEngine && r.separatorModel ? { engine: r.separatorEngine, model: r.separatorModel } : undefined
});

/**
 * THE readiness definition for the library, both browse filters and both browse rails, so "ready" cannot be
 * answered two ways. TWO HALVES: the SQL `WHERE` is a cheap NARROWING and never the predicate — `readyToSing`
 * makes the final call, because only it knows the lyrics gate, so a song mid-align passes the narrowing and
 * is still not finished. Callers must narrow in SQL and DECIDE in the gate table. `extra` narrows FURTHER in
 * SQL — the artist filter's index push-down, and `readyTagged`'s id set — but cannot relax the gate, which
 * always runs after it.
 */
function readySongs(db: DB, extra?: SQL): Media[] {
	const narrowing = and(eq(media.stemStatus, 'ready'), isNotNull(media.instrumentalRef));
	return db
		.select()
		.from(media)
		.where(extra ? and(narrowing, extra) : narrowing)
		.orderBy(desc(media.id))
		.all()
		.map(fromRow)
		.filter(readyToSing);
}

/**
 * `byTag` and `tagFacets` both read this, so a chip's count is the length of the list it opens BY
 * CONSTRUCTION. Membership of `readySongs()` IS the gate; readiness is not re-asked.
 *
 * BOTH sides narrow in SQL: the tag rows name the only ids that can produce a pair, passed back as
 * `readySongs`'s `extra`, so the media read is `WHERE id IN (…)` rather than the whole ready library plus a
 * gate pass the join throws away (900 rows read at 4.42 ms/call to return 1, versus 1 row at 0.39 ms).
 *
 * The empty case needs NO branch: `inArray(media.id, [])` compiles to `false`. SKIPPING the `extra` when
 * `byMedia` is empty would restore the whole-library read for the one query that needs no rows at all.
 */
function readyTagged(db: DB, tag?: string): Array<{ song: Media; tag: string }> {
	const rows = db
		.select({ mediaId: mediaTags.mediaId, value: mediaTags.value })
		.from(mediaTags)
		.where(tag === undefined ? eq(mediaTags.kind, 'tag') : and(eq(mediaTags.kind, 'tag'), eq(mediaTags.value, tag)))
		.all();
	const byMedia = new Map<string, string[]>();
	for (const r of rows) {
		const list = byMedia.get(r.mediaId);
		if (list) list.push(r.value);
		else byMedia.set(r.mediaId, [r.value]);
	}
	return readySongs(db, inArray(media.id, [...byMedia.keys()])).flatMap((song) =>
		(byMedia.get(song.id) ?? []).map((value) => ({ song, tag: value }))
	);
}

export class MediaRepository {
	#db: DB;
	/** Told the id of every song whose row changed, to export it. Injected so the repository stays unit-testable without I/O. */
	#onPersist?: (mediaId: string) => void;

	constructor(db: DB, onPersist?: (mediaId: string) => void) {
		this.#db = db;
		this.#onPersist = onPersist;
	}

	/** Sets `set` on the song's row; whether there was one. */
	#update(mediaId: string, set: SQLiteUpdateSetSource<typeof media>): boolean {
		return this.#db.update(media).set(set).where(eq(media.id, mediaId)).returning({ id: media.id }).all().length > 0;
	}

	/** The row, with its names decided from the row's earlier provenance. The export is fire-and-forget, since it must
	 *  never delay the in-memory flip the room is waiting on. */
	upsert(m: Media): void {
		const prev = this.#db
			.select({
				provenance: media.provenance,
				artistCanonical: media.artistCanonical,
				titleCanonical: media.titleCanonical
			})
			.from(media)
			.where(eq(media.id, m.id))
			.get();
		const names = namesOf(m, prev && { ...prev, provenance: provenanceOf(prev.provenance) });
		const row = { ...toRow(m), ...names, provenance: JSON.stringify(names.provenance) };
		this.#db
			.insert(media)
			.values({ ...row, rawTitle: m.title, rawUploader: m.artist ?? null })
			.onConflictDoUpdate({ target: media.id, set: row })
			.run();
		this.#onPersist?.(m.id);
	}

	/** The row, and through the `media` foreign keys every row that names the song, in one statement. */
	remove(mediaId: string): void {
		this.#db.delete(media).where(eq(media.id, mediaId)).run();
	}

	/** The storage-layout pass's new paths for a song's stems and lyrics; an empty `fields` writes nothing. */
	setRefs(mediaId: string, fields: Partial<Record<'instrumentalRef' | 'lyricsRef', string>>): void {
		const sets: Partial<Record<'instrumentalRef' | 'lyricsRef', string>> = {};
		if (fields.instrumentalRef) sets.instrumentalRef = fields.instrumentalRef;
		if (fields.lyricsRef) sets.lyricsRef = fields.lyricsRef;
		if (!Object.keys(sets).length) return;
		if (this.#update(mediaId, sets)) this.#onPersist?.(mediaId);
	}

	libraryOf(mediaId: string): MediaLibrary | undefined {
		return this.#db
			.select({
				addedAt: media.addedAt,
				playCount: media.playCount,
				lastPlayedAt: media.lastPlayedAt,
				kept: media.kept
			})
			.from(media)
			.where(eq(media.id, mediaId))
			.get();
	}

	/** `libraryOf` for every song, in one select: a pass over a large library must not query per song (#5441). */
	librariesById(): Map<string, MediaLibrary> {
		const rows = this.#db
			.select({
				id: media.id,
				addedAt: media.addedAt,
				playCount: media.playCount,
				lastPlayedAt: media.lastPlayedAt,
				kept: media.kept
			})
			.from(media)
			.all();
		return new Map(rows.map(({ id, ...lib }) => [id, lib]));
	}

	isKept(mediaId: string): boolean {
		return this.libraryOf(mediaId)?.kept === true;
	}

	/** False when there is no such song. */
	setKept(mediaId: string, kept: boolean): boolean {
		const changed = this.#update(mediaId, { kept });
		if (changed) this.#onPersist?.(mediaId);
		return changed;
	}

	/** One play into the lifetime total. A song with no row is not in the library: nothing to record against. */
	bumpPlay(mediaId: string, at: number): void {
		if (this.#update(mediaId, { playCount: sql`${media.playCount} + 1`, lastPlayedAt: at })) this.#onPersist?.(mediaId);
	}

	/** The songs the host called different from this one. */
	notSameOf(mediaId: string): string[] {
		return this.#db
			.select({ otherId: mediaNotSame.otherId })
			.from(mediaNotSame)
			.where(eq(mediaNotSame.mediaId, mediaId))
			.all()
			.map((r) => r.otherId);
	}

	/** "They're different", on both songs. False when either is unknown. */
	markNotSame(a: string, b: string): boolean {
		const known = this.#db
			.select({ id: media.id })
			.from(media)
			.where(inArray(media.id, [a, b]))
			.all();
		if (a === b || known.length < 2) return false;
		this.#db
			.insert(mediaNotSame)
			.values([
				{ mediaId: a, otherId: b },
				{ mediaId: b, otherId: a }
			])
			.onConflictDoNothing()
			.run();
		this.#onPersist?.(a);
		this.#onPersist?.(b);
		return true;
	}

	/** The host's earlier lyrics states, oldest first. */
	lyricsEdits(mediaId: string): LyricsEditSnapshot[] {
		return this.#db
			.select({
				rev: mediaLyricsEdits.rev,
				at: mediaLyricsEdits.at,
				ref: mediaLyricsEdits.ref,
				text: mediaLyricsEdits.text
			})
			.from(mediaLyricsEdits)
			.where(eq(mediaLyricsEdits.mediaId, mediaId))
			.orderBy(mediaLyricsEdits.seq)
			.all()
			.map((r) => ({ rev: r.rev, at: r.at, ...(r.ref ? { ref: r.ref } : {}), ...(r.text ? { text: r.text } : {}) }));
	}

	/** Keep `snap` for Undo, dropping the oldest past `max`. */
	pushLyricsEdit(mediaId: string, snap: LyricsEditSnapshot, max: number): void {
		this.#db.transaction((tx) => {
			tx.insert(mediaLyricsEdits)
				.values({ mediaId, rev: snap.rev, at: snap.at, ref: snap.ref ?? null, text: snap.text ?? null })
				.run();
			tx.run(
				sql`DELETE FROM ${mediaLyricsEdits} WHERE media_id = ${mediaId} AND seq NOT IN
					(SELECT seq FROM ${mediaLyricsEdits} WHERE media_id = ${mediaId} ORDER BY seq DESC LIMIT ${max})`
			);
		});
		this.#onPersist?.(mediaId);
	}

	/** Forget `restored`, the newest kept state that matches it, which Undo just put back. */
	dropLyricsEdit(mediaId: string, restored: LyricsEditSnapshot): void {
		const newest = this.#db
			.select({ seq: mediaLyricsEdits.seq })
			.from(mediaLyricsEdits)
			.where(
				and(
					eq(mediaLyricsEdits.mediaId, mediaId),
					eq(mediaLyricsEdits.rev, restored.rev),
					eq(mediaLyricsEdits.at, restored.at)
				)
			)
			.orderBy(desc(mediaLyricsEdits.seq))
			.get();
		if (!newest) return;
		this.#db.delete(mediaLyricsEdits).where(eq(mediaLyricsEdits.seq, newest.seq)).run();
		this.#onPersist?.(mediaId);
	}

	/** No song at all: a fresh or reset database. */
	isEmpty(): boolean {
		return !this.#db.select({ id: media.id }).from(media).limit(1).get();
	}

	/** One song's whole record, or nothing when there is no such song. */
	exportOf(mediaId: string): MediaExport | undefined {
		const row = this.#db.select().from(media).where(eq(media.id, mediaId)).get();
		if (!row) return undefined;
		return {
			media: row,
			tags: this.#db
				.select({ kind: mediaTags.kind, value: mediaTags.value })
				.from(mediaTags)
				.where(eq(mediaTags.mediaId, mediaId))
				.orderBy(mediaTags.kind, mediaTags.value)
				.all(),
			lyricsEdits: this.lyricsEdits(mediaId),
			notSame: this.notSameOf(mediaId).sort()
		};
	}

	/** An exported song back into an empty slot: a song the database already has is left alone. Its `notSame` pairs
	 *  name other songs, so {@link importNotSame} writes them once every song is in. @returns whether it was written. */
	importSong(x: Omit<MediaExport, 'notSame'>): boolean {
		return this.#db.transaction((tx) => {
			if (!tx.insert(media).values(x.media).onConflictDoNothing().returning({ id: media.id }).all().length)
				return false;
			if (x.tags.length)
				tx.insert(mediaTags)
					.values(x.tags.map((t) => ({ ...t, mediaId: x.media.id })))
					.onConflictDoNothing()
					.run();
			for (const e of x.lyricsEdits)
				tx.insert(mediaLyricsEdits)
					.values({ mediaId: x.media.id, rev: e.rev, at: e.at, ref: e.ref ?? null, text: e.text ?? null })
					.run();
			return true;
		});
	}

	/** An imported song's "They're different" pairs, for the ones the database has. */
	importNotSame(mediaId: string, others: string[]): void {
		const known = this.#db
			.select({ id: media.id })
			.from(media)
			.where(inArray(media.id, [mediaId, ...others]))
			.all();
		const has = new Set(known.map((r) => r.id));
		// Both ways, as markNotSame writes it, so a pair either file names is whole.
		const rows = others
			.filter((o) => o !== mediaId && has.has(o))
			.flatMap((otherId) => [
				{ mediaId, otherId },
				{ mediaId: otherId, otherId: mediaId }
			]);
		if (has.has(mediaId) && rows.length) this.#db.insert(mediaNotSame).values(rows).onConflictDoNothing().run();
	}

	/** "Same song?" merge: plays, recaps, crate items and playlist items of `drop` become `keep`'s, with its play
	 *  count, Keep, earlier added date and "They're different" pairs, in one transaction. A crate or playlist holding
	 *  both keeps one item. */
	moveHistory(keep: Media, drop: Media): void {
		this.#db.transaction((tx) => {
			const d = tx.select().from(media).where(eq(media.id, drop.id)).get();
			if (d)
				tx.update(media)
					.set({
						playCount: sql`${media.playCount} + ${d.playCount}`,
						addedAt: sql`min(${media.addedAt}, ${d.addedAt})`,
						lastPlayedAt: sql`nullif(max(coalesce(${media.lastPlayedAt}, 0), ${d.lastPlayedAt ?? 0}), 0)`,
						...(d.kept ? { kept: true } : {})
					})
					.where(eq(media.id, keep.id))
					.run();
			tx.run(sql`UPDATE OR IGNORE ${mediaNotSame} SET media_id = ${keep.id} WHERE media_id = ${drop.id}`);
			tx.run(sql`UPDATE OR IGNORE ${mediaNotSame} SET other_id = ${keep.id} WHERE other_id = ${drop.id}`);
			tx.run(sql`DELETE FROM ${mediaNotSame} WHERE media_id = other_id`);
			tx.update(plays).set({ mediaId: keep.id }).where(eq(plays.mediaId, drop.id)).run();
			// Crate items name the song by id, so they move whatever the origins (#3824).
			tx.run(sql`UPDATE OR IGNORE ${crateItems} SET media_id = ${keep.id} WHERE media_id = ${drop.id}`);
			tx.delete(crateItems).where(eq(crateItems.mediaId, drop.id)).run();
			tx.update(performances).set({ mediaId: keep.id }).where(eq(performances.mediaId, drop.id)).run();
			// One origin: the items are already the kept song's, and the delete below would take them.
			if (keep.source === drop.source && keep.sourceRef === drop.sourceRef) return;
			tx.run(
				sql`UPDATE OR IGNORE ${playlistItems} SET media_ref_source = ${keep.source}, media_ref = ${keep.sourceRef},
					title = ${keep.title}, artist = ${keep.artist ?? null}
					WHERE media_ref_source = ${drop.source} AND media_ref = ${drop.sourceRef}`
			);
			tx.delete(playlistItems)
				.where(and(eq(playlistItems.mediaRefSource, drop.source), eq(playlistItems.mediaRef, drop.sourceRef)))
				.run();
		});
		this.#onPersist?.(keep.id);
	}

	byId(id: string): Media | undefined {
		const row = this.#db.select().from(media).where(eq(media.id, id)).all()[0];
		return row ? fromRow(row) : undefined;
	}

	/** EVERY row ever materialised by a search, most of them unprocessed — what boot hydrates the runtime
	 *  catalog from, and far more than the library shows. Use {@link listReady} for anything a guest sees. */
	all(): Media[] {
		return this.#db.select().from(media).all().map(fromRow);
	}

	/** Songs that are FINISHED, so re-queueing one skips the worker. Deliberately a one-liner over
	 *  `readySongs`, so "finished" keeps exactly one definition. */
	listReady(): Media[] {
		return readySongs(this.#db);
	}

	/** Delete + re-insert in ONE transaction, or a crash mid-way leaves every tag of this kind deleted and
	 *  none written back. */
	setTags(mediaId: string, kind: 'genre' | 'tag' | 'mood', values: string[]): void {
		const clean = [...new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean))];
		this.#db.transaction((tx) => {
			tx.delete(mediaTags)
				.where(and(eq(mediaTags.mediaId, mediaId), eq(mediaTags.kind, kind)))
				.run();
			if (clean.length === 0) return;
			tx.insert(mediaTags)
				.values(clean.map((value) => ({ mediaId, kind, value })))
				.onConflictDoNothing()
				.run();
		});
		this.#onPersist?.(mediaId);
	}

	/** Every tag of every song, in one read (A-22). */
	allTags(): { mediaId: string; kind: 'genre' | 'tag' | 'mood'; value: string }[] {
		return this.#db.select().from(mediaTags).all();
	}

	/** Every tag of one kind for a media. */
	tagsOf(mediaId: string, kind: 'genre' | 'tag' | 'mood' = 'genre'): string[] {
		return this.#db
			.select({ value: mediaTags.value })
			.from(mediaTags)
			.where(and(eq(mediaTags.mediaId, mediaId), eq(mediaTags.kind, kind)))
			.orderBy(mediaTags.value)
			.all()
			.map((r) => r.value);
	}

	/** Every song's tags of one kind, in one read, each song's in `tagsOf`'s order; a song with none is absent. */
	tagsByMedia(kind: 'genre' | 'tag' | 'mood'): Map<string, string[]> {
		const byMedia = new Map<string, string[]>();
		const rows = this.#db
			.select({ mediaId: mediaTags.mediaId, value: mediaTags.value })
			.from(mediaTags)
			.where(eq(mediaTags.kind, kind))
			.orderBy(mediaTags.value)
			.all();
		for (const r of rows) {
			const list = byMedia.get(r.mediaId);
			if (list) list.push(r.value);
			else byMedia.set(r.mediaId, [r.value]);
		}
		return byMedia;
	}

	/** NULL artists (a low-confidence parse) are excluded. Counts the READY set, never SQL `count(*)` —
	 *  the gate table is not visible to SQL. */
	artistFacets(): Array<{ artist: string; count: number }> {
		const artists = readySongs(this.#db, isNotNull(media.artistCanonical))
			.map((m) => m.artistCanonical)
			.filter((a): a is string => !!a);
		return facetCounts(artists).map(({ value, count }) => ({ artist: value, count }));
	}

	/** Exact match on the canonical value the facet returned. */
	byArtist(artist: string): Media[] {
		return readySongs(this.#db, eq(media.artistCanonical, artist));
	}

	/** Reads the same pairs `byTag` reads, so the count and the filter cannot disagree. */
	tagFacets(): Array<{ tag: string; count: number }> {
		return facetCounts(readyTagged(this.#db).map((p) => p.tag)).map(({ value, count }) => ({ tag: value, count }));
	}

	/** Shares readiness with the unfiltered library, so a mid-align row is excluded everywhere alike. */
	byTag(tag: string): Media[] {
		return readyTagged(this.#db, tag).map((p) => p.song);
	}
}

/** Runs BEFORE the first client syncs, or a queue entry can reference an unresolvable media. Existing
 *  runtime entries WIN: a durable row must never clobber a live object already referenced. */
export function hydrateMediaCatalog(rows: Media[], mediaById: Map<string, Media>): number {
	let added = 0;
	for (const m of rows) {
		if (mediaById.has(m.id)) continue;
		mediaById.set(m.id, m);
		added++;
	}
	return added;
}
