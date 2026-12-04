// D-46 (A-13): the admin's storage page. What each part of the media volume uses, what Clear space would remove, and
// the clear itself. Clear reuses the retention pass's own eviction (`evictUnlessKept`): the made files of songs nobody
// used in CLEAR_AFTER_MS, never a kept song or one in the line, plus the thumbnail cache. A song's own original
// (`audio/` for a local file) and `meta/` are never touched; a fetched song's cached download goes with its made files,
// as eviction has always done, since its watch URL brings it back. See docs/SERVER.md#box-settings.
import { readdirSync, rmSync, statSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import type { Media, StorageInfo } from '../../contract';
import type { EncoreApp } from '../app';
import { space } from '../checks/facts';
import { librarySizes } from '../media/library-manage';
import { audioDir, derivedDir, mediaRoot, metaDir } from '../media/paths';
import {
	derivedBytesOfAll,
	editRefsByMedia,
	evictionCandidates,
	evictUnlessKept,
	retentionCapBytes
} from '../media/retention';
import { readSidecarInOrder } from '../media/sidecar';
import { THUMB_DIR, thumbFileOf, thumbRef } from '../media/thumbs';

/** A-13: "Songs nobody sang in 90 days can go." */
export const CLEAR_AFTER_MS = 90 * 24 * 60 * 60 * 1000;
/** A clear whose `expectBytes` is further than this from the server's own figure is stale (someone sang meanwhile). */
const STALE_RATIO = 0.1;

const GB = 1e9;
const gb = (bytes: number) => Math.round((bytes / GB) * 10) / 10;

/** Every file under `dir`, with its size; `skip` leaves one subfolder out. A missing folder is empty. */
function files(dir: string, skip?: string): { path: string; bytes: number }[] {
	let names: string[];
	try {
		names = readdirSync(dir, { recursive: true, encoding: 'utf8' });
	} catch {
		return [];
	}
	return names.flatMap((name) => {
		const path = join(dir, name);
		if (skip && (path === skip || path.startsWith(`${skip}/`))) return [];
		try {
			const s = statSync(path);
			return s.isFile() ? [{ path, bytes: s.size }] : [];
		} catch {
			return [];
		}
	});
}
const total = (fs: { bytes: number }[]) => fs.reduce((n, f) => n + f.bytes, 0);

/** What Clear space would remove now: the songs whose made files go, their bytes, and the thumbnails besides theirs. */
async function clearPlan(app: EncoreApp) {
	const ready = app.media.listReady().filter((m) => !app.pendingDeletes.has(m.id));
	const edits = editRefsByMedia();
	const sizes = await derivedBytesOfAll(ready, edits);
	const { candidates, kept } = await evictionCandidates(
		ready,
		sizes,
		app.playlists.lastAddedByOrigin(),
		readSidecarInOrder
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
	const thumbs = files(THUMB_DIR()).filter((f) => !theirs.has(f.path));
	const bytes = total(doomed.map((c) => ({ bytes: c.derivedBytes }))) + total(thumbs);
	return { songs, edits, thumbs, preview: { gb: gb(bytes), songs: songs.length, bytes } };
}

export async function storageOf(app: EncoreApp): Promise<StorageInfo> {
	const cap = retentionCapBytes();
	const ready = app.media.listReady().filter((m) => !app.pendingDeletes.has(m.id));
	const used = (await librarySizes(ready, app.mediaStore, cap)).totalBytes;
	const disk = statfsSync(mediaRoot());
	const diskFree = disk.bavail * disk.bsize;
	const room = await space(app);
	const plan = await clearPlan(app);
	const thumbDir = THUMB_DIR();
	const thumbsAll = total(files(thumbDir));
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
			{ id: 'audio', gb: gb(total(files(audioDir()))), keep: true },
			{
				id: 'derived',
				gb: gb(total(files(derivedDir(), thumbDir))),
				clearableGb: gb(plan.preview.bytes - total(plan.thumbs)),
				keep: false
			},
			{ id: 'meta', gb: gb(total(files(metaDir()))), keep: true },
			{ id: 'thumbs', gb: gb(thumbsAll), clearableGb: gb(thumbsAll), keep: false }
		],
		clearPreview: plan.preview
	};
}

/** Clear space. `stale` (with fresh figures) when `expectBytes` is more than 10 % off the server's own. A song that is
 *  kept or joined the line since the plan, or a file that won't go, is skipped and counted. */
export async function clearStorage(
	app: EncoreApp,
	expectBytes: number
): Promise<{ clearedBytes: number; skipped: number } | { stale: StorageInfo['clearPreview'] }> {
	const plan = await clearPlan(app);
	if (Math.abs(expectBytes - plan.preview.bytes) > STALE_RATIO * Math.max(plan.preview.bytes, 1))
		return { stale: plan.preview };
	let clearedBytes = 0;
	let skipped = 0;
	for (const planned of plan.songs) {
		const live: Media | undefined = app.mediaById.get(planned.id);
		if (!live || app.state.entries.some((e) => e.mediaId === live.id)) {
			skipped++;
			continue;
		}
		const bytes = await evictUnlessKept(live, {
			jobs: app.jobs,
			upsert: (m) => app.media.upsert(m),
			edits: plan.edits
		});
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
			rmSync(f.path, { force: true });
			clearedBytes += f.bytes;
		} catch {
			skipped++;
		}
	return { clearedBytes, skipped };
}
