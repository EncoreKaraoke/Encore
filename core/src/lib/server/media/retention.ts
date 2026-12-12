// `meta/` and an upload's `audio/` are NEVER touched here: that audio cannot be re-acquired, and meta IS the
// library. A fetched song's kept original can, so it is evicted with its derived files. Two jobs — RECOMPRESS
// legacy WAV stems in place, and EVICT derived artifacts over a soft cap. Both planning halves are pure, so the
// policy tests without a filesystem.

import { closeSync, existsSync, fsyncSync, openSync, statSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Media } from '../../contract';
import { safeMediaPath } from './local-files';
import type { MediaStore } from './store';
import {
	instrumentalKey,
	vocalsKey,
	guideMixKey,
	siblingVocalsRef,
	rawCaptionKey,
	videoKey,
	videoLumaKey,
	visualKey,
	CAPTION_KINDS,
	KNOWN_CAPTION_EXTS,
	partRefOf,
	stemTagOf
} from './paths';
import { candidateVocalsRefs } from './vocals-backfill';
import { isShiftTagOf, liveMadeKeyRefsOf, madeKeyRefsOf } from './made-keys';
import { thumbFileOf, thumbRef } from './thumbs';
import { runCapturing } from './spawn-capture';
import { clearArtifacts, readSidecarInOrder } from './sidecar';
import { forgetProcess } from '../jobs/process';
import { slicer, SLICE_MS } from '../slice';
import type { JobRepository } from '../jobs/repository';

/** The soft cap, in bytes. Unset (the default) means unlimited — a party box must not silently delete. */
export function retentionCapBytes(env: Record<string, string | undefined> = process.env): number | null {
	const raw = env.ENCORE_MEDIA_MAX_GB?.trim();
	if (!raw) return null;
	const gb = Number(raw);
	if (!Number.isFinite(gb) || gb <= 0) return null;
	return Math.round(gb * 1e9);
}

/**
 * UNCOMPRESSED (WAV) only, NOT "anything not the current format": that would also flag legacy `.m4a`
 * vocals, and AAC→FLAC only bloats a file without recovering what the lossy encode discarded. A real
 * codec upgrade off `.m4a` means re-processing from retained raw audio, a different operation.
 */
export function isLegacyStemRef(ref: string | undefined | null): boolean {
	if (!ref) return false;
	return ref.endsWith('.wav');
}

export interface RecompressTarget {
	mediaId: string;
	/** The existing (legacy) ref, e.g. derived/stems/<id>-instrumental.wav */
	from: string;
	/** The ref it becomes, e.g. derived/stems/<id>-instrumental.flac */
	to: string;
	kind: 'instrumental' | 'vocals';
}

/** PURE. Targets are existence-checked by the caller. A legacy instrumental implies a legacy vocals stem from the same
 *  process, its sibling. A song whose instrumental is already converted but whose `vocalsRef` still names a `.wav` is
 *  planned too: an earlier run converted that file and left the ref on the deleted one (#4781). */
export function planRecompress(all: Media[]): RecompressTarget[] {
	const out: RecompressTarget[] = [];
	for (const m of all) {
		if (isLegacyStemRef(m.instrumentalRef)) {
			out.push({ mediaId: m.id, from: m.instrumentalRef!, to: instrumentalKey(m.id), kind: 'instrumental' });
			out.push({ mediaId: m.id, from: siblingVocalsRef(m.instrumentalRef!), to: vocalsKey(m.id), kind: 'vocals' });
		} else if (isLegacyStemRef(m.vocalsRef)) {
			out.push({ mediaId: m.id, from: m.vocalsRef!, to: vocalsKey(m.id), kind: 'vocals' });
		}
	}
	return out;
}

export interface RecompressResult {
	converted: number;
	bytesBefore: number;
	bytesAfter: number;
	skipped: number;
	failed: number;
	/** mediaId → its new instrumental ref, for the caller to persist. */
	newRefs: Map<string, string>;
	/** mediaId → the legacy vocals ref it converted and the new one, for the caller to persist where `vocalsRef`
	 *  still names the old one: the old file is deleted. */
	newVocalsRefs: Map<string, { from: string; to: string }>;
}

export type Transcoder = (absFrom: string, absTo: string) => Promise<boolean>;

/** Why the last transcode failed, for a diagnosable log line. Set by ffmpegTranscoder. */
export const transcodeDiagnostics: { lastError: string } = { lastError: '' };

/** Flushes `path` (a file, or a directory's entries) to disk. Best-effort: a platform that cannot open a directory
 *  (Windows) or fsync one keeps going, as the rename it guards is still atomic there. */
export function fsyncPath(path: string): void {
	let fd: number | undefined;
	try {
		fd = openSync(path, 'r');
		fsyncSync(fd);
	} catch {
		// shortcut: no durability on such a platform; a power loss there can still keep the rename without the data.
	} finally {
		if (fd !== undefined) closeSync(fd);
	}
}

/** One failure must not abandon the rest. The source is deleted ONLY once the destination exists and is
 *  non-empty: losing a playable stem to a half-written encode is worse than keeping a large file. `swapped` runs before
 *  that delete, so the caller's ref names the new file before the old one goes (#5509). */
export async function recompressLegacyStems(
	targets: RecompressTarget[],
	transcode: Transcoder,
	swapped?: (t: RecompressTarget) => void
): Promise<RecompressResult> {
	const res: RecompressResult = {
		converted: 0,
		bytesBefore: 0,
		bytesAfter: 0,
		skipped: 0,
		failed: 0,
		newRefs: new Map(),
		newVocalsRefs: new Map()
	};
	const record = (t: RecompressTarget) =>
		t.kind === 'instrumental'
			? res.newRefs.set(t.mediaId, t.to)
			: res.newVocalsRefs.set(t.mediaId, { from: t.from, to: t.to });

	for (const t of targets) {
		const absFrom = safeMediaPath(t.from);
		const absTo = safeMediaPath(t.to);
		if (!absFrom || !absTo || !existsSync(absFrom)) {
			res.skipped++;
			// The ref still needs updating if a previous run already converted the file.
			if (absTo && existsSync(absTo)) record(t);
			continue;
		}
		// The WAV is still here, so a destination beside it may be a crashed encode's: encode afresh, into a part file
		// (same extension, so ffmpeg picks the format) that is renamed into place only when complete (#5522).
		const part = partRefOf(absTo);
		const before = statSync(absFrom).size;
		let ok: boolean;
		try {
			ok = await transcode(absFrom, part);
		} catch {
			ok = false;
		}
		if (!ok || !existsSync(part) || statSync(part).size === 0) {
			res.failed++;
			rmSync(part, { force: true }); // never leave a truncated artifact where a player will find it
			continue;
		}
		// The data on disk before the name, and the name after: a power loss must not keep the rename of a short file.
		fsyncPath(part);
		try {
			renameSync(part, absTo);
		} catch {
			// The song was deleted mid-encode, part file and all: nothing to swap.
			res.failed++;
			rmSync(part, { force: true });
			continue;
		}
		fsyncPath(dirname(absTo));

		res.bytesBefore += before;
		res.bytesAfter += statSync(absTo).size;
		res.converted++;
		record(t);
		swapped?.(t);
		rmSync(absFrom, { force: true }); // only now is the legacy file redundant
	}
	return res;
}

export interface EvictionCandidate {
	mediaId: string;
	/** Total bytes this song's DERIVED artifacts occupy. */
	derivedBytes: number;
	/** Recency signal: the later of lastPlayedAt (else addedAt) and the song's latest save. Lower is evicted first. */
	lastUsedAt: number;
}

/** What the eviction pass reads of one song's sidecar. */
type SidecarLibrary = { library: { lastPlayedAt: number | null; addedAt?: number | null; keep?: boolean } } | null;

/**
 * The eviction pass's candidates, with each song's recency and its Keep. `savedAt` is the latest save per origin
 * (`source \0 sourceRef`), so a saved song counts as used when it was saved (proposal 36).
 */
export async function evictionCandidates(
	ready: Pick<Media, 'id' | 'source' | 'sourceRef'>[],
	sizes: number[],
	savedAt: ReadonlyMap<string, number>,
	readSide: (mediaId: string) => Promise<SidecarLibrary>
): Promise<{ candidates: EvictionCandidate[]; kept: Set<string>; keptBytes: number }> {
	const candidates: EvictionCandidate[] = [];
	const kept = new Set<string>();
	let keptBytes = 0;
	for (const [i, m] of ready.entries()) {
		const side = await readSide(m.id);
		const used = side?.library.lastPlayedAt ?? side?.library.addedAt ?? 0;
		const c = {
			mediaId: m.id,
			derivedBytes: sizes[i] ?? 0,
			lastUsedAt: Math.max(used, savedAt.get(`${m.source}\u0000${m.sourceRef}`) ?? 0)
		};
		candidates.push(c);
		if (side?.library.keep) {
			kept.add(m.id);
			keptBytes += c.derivedBytes;
		}
	}
	return { candidates, kept, keptBytes };
}

/**
 * Least-recently-used first, until the derived total fits the cap. PURE. `protectedIds` is enforced HERE
 * rather than left to the caller, because a process stripped from under a live or queued entry vanishes
 * mid-party. Protected songs still COUNT toward the total, so an unreachable cap evicts everything it is
 * allowed to rather than under-reporting the pressure.
 */
export function planEviction(
	candidates: EvictionCandidate[],
	capBytes: number | null,
	protectedIds: ReadonlySet<string> = new Set()
): string[] {
	if (capBytes === null) return [];
	const total = candidates.reduce((n, c) => n + c.derivedBytes, 0);
	if (total <= capBytes) return [];

	const byAge = [...candidates].sort((a, b) => a.lastUsedAt - b.lastUsedAt);
	const evict: string[] = [];
	let running = total;
	for (const c of byAge) {
		if (running <= capBytes) break;
		if (c.derivedBytes === 0) continue; // nothing to reclaim
		if (protectedIds.has(c.mediaId)) continue; // in use: playing or queued — never strip it
		evict.push(c.mediaId);
		running -= c.derivedBytes;
	}
	return evict;
}

/** What retention reads and deletes through: the media store, which is a bucket when MEDIA_STORE=object (#3976). The
 *  thumb cache is core's own and stays on its volume, so a thumb ref is read off the disk instead. */
export type RetentionStore = Pick<MediaStore, 'list' | 'size' | 'delete'>;

/**
 * The ONE list `evictDerived`, `derivedBytesOf` and `media/delete.ts` all read. Omitting a category
 * undercounts the bytes AND orphans that file on disk forever, since eviction only frees what it can
 * name. A stored ref is authoritative; the id-derived keys are fallbacks for rows that never recorded
 * one, and a key whose file is absent is skipped below. Callers dedupe with a Set.
 */
export function derivedRefsOf(m: Media): string[] {
	return [
		m.instrumentalRef,
		m.lyricsRef,
		// candidateVocalsRefs covers old rows across every legacy extension.
		m.vocalsRef,
		...candidateVocalsRefs(m),
		// guideMixKey is the fallback for a row that never recorded one.
		m.guideMixRef,
		guideMixKey(m.id),
		// A re-encode's part files, which a hard kill can leave (`recompressLegacyStems`, #5525).
		partRefOf(instrumentalKey(m.id)),
		partRefOf(vocalsKey(m.id)),
		// The keys made ahead for singers (#4514), stale ones too: nothing else names them.
		...madeKeyRefsOf(m),
		// Every candidate's JSON, not just the chosen lyricsRef.
		...(m.lyricsCandidates ?? []).map((c) => c.ref),
		// The host's fix, which an eviction keeps (`evictableRefsOf`) after forgetting the candidates.
		m.lyricsOverrideRef,
		// Not stored as a ref: the worker writes a deterministic per-(kind,ext) path, so these are named
		// from the id instead.
		...CAPTION_KINDS.flatMap((kind) => KNOWN_CAPTION_EXTS.map((ext) => rawCaptionKey(m.id, kind, ext))),
		videoKey(m.id),
		videoLumaKey(m.id),
		visualKey(m.id),
		// A fetched song's kept original goes with its captions: both come back from the watch URL.
		m.source === 'local' ? undefined : m.originalRef,
		// The proxied cover image (XR-MED-03): named from the stored URL, never by globbing the cache.
		m.thumbnail ? thumbRef(m.thumbnail) : undefined
	].filter((r): r is string => !!r);
}

/** Every song's fix documents on disk, by media id. */
export type EditRefs = ReadonlyMap<string, readonly string[]>;

const EDIT_FILE = /^(.+)-edit-r\d+\.json$/;

/** `derived/lyrics/<id>-edit-r<n>.json` files in the store (`editLyricsRef`), grouped by id, from ONE listing; empty
 *  when the folder is absent. A pass over the library takes this once, never a listing per song. */
export async function editRefsByMedia(store: Pick<MediaStore, 'list'>): Promise<Map<string, string[]>> {
	const byId = new Map<string, string[]>();
	for (const name of await store.list('derived/lyrics')) {
		const id = EDIT_FILE.exec(name)?.[1];
		if (id) byId.set(id, [...(byId.get(id) ?? []), `derived/lyrics/${name}`]);
	}
	return byId;
}

/** At boot, each song's stem files that a re-separation replaced or lost and a restart kept from deleting: tagged
 *  files the song does not name and no live job (`writing`, its tags) still writes, and the untagged ones once the
 *  song plays tagged stems. From ONE listing of the store; empty when the folder is absent. */
export async function staleStemsOnDisk(
	songs: Iterable<Media>,
	writing: (mediaId: string) => readonly string[],
	store: Pick<MediaStore, 'list'>
): Promise<Map<string, string[]>> {
	const out = new Map<string, string[]>();
	const names = await store.list('derived/stems');
	// After the listing, so a job that started while it ran is read as writing.
	for (const m of songs) {
		const named = new Set([m.instrumentalRef, m.vocalsRef, m.guideMixRef, ...liveMadeKeyRefsOf(m)]);
		const own = names.filter((n) => n.startsWith(`${m.id}-`) && !named.has(`derived/stems/${n}`));
		if (own.length === 0) continue;
		const tags = writing(m.id);
		const playsTagged = !!m.instrumentalRef && stemTagOf(m.id, m.instrumentalRef.split('/').pop()!) !== null;
		const stale = own.filter((n) => {
			const tag = stemTagOf(m.id, n);
			// A `shift` job's files carry its tag and the key (#4514).
			if (tag) return !tags.some((t) => t === tag || isShiftTagOf(t, tag));
			return playsTagged && /^-(instrumental|vocals|guidemix)\.[0-9a-z]+$/.test(n.slice(m.id.length));
		});
		if (stale.length > 0)
			out.set(
				m.id,
				stale.map((n) => `derived/stems/${n}`)
			);
	}
	return out;
}

/** One song's fix documents in the store. */
export async function editRefsOnDisk(mediaId: string, store: Pick<MediaStore, 'list'>): Promise<string[]> {
	return (await editRefsByMedia(store)).get(mediaId) ?? [];
}

/** What eviction frees: every derived file but a host's fix (small), which the remake re-times from, so a
 *  fix comes back as good as it went. That is a pin with pasted words, or one naming a fix document by ref.
 *  Every other fix document goes by id, even one nothing names any more (Undo re-times when its document is
 *  gone). Deleting the song removes the kept one too (`delete.ts`). */
function evictableRefsOf(m: Media, edits: EditRefs): Set<string> {
	const refs = new Set([...derivedRefsOf(m), ...(edits.get(m.id) ?? [])]);
	const pin = m.lyricsOverrideRef;
	const pinnedFix = pin && EDIT_FILE.exec(pin.slice('derived/lyrics/'.length))?.[1] === m.id;
	if (pin && (m.lyricsOverrideText || pinnedFix)) refs.delete(pin);
	return refs;
}

/** A ref's size, or null when it is absent: the thumb cache off core's disk, everything else from the store. */
async function sizeOf(ref: string, store: RetentionStore): Promise<number | null> {
	const thumb = thumbFileOf(ref);
	if (!thumb) return (await store.size?.(ref)) ?? null;
	try {
		return statSync(thumb).size;
	} catch {
		return null;
	}
}

/** Deletes the refs that are there, and counts what went. */
async function freeRefs(refs: Iterable<string>, store: RetentionStore): Promise<{ removed: string[]; bytes: number }> {
	const removed: string[] = [];
	let bytes = 0;
	for (const ref of refs) {
		try {
			const size = await sizeOf(ref, store);
			if (size === null) continue;
			const thumb = thumbFileOf(ref);
			if (thumb) rmSync(thumb, { force: true });
			else await store.delete(ref);
			// Counted only AFTER the delete succeeds, or a file still there reads as reclaimed.
			bytes += size;
			removed.push(ref);
		} catch (err) {
			// Named, not swallowed, or a clean pass looks identical to one that failed silently.
			console.warn(`retention: failed to evict derived artifact ${ref}:`, err);
		}
	}
	return { removed, bytes };
}

/** NEVER touches `meta/`, or `audio/` beyond a fetched song's kept original. `evictSong` resets the media to
 *  un-processed, so rotation stops treating it as playable. `edits` is the pass's one listing, when it has one. */
export async function evictDerived(
	m: Media,
	store: RetentionStore,
	edits?: EditRefs
): Promise<{ removed: string[]; bytes: number }> {
	return freeRefs(evictableRefsOf(m, edits ?? (await editRefsByMedia(store))), store);
}

/** What an evicted song's row forgets, so nothing names a file the eviction deletes and the next process
 *  reads a fetched song's watch URL again. The caller persists the row, then `clearArtifacts` the sidecar. */
export function forgetEvicted(m: Media, jobs: Pick<JobRepository, 'supersedeForRerun'>): void {
	forgetProcess(m, jobs);
	if (m.source !== 'local') {
		m.originalRef = undefined;
		m.originalBytes = undefined;
	}
}

export interface EvictSongDeps {
	jobs: Pick<JobRepository, 'supersedeForRerun'>;
	upsert: (m: Media) => void;
	store: RetentionStore;
	edits?: EditRefs;
}

/** One song's eviction: the DB row and the sidecar forget the files, so no screen still calls it made, then the
 *  files go. The deletes wait on the store, so the row goes first: a song queued meanwhile reads as not made rather
 *  than playing stems half deleted, and a crash between leaves only files nothing names. */
export async function evictSong(m: Media, deps: EvictSongDeps): Promise<number> {
	// Taken before the row forgets them. With the pass's listing in hand there is no await before the upsert.
	const refs = evictableRefsOf(m, deps.edits ?? (await editRefsByMedia(deps.store)));
	const original = m.source !== 'local' ? m.originalRef : undefined;
	forgetEvicted(m, deps.jobs);
	deps.upsert(m);
	// upsert's sidecar merge would RESTORE the refs just cleared — see clearArtifacts.
	await clearArtifacts(m.id);
	// The original FIRST: once the row is reset a play can queue its re-fetch, which writes that same ref, and
	// every delete before it here widens the window for removing the new download instead of the old one.
	const ordered = original && refs.delete(original) ? [original, ...refs] : refs;
	return (await freeRefs(ordered, deps.store)).bytes;
}

/** `evictSong`, unless the song is kept NOW. The pass plans from Keep reads taken earlier, so a Keep tapped
 *  since then is read again behind the song's queued writes. @returns the bytes freed, or null when kept. */
export async function evictUnlessKept(
	m: Media,
	deps: EvictSongDeps,
	isKept: (mediaId: string) => Promise<boolean> = async (id) => (await readSidecarInOrder(id))?.library.keep === true
): Promise<number | null> {
	// Listed before the check, so nothing is awaited between it and the eviction's upsert.
	const edits = deps.edits ?? (await editRefsByMedia(deps.store));
	if (await isKept(m.id)) return null;
	// Keep evictSong's steps before its first await synchronous: a queued Keep must not run between check and eviction.
	return evictSong(m, { ...deps, edits });
}

/** MUST agree with evictDerived. */
export async function derivedBytesOf(m: Media, store: RetentionStore, edits?: EditRefs): Promise<number> {
	let n = 0;
	for (const ref of evictableRefsOf(m, edits ?? (await editRefsByMedia(store)))) n += (await sizeOf(ref, store)) ?? 0;
	return n;
}

/** `derivedBytesOf` for every song, in order. A large library's count runs for seconds, so it gives the event loop
 *  back every `sliceMs` (#1297). */
export async function derivedBytesOfAll(
	songs: readonly Media[],
	store: RetentionStore,
	edits?: EditRefs,
	sliceMs = SLICE_MS
): Promise<number[]> {
	const listed = edits ?? (await editRefsByMedia(store));
	const bytes: number[] = [];
	const letIn = slicer(sliceMs);
	for (const m of songs) {
		bytes.push(await derivedBytesOf(m, store, listed));
		await letIn();
	}
	return bytes;
}

// 120s bounds a hung ffmpeg without tripping on a genuinely long track.
const TRANSCODE_TIMEOUT_MS = 120_000;

/**
 * Lossless stereo FLAC, matching the worker's `encode_flac_argv`, so a recompressed legacy stem lands in
 * the same codec a fresh process does — a legacy WAV is itself lossless, so this is no second lossy
 * generation. The encoder MUST be FLAC: AAC into a `.flac` container is a mismatch the muxer rejects.
 * Returns FALSE rather than throwing, so the caller keeps the larger-but-playable original.
 */
export function ffmpegTranscoder(ffmpegBin = process.env.FFMPEG_BIN ?? 'ffmpeg'): Transcoder {
	const base = ['-hide_banner', '-loglevel', 'error', '-y'];
	const encode = ['-c:a', 'flac', '-compression_level', '8', '-sample_fmt', 's16', '-ac', '2'];

	const run = async (argv: string[]): Promise<{ ok: boolean; err: string }> => {
		// Killed on timeout, or a hung ffmpeg on the detached boot chain stalls retention forever.
		const r = await runCapturing(argv, TRANSCODE_TIMEOUT_MS);
		if (r.timedOut) return { ok: false, err: `ffmpeg timed out after ${TRANSCODE_TIMEOUT_MS}ms` };
		return { ok: r.code === 0, err: r.stderr };
	};

	return async (absFrom, absTo) => {
		try {
			// FLAC has no moov atom, so no faststart flag applies.
			const r = await run([ffmpegBin, ...base, '-i', absFrom, ...encode, absTo]);
			if (!r.ok) transcodeDiagnostics.lastError = r.err.trim().split('\n')[0] ?? '';
			return r.ok;
		} catch (err) {
			transcodeDiagnostics.lastError = `could not run ${ffmpegBin}: ${(err as Error).message}`;
			return false; // ffmpeg absent — nothing to do but leave the file alone
		}
	};
}
