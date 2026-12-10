// The admin library's reads wired to the running app (D-46, A-11, A-12): the list's deps, and stored lyrics as JSON.
import type { LibraryDetail, Media, MediaStatus } from '../../contract';
import type { getApp } from '../app';
import { metricsContext } from '../jobs/admin-metrics-request';
import { pushHistory, type LyricsEditResult, type LyricsEditSnapshot } from '../jobs/lyrics-edit';
import { mediaStatusFor } from '../jobs/media-status';
import { songOf } from '../realtime/room-snapshot';
import { latestLyricsNote, madeWithOf, stateOf, type AdminLibraryDeps } from './admin-library';
import { DETAIL_LINES, candidatesOf, shownLines, sourceOf, type ReadRef } from './admin-lyrics';
import { songBytes } from './library-manage';
import { olderModelGroups } from './remake-bulk';
import { readSidecar, updateSidecar } from './sidecar';

type App = ReturnType<typeof getApp>;

export function adminLibraryDeps(app: App): AdminLibraryDeps {
	const openReports = new Map<string, number>();
	for (const r of app.lyricsReports.listOpen()) openReports.set(r.mediaId, (openReports.get(r.mediaId) ?? 0) + 1);
	const ctx = metricsContext(app);
	return {
		media: app.mediaById.values(),
		pending: (id) => app.pendingDeletes.has(id),
		hidden: ctx.hidden,
		asked: app.jobs.mediaWithChainJob(),
		outstanding: app.jobs.mediaWithOutstandingJob(),
		outstandingJob: (id) => app.jobs.findOutstandingForMedia(id),
		lastChainJob: (id) => app.jobs.lastChainJob(id),
		held: (job) => app.workerHub.held(job),
		attempts: (id) => app.attempts.byMedia(id),
		workerName: ctx.nameOf,
		openReports,
		kept: async (id) => (await readSidecar(id))?.library.keep === true,
		bytes: (m) => songBytes(m, app.mediaStore)
	};
}

/** A waiting surprise: no admin page names it (D-16), and no admin route acts on it, so none can tell it is there. */
export const waitingSurprise = (app: App, mediaId: string): boolean => metricsContext(app).hidden.has(mediaId);

/** The song an admin per-song route acts on: known, not waiting out a delete, not a waiting surprise (#5036). */
export function adminSong(app: App, mediaId: string): Media | undefined {
	const m = app.mediaById.get(mediaId);
	return m && !app.pendingDeletes.has(mediaId) && !waitingSurprise(app, mediaId) ? m : undefined;
}

const MB = 1024 * 1024;

/** `GET /api/admin/library/{mediaId}` (A-12). `allLines` lifts the 200-line cut. */
export async function libraryDetailOf(app: App, m: Media, allLines: boolean): Promise<LibraryDetail> {
	const d = adminLibraryDeps(app);
	const read = readJsonRef(app);
	const [bytes, kept, lines] = await Promise.all([d.bytes(m), d.kept(m.id), shownLines(m, read)]);
	const names = (id: string) => app.savedWorkers.get(id)?.name ?? id;
	return {
		song: songOf(m),
		state: stateOf(m, d),
		sizeMb: Math.round((bytes / MB) * 10) / 10,
		kept,
		madeWith: madeWithOf(d.attempts(m.id), d.workerName),
		sung: app.playLog.forMedia(m.id, Number.MAX_SAFE_INTEGER).length,
		lyrics: {
			source: sourceOf(m),
			candidates: candidatesOf(m),
			offsetMs: m.lyricsOffsetMs ?? 0,
			lineCount: lines.length,
			lines: allLines ? lines : lines.slice(0, DETAIL_LINES),
			rev: m.lyricsEditRev ?? 0,
			note: lines.length ? null : latestLyricsNote(d.attempts(m.id))
		},
		reports: app.lyricsReports.listOpen().filter((r) => r.mediaId === m.id),
		// shortcut: "Best available" doesn't name its model and worker yet; A-12's switch PR words it from the catalogue.
		remakeOptions: [
			{ id: 'default', label: 'Default profile' },
			...(app.workers.list().length ? [{ id: 'best', label: 'Best available' }] : []),
			...app.workers.list().map((w) => ({ id: w.workerId, label: `${names(w.workerId)}'s own settings` }))
		]
	};
}

/** Keep `replaced` for Undo. Call in the same tick as the change, after the media row is persisted. */
function keepReplaced(mediaId: string, replaced: LyricsEditSnapshot): Promise<unknown> {
	return updateSidecar(mediaId, (s) =>
		s
			? { ...s, artifacts: { ...s.artifacts, lyricsEditHistory: pushHistory(s.artifacts.lyricsEditHistory, replaced) } }
			: null
	);
}

/** After a save or an undo changed the words: persist, keep what was replaced for the next undo, start the re-time,
 *  tell every screen, and close the song's open reports (A-12, D-29). `fixed`: a Timing nudge alone fixes it too
 *  ("Words come in early", #4994). */
export async function settleLyrics(
	app: App,
	m: Media,
	words: LyricsEditResult | undefined,
	by: string,
	fixed = !!words
): Promise<void> {
	app.media.upsert(m);
	if (words?.replaced) await keepReplaced(m.id, words.replaced);
	if (words?.job) {
		app.workerHub.dispatch();
		app.publish({
			type: 'media:status',
			mediaId: m.id,
			status: mediaStatusFor(words.job, (words.job.stage as MediaStatus) ?? undefined),
			pct: words.job.progressPct
		});
	}
	if (fixed) app.lyricsReports.closeForMedia(m.id, 'fixed', by, app.now());
	// The TV reads lyricsRef and the nudge off its catalog, which a sync replaces.
	app.syncRoom?.();
}

/** The bulk remake's groups (D-46): older than the profile's upgrade model, which the remake then uses. */
export function bulkRemakeGroups(app: App) {
	const { upgradeEngine, upgradeModel } = app.settings.getProfile().stems;
	const workers = app.workers.list();
	return olderModelGroups(
		app.mediaById.values(),
		{ engine: upgradeEngine, model: upgradeModel },
		{
			pending: (id) => app.pendingDeletes.has(id),
			downloaded: (model) => workers.some((w) => w.catalogue?.stems.some((s) => s.id === model && s.downloaded))
		}
	);
}

/** A stored file as JSON, or null when it is gone or not JSON. */
export function readJsonRef(app: Pick<App, 'mediaStore'>): ReadRef {
	return async (ref) => {
		const body = await app.mediaStore.get(ref);
		return body ? new Response(body).json().catch(() => null) : null;
	};
}
