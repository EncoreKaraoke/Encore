// D-46 (A-13): the admin's storage page. What each part of the media volume uses, what Clear space would remove, and
// the clear itself. Clear reuses the retention pass's own eviction (`evictUnlessKept`): the made files of songs nobody
// used in CLEAR_AFTER_MS, never a kept song or one in the line, plus the thumbnail cache. A song's own original
// (`audio/` for a local file) and `meta/` are never touched; a fetched song's cached download goes with its made files,
// as eviction has always done, since its watch URL brings it back. See docs/SERVER.md#box-settings.
import { readdir, rm, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { Media, StorageInfo } from '../../contract';
import type { EncoreApp } from '../app';
import { space } from '../checks/facts';
import type { ChecksDeps } from '../checks/deps';

/** Re-arch D (#5430): what the storage page reads of the app; the room's free space reads the checks' own deps. */
type StorageApp = ChecksDeps & Pick<EncoreApp, 'jobs' | 'pendingDeletes' | 'playlists' | 'publish' | 'state'>;
import { librarySizes } from '../media/library-manage';
import { audioDir, derivedDir, mediaRoot, metaDir } from '../media/paths';
import {
	derivedBytesOfAll,
	editRefsByMedia,
	evictionCandidates,
	evictUnlessKept,
	retentionCapBytes
} from '../media/retention';
import { THUMB_DIR, thumbFileOf, thumbRef } from '../media/thumbs';

/** A-13: "Songs nobody sang in 90 days can go." */
export const CLEAR_AFTER_MS = 90 * 24 * 60 * 60 * 1000;
/** A clear whose `expectBytes` is further than this from the server's own figure is stale (someone sang meanwhile). */
const STALE_RATIO = 0.1;

const GB = 1e9;
const gb = (bytes: number) => Math.round((bytes / GB) * 10) / 10;

/** Every file under `dir`, with its size; `skip` leaves one subfolder out. A missing folder is empty. Async, so a large
 *  library never blocks playback or the sockets while the admin's page reads it (#2575). */
async function files(dir: string, skip?: string): Promise<{ path: string; bytes: number }[]> {
	let names: string[];
	try {
		names = await readdir(dir, { recursive: true, encoding: 'utf8' });
	} catch {
		return [];
	}
	const found = await Promise.all(
		names.map(async (name) => {
			const path = join(dir, name);
			if (skip && (path === skip || path.startsWith(`${skip}/`))) return null;
			try {
				const s = await stat(path);
				return s.isFile() ? { path, bytes: s.size } : null;
			} catch {
				return null;
			}
		})
	);
	return found.filter((f): f is { path: string; bytes: number } => f !== null);
}
const total = (fs: { bytes: number }[]) => fs.reduce((n, f) => n + f.bytes, 0);

/** What Clear space would remove now: the songs whose made files go, their bytes, and the thumbnails besides theirs. */
async function clearPlan(app: StorageApp) {
	const ready = app.media.listReady().filter((m) => !app.pendingDeletes.has(m.id));
	const edits = await editRefsByMedia(app.mediaStore);
	const sizes = await derivedBytesOfAll(ready, app.mediaStore, edits);
	const libraries = app.media.librariesById();
	const { candidates, kept } = evictionCandidates(ready, sizes, app.playlists.lastAddedByOrigin(), (id) =>
		libraries.get(id)
	);
	const inLine = new Set(app.state.entries.map((e) => e.mediaId));
	const cutoff = app.now() - CLEAR_AFTER_MS;
	const doomed = candidates.filter(
		(c) => c.derivedBytes > 0 && c.lastUsedAt < cutoff && !kept.has(c.mediaId) && !inLine.has(c.mediaId)
	);
	const songs = doomed.map((c) => ready.find((m) => m.id === c.mediaId)!).filter(Boolean);
	// A song's own cover is in its made files already; the rest of the cache is counted once, here.
	const theirs = new Set(
		songs.flatMap((m) => (m.thumbnail ? [thumbFileOf(thumbRef(m.thumbnail))] : [])).filter((p): p is string => !!p)
	);
	const thumbs = (await files(THUMB_DIR())).filter((f) => !theirs.has(f.path));
	const bytes = total(doomed.map((c) => ({ bytes: c.derivedBytes }))) + total(thumbs);
	return { songs, edits, thumbs, preview: { gb: gb(bytes), songs: songs.length, bytes } };
}

export async function storageOf(app: StorageApp): Promise<StorageInfo> {
	const cap = retentionCapBytes();
	const ready = app.media.listReady().filter((m) => !app.pendingDeletes.has(m.id));
	const libraries = app.media.librariesById();
	const used = (await librarySizes(ready, app.mediaStore, cap, (id) => libraries.get(id))).totalBytes;
	const disk = await statfs(mediaRoot());
	const diskFree = disk.bavail * disk.bsize;
	const room = await space(app);
	const plan = await clearPlan(app);
	const thumbDir = THUMB_DIR();
	const [thumbFiles, audioFiles, derivedFiles, metaFiles] = await Promise.all([
		files(thumbDir),
		files(audioDir()),
		files(derivedDir(), thumbDir),
		files(metaDir())
	]);
	const thumbsAll = total(thumbFiles);
	return {
		capGb: cap === null ? null : gb(cap),
		usedGb: gb(used),
		freeGb: gb(room?.freeBytes ?? diskFree),
		songsRoom: room?.songs ?? 0,
		diskFreeGb: gb(diskFree),
		// shortcut: no floor stops new songs being saved yet; A-13's low banner names one once the fetch path has it.
		stopGb: 0,
		low: app.checks.list().some((c) => c.id === 'space' && c.state !== 'ready'),
		parts: [
			{ id: 'audio', bytes: total(audioFiles), keep: true },
			{
				id: 'derived',
				bytes: total(derivedFiles),
				clearableGb: gb(plan.preview.bytes - total(plan.thumbs)),
				keep: false
			},
			{ id: 'meta', bytes: total(metaFiles), keep: true },
			{ id: 'thumbs', bytes: thumbsAll, clearableGb: gb(thumbsAll), keep: false }
		],
		clearPreview: plan.preview
	};
}

/** Clear space. `stale` (with fresh figures) when `expectBytes` is more than 10 % off the server's own. A song that is
 *  kept or joined the line since the plan, or a file that won't go, is skipped and counted. */
export async function clearStorage(
	app: StorageApp,
	expectBytes: number
): Promise<{ clearedBytes: number; skipped: number } | { stale: StorageInfo['clearPreview'] }> {
	const plan = await clearPlan(app);
	if (Math.abs(expectBytes - plan.preview.bytes) > STALE_RATIO * Math.max(plan.preview.bytes, 1))
		return { stale: plan.preview };
	let clearedBytes = 0;
	let skipped = 0;
	const queued = (id: string) => app.state.entries.some((e) => e.mediaId === id);
	// Read again just before each eviction, as the boot pass does (#4086): a song kept or queued meanwhile stays (#4524).
	const keptOrQueued = (id: string) => app.media.isKept(id) || queued(id);
	for (const planned of plan.songs) {
		const live: Media | undefined = app.mediaById.get(planned.id);
		if (!live || queued(live.id)) {
			skipped++;
			continue;
		}
		const bytes = await evictUnlessKept(
			live,
			{ jobs: app.jobs, upsert: (m) => app.media.upsert(m), store: app.mediaStore, edits: plan.edits },
			keptOrQueued
		);
		if (bytes === null) {
			skipped++;
			continue;
		}
		clearedBytes += bytes;
		// The retention pass's quiet exit: open phones settle the song to not made.
		app.publish({ type: 'media:status', mediaId: live.id, status: 'canceled', pct: 0 });
	}
	for (const f of plan.thumbs)
		try {
			await rm(f.path, { force: true });
			clearedBytes += f.bytes;
		} catch {
			skipped++;
		}
	return { clearedBytes, skipped };
}
