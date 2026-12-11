// The boot library-maintenance passes (#3910), handed to runBootMaintenance (boot-maintenance.ts) by getApp(). They
// read only what `deps` gives them, so they can be built without getApp() and app.ts stays construction.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { BootTask } from './boot-maintenance';
import { dataDir } from './db/index';
import type { JobRepository } from './jobs/repository';
import { BACKFILL_PRIORITY, needsLyricsBackfill } from './jobs/backfill';
import { markLyricsQueued } from './jobs/process';
import type { MediaRepository } from './media/repository';
import {
	derivedBytesOfAll,
	editRefsByMedia,
	evictionCandidates,
	evictUnlessKept,
	ffmpegTranscoder,
	planEviction,
	planRecompress,
	recompressLegacyStems,
	retentionCapBytes,
	type RecompressTarget,
	type RetentionStore,
	transcodeDiagnostics
} from './media/retention';
import { backfillVocalsRefs } from './media/vocals-backfill';
import { isDigitalSilence, type ffmpegLoudnessProbe } from './media/loudness';
import { safeMediaPath } from './media/local-files';
import {
	backfillSidecars,
	canonicalsOf,
	readAllSidecars,
	readSidecarInOrder,
	rebuildIndexFromMeta,
	sweepSidecarTemps
} from './media/sidecar';
import type { Playlists } from './playlists/repository';
import { slicer } from './slice';
import type { JobType, Media, ServerEvent } from '../contract';

const REMAKES: readonly JobType[] = ['stems-upgrade', 'stems-remake', 'align-remake'];

export interface BootPassDeps {
	mediaById: Map<string, Media>;
	mediaRepo: MediaRepository;
	jobs: JobRepository;
	playlists: Playlists;
	/** Where the songs' files are, which eviction counts and deletes through (#3976). */
	store: RetentionStore;
	/** The app's one loudness probe, so a stem silent enough to refuse at publish is silent enough to refuse here. */
	loudness: ReturnType<typeof ffmpegLoudnessProbe>;
	/** The live queue's entries (the playing one included), whose songs eviction must not strip. Read when the plan
	 *  is made and again per song: a guest can queue a song while the earlier passes run, or during this one's awaits
	 *  (#4086). */
	queued: () => readonly { mediaId: string }[];
	scanLocalLibrary: () => Promise<void>;
	/** The sidecar restore has put back every song it will (or failed): a missing song is now really missing (#3451). */
	restored: () => void;
	/** Called only once a pass runs, after getApp() has built the app they reach. */
	publish: (e: ServerEvent) => void;
	/** A fresh room-wide `queue:sync` that picks Up for grabs again. */
	roomSync: () => ServerEvent;
	dispatch: () => void;
	/** The songs whose legacy stems are being re-encoded right now: a turn of one waits for it (#5509). */
	converting?: Set<string>;
	/** The song on stage, whose TV may be streaming the old file: its stems wait for the next boot. */
	onStage?: () => string | null;
	/** A song's re-encode is over: screens re-read its refs, and a turn that waited for it starts. */
	settled?: () => void;
}

/** Test-only (#1490): with ENCORE_TEST_BROWSE_SYNC_HOLD set, the browse sync waits after its read until that file
 * appears in DATA_DIR, so a probe can land renames mid-pass on any runner. It lets go on its own after
 * BROWSE_SYNC_HOLD_MS, so a core that never gets the file still runs its later boot tasks. */
const BROWSE_SYNC_HOLD_MS = 60_000;
async function browseSyncTestHold(): Promise<void> {
	const name = process.env.ENCORE_TEST_BROWSE_SYNC_HOLD;
	if (!name) return;
	console.log('[core] browse index sync held for a test');
	const until = Date.now() + BROWSE_SYNC_HOLD_MS;
	while (!existsSync(join(dataDir(), name))) {
		if (Date.now() >= until) {
			console.warn(`[core] browse index sync hold timed out after ${BROWSE_SYNC_HOLD_MS / 1000} s, going on`);
			return;
		}
		await new Promise((r) => setTimeout(r, 20));
	}
}

/** The passes, in order. Each is ISOLATED: one throwing must not skip the rest, and its failure must be NAMED rather
 *  than folded into one catch that cannot say which pass died. */
export function bootPasses(deps: BootPassDeps): BootTask[] {
	const { mediaById, mediaRepo, jobs, playlists, store, loudness, queued, scanLocalLibrary } = deps;
	const isQueued = (id: string) => queued().some((e) => e.mediaId === id);
	return [
		{
			name: 'sidecar restore + backfill',
			run: async () => {
				// Both directions, which is what makes the volume portable: drop it on a new box, or delete the SQLite file, and the library comes back.
				const restored = await rebuildIndexFromMeta({
					hasMedia: (id) => mediaById.has(id),
					// The row only: the song came from its sidecar, and the browse sync below writes its canonicals and tags.
					upsert: (m) => {
						mediaById.set(m.id, m);
						mediaRepo.indexRow(m);
					}
				}).finally(deps.restored);
				if (restored > 0) console.log(`[core] restored ${restored} media from sidecars in meta/`);
				const written = await backfillSidecars(mediaRepo.all(), Date.now());
				if (written > 0) console.log(`[core] backfilled ${written} sidecars into meta/`);
				const swept = await sweepSidecarTemps(Date.now());
				if (swept > 0) console.log(`[core] removed ${swept} leftover sidecar temp files from meta/`);
			}
		},
		{
			name: 'browse index sync',
			run: async () => {
				// Its own pass because backfilling a sidecar does not go through upsert, so without it browse only sees songs touched since the process started.
				let indexed = 0;
				// One SQLite write per song, so a large library is synced in slices (#1297): 3,000 held the loop 12 s.
				const letIn = slicer();
				const snapshots = await readAllSidecars();
				await browseSyncTestHold();
				for (const snapshot of snapshots) {
					await letIn();
					// Read again in the song's write-queue turn, and apply before any other await: a rename made while
					// the pass yielded is then either read here or written after this (#1305 review).
					const sc = (await readSidecarInOrder(snapshot.id)) ?? snapshot;
					const canonical = canonicalsOf(sc);
					mediaRepo.setCanonical(sc.id, canonical);
					// The tag index too, as a sidecar write does: the restore above writes the row alone (#2614).
					if (sc.library.tags.length) mediaRepo.setTags(sc.id, 'tag', sc.library.tags);
					// The RUNTIME map too, not just the index: hydrate ran synchronously while this pass is async, so DB-only mirroring leaves in-memory Media without canonicals for the process's life. Patch ONLY these fields — a wholesale replace undoes an entry that flipped to processing since hydrate.
					const live = mediaById.get(sc.id);
					if (live) {
						if (canonical.artist) live.artistCanonical = canonical.artist;
						if (canonical.title) live.titleCanonical = canonical.title;
					}
					indexed++;
				}
				if (indexed > 0) console.log(`[core] browse index synced from ${indexed} sidecars`);
			}
		},
		{
			// Up for grabs picks from the catalog, which the two passes above have only now filled and titled: a pick made
			// earlier in boot was empty or showed raw titles, and is reused for a minute. Pick afresh and tell the room (#2636).
			name: 'up for grabs after the library',
			run: async () => deps.publish(deps.roomSync())
		},
		{
			name: 'guiding-track backfill',
			// Set ENCORE_VOCALS_BACKFILL=0 to skip.
			enabled: () => process.env.ENCORE_VOCALS_BACKFILL !== '0',
			run: async () => {
				// Pure filesystem work — nothing to queue, nothing competing with a live process. A silent stem is counted but deliberately NOT linked.
				const res = await backfillVocalsRefs(mediaById.values(), {
					resolve: (ref) => safeMediaPath(ref),
					exists: (abs) => existsSync(abs),
					measure: async (abs) => {
						const reading = await loudness(abs);
						if (!reading) return 'unknown'; // no ffmpeg — cannot judge, do not pretend to
						return isDigitalSilence(reading) ? 'silent' : 'audible';
					},
					link: (id, ref) => {
						// Runtime map AND the durable index: the first is what the player reads, the second survives a restart.
						const live = mediaById.get(id);
						if (!live) return;
						live.vocalsRef = ref;
						mediaRepo.upsert(live);
					}
				});
				if (res.linked > 0) console.log(`[core] guiding track: linked the vocals stem for ${res.linked} song(s)`);
				if (res.unmeasured > 0) {
					// Named separately from `linked`: trusted, not verified. Two causes an operator must tell apart — no ffmpeg on PATH, or a stripped build that cannot demux this format.
					console.log(
						`[core] guiding track: linked ${res.unmeasured} song(s) WITHOUT a loudness check —` +
							' no usable probe (ffmpeg missing, or a build with no AAC/FLAC demuxer).' +
							' Set FFMPEG_BIN to a full ffmpeg; until then a silent stem cannot be detected'
					);
				}
				if (res.silent > 0) {
					console.log(
						`[core] guiding track: ${res.silent} song(s) have a SILENT vocals stem — not linked, re-process to fix`
					);
				}
				if (res.missing > 0) {
					console.log(
						`[core] guiding track: ${res.missing} processed song(s) have no vocals stem on disk (re-process to add one)`
					);
				}
			}
		},
		{
			name: 'lyrics backfill',
			// Set ENCORE_LYRICS_BACKFILL=0 to skip (e.g. mid-party on a slow box).
			enabled: () => process.env.ENCORE_LYRICS_BACKFILL !== '0',
			run: async () => {
				// LOWEST priority, so a singer's live process always jumps the whole backfill queue; dedup on (mediaId, jobType) makes a restart idempotent.
				// Dedup hands back a `ready` align that already ran and found no word timing: nothing is queued for it,
				// so the song is neither marked queued (no job would settle it) nor counted (#4786).
				const need = needsLyricsBackfill(mediaById.values()).filter(
					(id) => jobs.enqueue(id, 'align', BACKFILL_PRIORITY, Date.now()).status !== 'ready'
				);
				for (const id of need) markLyricsQueued(id, mediaById);
				if (need.length > 0) {
					console.log(
						`[core] lyrics backfill: queued ${need.length} align job(s) for already-processed songs` +
							' (lowest priority; ENCORE_LYRICS_BACKFILL=0 to skip)'
					);
					deps.dispatch();
				}
			}
		},
		{
			name: 'recompress legacy stems',
			run: async () => {
				// In place, since the bytes are already here: no download and no Demucs run. Eviction is the wrong tool — it would drop those songs until re-processed.
				const targets = planRecompress(mediaRepo.all());
				if (targets.length === 0) return;
				// Through upsert, so the sidecar follows. Only a vocals ref that names the converted (deleted) file moves: a
				// guide linked elsewhere stays (#4781).
				const swap = (t: RecompressTarget) => {
					const live = mediaById.get(t.mediaId);
					if (!live) return;
					if (t.kind === 'instrumental' ? live.instrumentalRef === t.to : live.vocalsRef !== t.from) return;
					if (t.kind === 'instrumental') live.instrumentalRef = t.to;
					else live.vocalsRef = t.to;
					mediaRepo.upsert(live);
				};
				const rc = { converted: 0, bytesBefore: 0, bytesAfter: 0, skipped: 0, failed: 0 };
				const transcode = ffmpegTranscoder();
				// One song at a time, so its turn waits only for its own files, and its refs move before its old files go.
				for (const id of new Set(targets.map((t) => t.mediaId))) {
					const mine = targets.filter((t) => t.mediaId === id);
					if (deps.onStage?.() === id) {
						rc.skipped += mine.length;
						continue;
					}
					deps.converting?.add(id);
					try {
						const one = await recompressLegacyStems(mine, transcode, swap);
						for (const k of ['converted', 'bytesBefore', 'bytesAfter', 'skipped', 'failed'] as const) rc[k] += one[k];
						// A file an earlier run converted is only reported, so its ref moves here.
						for (const t of mine)
							if ((t.kind === 'instrumental' ? one.newRefs.get(id) : one.newVocalsRefs.get(id)?.to) === t.to) swap(t);
					} finally {
						deps.converting?.delete(id);
						deps.settled?.();
					}
				}
				// Always report: converting NOTHING and failing everything must not look like having nothing to do.
				console.log(
					`[core] recompress: ${rc.converted}/${targets.length} legacy stems converted, ` +
						`${(rc.bytesBefore / 1e6).toFixed(1)} MB → ${(rc.bytesAfter / 1e6).toFixed(1)} MB ` +
						`(reclaimed ${((rc.bytesBefore - rc.bytesAfter) / 1e6).toFixed(1)} MB)` +
						(rc.skipped ? `, ${rc.skipped} skipped` : '') +
						(rc.failed ? `, ${rc.failed} FAILED — ${transcodeDiagnostics.lastError || 'ffmpeg unavailable'}` : '')
				);
			}
		},
		{
			name: 'derived eviction',
			// Unset by default — a party box must not silently delete.
			enabled: () => retentionCapBytes() !== null,
			run: async () => {
				// `audio/` and `meta/` are never candidates.
				const cap = retentionCapBytes();
				if (cap === null) return;
				const ready = mediaRepo.listReady();
				// One listing of the fix documents for the whole pass: one per song was quadratic (#1279 review).
				const edits = await editRefsByMedia(store);
				// Counted in slices, so phones and the TV are answered while a large library is counted (#1297).
				const sizes = await derivedBytesOfAll(ready, store, edits);
				// The sidecar read waits behind a Keep still in the queue.
				const { candidates, kept, keptBytes } = await evictionCandidates(
					ready,
					sizes,
					playlists.lastAddedByOrigin(),
					readSidecarInOrder
				);
				// Never strip a process out from under a live or queued entry: the LIVE queue, read now, so a restart
				// mid-party keeps the playing song and a song queued since boot keeps its stems (#4086). Kept songs are
				// never evicted either.
				// A song with a Make it again (or an upgrade) still to run keeps its stems too: evicted, the remake's work is
				// thrown away on completion (#4029), and the host asked for it (#4786).
				// One select for the whole library: a lookup per song held the event loop on a big one (#5441).
				const protectedIds = new Set<string>([
					...queued().map((e) => e.mediaId),
					...kept,
					...jobs.mediaWithUnfinishedJob(REMAKES)
				]);
				const doomed = planEviction(candidates, cap, protectedIds);
				let freed = 0;
				let evicted = 0;
				// Read again after the Keep read's await, just before the synchronous eviction: a song queued meanwhile stays.
				const keptOrQueued = async (id: string) =>
					(await readSidecarInOrder(id))?.library.keep === true || isQueued(id);
				for (const id of doomed) {
					const live = mediaById.get(id);
					if (!live) continue;
					const bytes = await evictUnlessKept(
						live,
						{ jobs, upsert: (m) => mediaRepo.upsert(m), store, edits },
						keptOrQueued
					);
					if (bytes === null) continue; // kept or queued since the plan was made
					freed += bytes;
					evicted++;
					// `canceled` is the quiet exit: open phones settle the song to not made and re-read Library.
					deps.publish({ type: 'media:status', mediaId: id, status: 'canceled', pct: 0 });
				}
				if (evicted > 0) {
					console.log(
						`[core] retention: evicted derived artifacts for ${evicted} songs, freed ${(freed / 1e6).toFixed(1)} MB (cap ${(cap / 1e9).toFixed(1)} GB)`
					);
				}
				if (keptBytes > 0.9 * cap) {
					console.warn(
						`[core] retention: kept songs use ${(keptBytes / 1e9).toFixed(1)} of ${(cap / 1e9).toFixed(1)} GB; none of them is evicted` +
							(doomed.length ? `, so these unkept songs went instead: ${doomed.join(', ')}` : '')
					);
				}
			}
		},
		{ name: 'local library scan', run: scanLocalLibrary }
	];
}
