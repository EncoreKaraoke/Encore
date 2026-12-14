// `meta/<mediaId>.json`: a one-way export of the song's row, written after each change, and the import that puts the
// library back after `db:reset`. Runtime code never reads it. See docs/ARCHITECTURE.md §6.

import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getTableColumns } from 'drizzle-orm';
import type { Media, LyricsCandidate, SongProfile } from '../../contract';
import { resolveLyricsRef, normalizeSongProfile, clampLyricsOffsetMs } from '../../contract';
import { media } from '../db/schema';
import { metaDir, keptOriginalRef } from './paths';
import { toRow, type MediaExport } from './repository';
import type { FieldProvenance } from './names';
import type { LyricsEditSnapshot } from '../jobs/lyrics-edit';
import { slicer } from '../slice';

/** 8: the row itself, with its tags, lyrics edits and "They're different" pairs. 7 and earlier are still imported. */
export const SIDECAR_SCHEMA = 8;

/** The file as schema 7 and earlier wrote it, when it was the song's record and the database only indexed it. */
export interface SidecarV7 {
	id: string;
	schema: number;
	origin: { source: Media['source']; sourceRef: string; fetchedAt: number };
	canonical: {
		mbid?: string | null;
		artist: string | null;
		artistCredit?: string | null;
		title: string;
		album: string | null;
		year: number | null;
		genre: string[];
		language: string | null;
		durationSec: number;
	};
	provenance: Partial<Record<'artist' | 'title' | 'album' | 'year' | 'genre', FieldProvenance>>;
	artifacts: {
		audio: string | null;
		audioBytes?: number | null;
		instrumental: string | null;
		vocals: string | null;
		guideMix?: string | null;
		lyrics: string | null;
		lyricsCandidates?: LyricsCandidate[];
		lyricsOverrideRef?: string;
		lyricsOverrideText?: string;
		lyricsEditRev?: number;
		lyricsEditHistory?: LyricsEditSnapshot[];
		lyricsOffsetMs?: number;
		songProfile?: SongProfile;
	};
	library: {
		tags: string[];
		addedAt: number;
		playCount: number;
		lastPlayedAt: number | null;
		keep?: boolean;
		notSame?: string[];
	};
	raw: { uploader: string | null; rawTitle: string; thumbnail: string | null };
}

/** Null when we only guessed. */
const trusted = (s: SidecarV7, field: 'artist' | 'title', value: string | null | undefined) => {
	const p = s.provenance[field];
	return !p || p.confidence === 'low' ? null : (value ?? null);
};

/** A fetched song's kept original, with its size, or nothing. An upload's `audio` is its only copy, never one. */
function keptOriginalOf(id: string, source: Media['source'], audio: unknown, bytes: unknown) {
	const ref = source === 'local' || typeof audio !== 'string' ? null : keptOriginalRef(id, audio);
	return ref && Number.isSafeInteger(bytes) && (bytes as number) > 0
		? { originalRef: ref, originalBytes: bytes as number }
		: { originalRef: null, originalBytes: null };
}

/** A schema-7 file as the song it names. PURE. `title` keeps the RAW title unless the host renamed the song. */
export function mediaFromV7(s: SidecarV7): Media {
	const a = s.artifacts;
	const p = s.provenance.artist;
	const kept = keptOriginalOf(s.id, s.origin.source, a.audio, a.audioBytes);
	return {
		id: s.id,
		source: s.origin.source,
		sourceRef: s.origin.sourceRef,
		title: s.provenance.title?.by === 'manual' ? s.canonical.title : s.raw.rawTitle,
		artist: s.raw.uploader ?? undefined,
		durationSec: s.canonical.durationSec,
		thumbnail: s.raw.thumbnail ?? undefined,
		stemStatus: a.instrumental ? 'ready' : 'none',
		// Derived from the artifact: "align ran and found no words" self-heals via the boot backfill.
		lyricsStatus: a.lyrics ? 'ready' : undefined,
		mbid: s.canonical.mbid ?? undefined,
		// Provenance is per-field; Media carries one summary, decided by artist.
		annotation:
			p && (p.by === 'musicbrainz' || p.confidence !== 'low')
				? {
						source:
							p.by === 'musicbrainz' || p.by === 'youtube' || p.by === 'manual' || p.by === 'file'
								? p.by
								: 'normalizer',
						confidence: p.confidence === 'low' ? 'medium' : p.confidence
					}
				: undefined,
		originalRef: kept.originalRef ?? undefined,
		originalBytes: kept.originalBytes ?? undefined,
		instrumentalRef: a.instrumental ?? undefined,
		vocalsRef: a.vocals ?? undefined,
		guideMixRef: a.guideMix ?? undefined,
		// Re-picked from the candidates, so a ranking change is corrected on restore.
		lyricsRef: resolveLyricsRef(a.lyricsCandidates, a.lyricsOverrideRef) ?? a.lyrics ?? undefined,
		lyricsCandidates: a.lyricsCandidates,
		lyricsOverrideRef: a.lyricsOverrideRef,
		lyricsOverrideText: a.lyricsOverrideText,
		lyricsEditRev: a.lyricsEditRev,
		...(a.lyricsOffsetMs !== undefined ? { lyricsOffsetMs: clampLyricsOffsetMs(a.lyricsOffsetMs) } : {}),
		songProfile: a.songProfile ? normalizeSongProfile(a.songProfile) : undefined,
		artistCanonical: trusted(s, 'artist', s.canonical.artist) ?? undefined,
		artistCredit: trusted(s, 'artist', s.canonical.artistCredit) ?? undefined,
		titleCanonical: trusted(s, 'title', s.canonical.title) ?? undefined
	};
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function editsOf(v: unknown): LyricsEditSnapshot[] {
	if (!Array.isArray(v)) return [];
	return v.flatMap((e) =>
		e && typeof e === 'object' && Number.isSafeInteger(e.rev) && Number.isSafeInteger(e.at)
			? [
					{
						rev: e.rev as number,
						at: e.at as number,
						...(typeof e.ref === 'string' ? { ref: e.ref } : {}),
						...(typeof e.text === 'string' ? { text: e.text } : {})
					}
				]
			: []
	);
}

/** A schema-7 file as the record an import writes. PURE. */
export function exportFromV7(s: SidecarV7): MediaExport {
	const lib = s.library;
	return {
		media: {
			...toRow(mediaFromV7(s)),
			provenance: JSON.stringify(s.provenance),
			rawTitle: s.raw.rawTitle,
			rawUploader: s.raw.uploader,
			album: s.canonical.album,
			year: s.canonical.year,
			language: s.canonical.language,
			addedAt: lib.addedAt,
			fetchedAt: s.origin.fetchedAt,
			playCount: lib.playCount,
			lastPlayedAt: lib.lastPlayedAt,
			kept: lib.keep === true
		},
		tags: [
			...strings(s.canonical.genre).map((value) => ({ kind: 'genre' as const, value })),
			...strings(lib.tags).map((value) => ({ kind: 'tag' as const, value }))
		],
		lyricsEdits: editsOf(s.artifacts.lyricsEditHistory),
		notSame: strings(lib.notSame)
	};
}

/** The `media` object of a schema-8 file, read column by column against the table, or null when a required one is
 *  missing or any is the wrong type. A file is read like any input: a stored ref outside the song's own original is
 *  dropped, and the nudge is clamped. */
function rowFromV8(id: string, raw: unknown): MediaExport['media'] | null {
	if (!raw || typeof raw !== 'object') return null;
	const out: Record<string, unknown> = {};
	for (const [key, col] of Object.entries(getTableColumns(media))) {
		const v = (raw as Record<string, unknown>)[key];
		if (v === undefined || v === null) {
			if (col.notNull && !col.hasDefault) return null;
			// Absent reads as NULL, so the record read back is the record written.
			if (!col.notNull) out[key] = null;
			continue;
		}
		if (typeof v !== col.dataType) return null;
		const allowed = col.enumValues as readonly string[] | undefined;
		if (allowed?.length && !allowed.includes(v as string)) return null;
		out[key] = v;
	}
	const row = out as MediaExport['media'];
	if (row.id !== id) return null;
	const kept = keptOriginalOf(id, row.source, row.originalRef, row.originalBytes);
	row.originalRef = kept.originalRef;
	row.originalBytes = kept.originalBytes;
	if (typeof row.lyricsOffsetMs === 'number') row.lyricsOffsetMs = clampLyricsOffsetMs(row.lyricsOffsetMs);
	return row;
}

const TAG_KINDS = new Set(['genre', 'tag', 'mood']);

/** A parsed file of either schema as the record an import writes, or null when it is not one. */
export function exportFromFile(id: string, parsed: unknown): MediaExport | null {
	if (!parsed || typeof parsed !== 'object') return null;
	const s = parsed as Record<string, unknown>;
	if (s.id !== id) return null;
	if (typeof s.schema === 'number' && s.schema >= 8) {
		const row = rowFromV8(id, s.media);
		if (!row) return null;
		const tags = Array.isArray(s.tags)
			? s.tags.filter((t) => t && TAG_KINDS.has(t.kind) && typeof t.value === 'string')
			: [];
		return { media: row, tags, lyricsEdits: editsOf(s.lyricsEdits), notSame: strings(s.notSame) };
	}
	const isObject = (v: unknown) => !!v && typeof v === 'object';
	const sections = [s.origin, s.canonical, s.provenance, s.artifacts, s.library, s.raw];
	return sections.every(isObject) ? exportFromV7(parsed as SidecarV7) : null;
}

function sidecarPath(mediaId: string): string {
	return join(metaDir(), `${mediaId}.json`);
}

/** Never throws: a corrupt file must not brick boot. Only the EXISTING-but-unreadable case warns. */
export async function readSidecar(mediaId: string): Promise<MediaExport | null> {
	const path = sidecarPath(mediaId);
	let text: string;
	try {
		// One open + read, never `Bun.file`: it caches the size at `exists()`, so a write renamed in between
		// is read cut short at the OLD length and fails to parse (#1185).
		text = await readFile(path, 'utf8');
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`[sidecar] ${path} could not be read:`, err);
		return null;
	}
	try {
		const x = exportFromFile(mediaId, JSON.parse(text));
		if (!x) console.warn(`[sidecar] ${path} is not a song's record; skipped`);
		return x;
	} catch (err) {
		console.warn(`[sidecar] ${path} could not be parsed; skipped:`, err);
		return null;
	}
}

/** ATOMIC via temp-file + rename, because `Bun.write(target,…)` truncates in place and a crash mid-write leaves
 *  partial JSON behind. Pretty-printed, so a person can read what a backup holds. */
export async function writeSidecar(x: MediaExport): Promise<void> {
	const dir = metaDir();
	mkdirSync(dir, { recursive: true });
	const id = x.media.id;
	const tmp = join(dir, `.${id}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`);
	const { renameSync, unlinkSync } = await import('node:fs');
	try {
		await Bun.write(tmp, JSON.stringify({ id, schema: SIDECAR_SCHEMA, ...x }, null, 2) + '\n');
		renameSync(tmp, sidecarPath(id));
	} catch (err) {
		try {
			unlinkSync(tmp);
		} catch {
			/* temp may not exist */
		}
		throw err;
	}
}

// On globalThis because server.ts and the SvelteKit bundle each load their own copy of this module.
const QUEUE_KEY = Symbol.for('encore.sidecar-updates');
const pendingUpdates: Map<string, Promise<unknown>> = ((globalThis as Record<symbol, unknown>)[QUEUE_KEY] ??= new Map<
	string,
	Promise<unknown>
>()) as Map<string, Promise<unknown>>;

/** Runs `task` after every earlier queued task for this id has settled, so an export and a delete of the same file
 *  land in the order they were asked for. */
export function queueSidecarTask<T>(mediaId: string, task: () => Promise<T>): Promise<T> {
	const run = (pendingUpdates.get(mediaId) ?? Promise.resolve()).catch(() => undefined).then(task);
	pendingUpdates.set(mediaId, run);
	const settle = () => {
		if (pendingUpdates.get(mediaId) === run) pendingUpdates.delete(mediaId);
	};
	run.then(settle, settle);
	return run;
}

/** Writes the song's record as it is when the task runs, so a late export never writes an older state. Nothing when
 *  the song is gone. */
export function exportSidecar(mediaId: string, exportOf: (id: string) => MediaExport | undefined): Promise<void> {
	return queueSidecarTask(mediaId, async () => {
		const x = exportOf(mediaId);
		if (x) await writeSidecar(x);
	});
}

/** A crash between `writeSidecar`'s write and rename leaves its temp behind; boot removes any over a minute
 *  old, so a write in flight right now is never touched. @returns how many were removed. */
export async function sweepSidecarTemps(now: number, maxAgeMs = 60_000): Promise<number> {
	const { readdirSync, statSync, unlinkSync } = await import('node:fs');
	let removed = 0;
	let names: string[];
	try {
		names = readdirSync(metaDir());
	} catch {
		return 0;
	}
	for (const name of names) {
		if (!name.startsWith('.') || !name.endsWith('.tmp')) continue;
		const path = join(metaDir(), name);
		try {
			if (now - statSync(path).mtimeMs < maxAgeMs) continue;
			unlinkSync(path);
			removed++;
		} catch {
			/* gone already, or not ours to remove */
		}
	}
	return removed;
}

/** Every media id that has a sidecar on disk. */
async function listSidecarIds(): Promise<string[]> {
	const { readdirSync } = await import('node:fs');
	try {
		return readdirSync(metaDir())
			.filter((n) => n.endsWith('.json'))
			.map((n) => n.slice(0, -'.json'.length));
	} catch {
		return [];
	}
}

/** Every song in `meta/`, with its tags, lyrics edits and pairs, into an EMPTY `media` table: that is a database
 *  thrown away (`db:reset`), and any other is the truth already, so `meta/` is not read at all. Asked before the
 *  first await, so a row a request writes meanwhile cannot turn a reset into a skip. @returns the songs written. */
export async function importSidecars(repo: {
	isEmpty: () => boolean;
	importSong: (x: MediaExport) => boolean;
	importNotSame: (mediaId: string, others: string[]) => void;
}): Promise<string[]> {
	if (!repo.isEmpty()) return [];
	const imported: MediaExport[] = [];
	// One SQLite write per song, so a large library is restored in slices (#1297).
	const letIn = slicer();
	for (const id of await listSidecarIds()) {
		await letIn();
		const x = await readSidecar(id);
		if (x && repo.importSong(x)) imported.push(x);
	}
	// After every song is in: a pair names another song.
	for (const x of imported) {
		await letIn();
		repo.importNotSame(x.media.id, x.notSame);
	}
	return imported.map((x) => x.media.id);
}

/** A record for every song with none yet. Idempotent. @returns how many were written. */
export async function exportMissing(ids: string[], exportOf: (id: string) => MediaExport | undefined): Promise<number> {
	const { existsSync } = await import('node:fs');
	let written = 0;
	const letIn = slicer();
	for (const id of ids) {
		await letIn();
		if (existsSync(sidecarPath(id))) continue;
		await exportSidecar(id, exportOf);
		written++;
	}
	return written;
}
