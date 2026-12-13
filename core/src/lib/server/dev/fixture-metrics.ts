// A-23 and A-24 (#2099), A-08's last 10 jobs and A-12's song: the fixture door's answer to the admin's metrics reads, on a core started with
// ENCORE_FIXTURE_JOBS=1 as well (the parity and probe cores). The prototype's job log (fixture-job-log.ts), moved to
// end at this box's now, goes through the real routes' own filter and maths, so the screens draw the prototype's
// numbers. Only the fixture door (fixture-route.ts, a fixture build's module alone) calls this, for its loopback
// traffic; each read still needs the admin's session, as the real route does. Every other request reads the box.
import type { Cookies } from '@sveltejs/kit';
import type { JobAttempt, MadeWith, Song } from '$lib/contract';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import {
	adminMetrics,
	attemptRow,
	failurePage,
	localDay,
	madeIn,
	type MetricsContext
} from '$lib/server/jobs/admin-metrics';
import { csvFileName, metricsContext, metricsFilter, type MetricsFilter } from '$lib/server/jobs/admin-metrics-request';
import { attemptsCsv } from '$lib/server/jobs/metrics';
import { lastFailure, songLog, type AskedBy } from '$lib/server/jobs/song-log';
import { getApp } from '$lib/server/app';
import { madeWithOf } from '$lib/server/media/admin-library';
import { libraryDetailOf } from '$lib/server/media/admin-library-app';
import { readSidecar } from '$lib/server/media/sidecar';
import type { Moment } from './fixture-registry';
import { adminMoment, LOG_NAMES, PROTO_NOW, protoJobLog, type FixtureAttempt } from './fixture-job-log';
import { fixtureSongs } from './fixture-library';

/** The core's opt-in: without it the fixture door leaves the metrics to the box's own job log. */
export const fixtureJobsOn = (): boolean => process.env.ENCORE_FIXTURE_JOBS === '1';

const DAY_MS = 86_400_000;
const SONG_PATH = /^\/api\/admin\/metrics\/songs\/([^/]+)$/;
/** A-08's last 10 jobs (`GET …/workers/{id}/jobs`): the same log, for the fixture box's workers. */
const WORKER_JOBS = /^\/api\/admin\/workers\/([^/]+)\/jobs$/;
const PATHS = new Set(['/api/admin/metrics', '/api/admin/metrics/failures', '/api/admin/metrics.csv']);

/** What the admin check reads: the hook's caller, and the cookies its refusal clears. */
type AdminEvent = { cookies: Cookies; locals: App.Locals; request?: Request };

const logs = new Map<Moment, FixtureAttempt[]>();
/** The log at `at`, its clocks moved by `shift` ms. */
function logAt(at: Moment, shift: number): FixtureAttempt[] {
	const moment = adminMoment(at);
	if (!logs.has(moment)) logs.set(moment, protoJobLog(moment));
	const move = (ms: number | null) => (ms === null ? null : ms + shift);
	return logs.get(moment)!.map((a) => ({
		...a,
		enqueuedAt: a.enqueuedAt + shift,
		assignedAt: move(a.assignedAt),
		startedAt: move(a.startedAt),
		finishedAt: move(a.finishedAt)
	}));
}

/** `AttemptLedger.finishedIn` over the log: sealed in the window, then the worker, job type and model, newest first. */
export function finishedIn(rows: JobAttempt[], f: MetricsFilter): JobAttempt[] {
	return rows
		.filter(
			(a) =>
				a.outcome !== null &&
				a.finishedAt !== null &&
				a.finishedAt >= f.fromMs &&
				a.finishedAt < f.toMs &&
				(!f.workerId || a.workerId === f.workerId) &&
				(!f.jobType || a.jobType === f.jobType) &&
				(!f.model || a.model === f.model || a.asrModel === f.model || a.aligner === f.model)
		)
		.sort((a, b) => b.finishedAt! - a.finishedAt!);
}

/** The answer to a metrics read at `at` and `now`, or null for any other path, which goes on to the real route. */
export function answerMetrics(at: Moment, url: URL, event: AdminEvent, now: number): Response | null {
	const song = SONG_PATH.exec(url.pathname)?.[1];
	const worker = WORKER_JOBS.exec(url.pathname)?.[1];
	if (!PATHS.has(url.pathname) && song === undefined && worker === undefined) return null;
	const refused = requireAdmin(event);
	if (refused) return refused;
	// The log ends at the prototype's now; here it ends at the box's, and its days are the prototype's days.
	const shift = now - PROTO_NOW;
	const rows = logAt(at, shift);
	const songs = fixtureSongs(adminMoment(at));
	const ctx: MetricsContext = {
		nameOf: (id) => LOG_NAMES[id] ?? id,
		titleOf: (id) => songs.find((s) => s.id === id)?.title ?? '',
		hidden: new Set(),
		dayOf: (ms) => localDay(ms - shift)
	};
	const askedBy: AskedBy = (jobId) => {
		const by = rows.find((a) => a.jobId === jobId)?.by;
		return by ? { singerId: by, name: LOG_NAMES[by] ?? by } : null;
	};
	if (worker !== undefined) {
		// The prototype's last 10 are the newest asked for (admin.js `vWorker` takes them by `enqueuedAt`), not the
		// newest finished, so a long job asked earlier sits below a quick one asked later.
		const all = finishedIn(rows, { fromMs: 0, toMs: Number.MAX_SAFE_INTEGER, workerId: worker }).sort(
			(a, b) => b.enqueuedAt - a.enqueuedAt
		);
		return apiOk({ items: all.slice(0, 10).map((a) => attemptRow(a, ctx)) });
	}
	if (song !== undefined) {
		// The prototype's ids are plain slugs, so the raw segment names one or none.
		const s = songs.find((x) => x.id === song);
		const log = songLog(
			{
				song: (id): Song | null =>
					s && s.id === id
						? {
								id,
								title: s.title,
								artist: s.artist,
								durationSec: s.durationSec,
								state: s.state,
								duet: s.duet,
								hasGuide: s.hasGuide,
								signColour: s.signColour
							}
						: null,
				attempts: (id) => rows.filter((a) => a.mediaId === id),
				sung: () => s?.sung ?? 0,
				askedBy,
				ctx
			},
			s?.id ?? ''
		);
		return log ? apiOk(log) : apiFail(404, 'not_found');
	}
	const filter = metricsFilter(url, now);
	if (typeof filter === 'string') return adminError(400, filter);
	const list = finishedIn(rows, filter);
	if (url.pathname === '/api/admin/metrics.csv')
		return new Response(attemptsCsv(list), {
			headers: {
				'content-type': 'text/csv; charset=utf-8',
				'content-disposition': `attachment; filename="${csvFileName(url, filter)}"`
			}
		});
	if (url.pathname === '/api/admin/metrics/failures') {
		const page = failurePage(list, url.searchParams.get('cursor'), ctx, (id) =>
			lastFailure(
				rows.filter((a) => a.mediaId === id),
				askedBy,
				ctx
			)
		);
		return page ? apiOk(page) : adminError(400, 'unknown cursor');
	}
	const p = new Date(PROTO_NOW);
	const midnight = new Date(p.getFullYear(), p.getMonth(), p.getDate()).getTime() + shift;
	// Every sealed row up to the window's end: adminMetrics and madeIn keep the runs of the processes they count.
	const upTo = (toMs: number) => finishedIn(rows, { fromMs: 0, toMs });
	const madeSince = (fromMs: number) => madeIn(finishedIn(rows, { fromMs, toMs: now + 1 }), upTo(now + 1));
	return apiOk(
		adminMetrics(
			list,
			upTo(filter.toMs),
			filter,
			{ today: madeSince(midnight), week: madeSince(now - 7 * DAY_MS), fresh: upTo(now + 1).length === 0 },
			ctx
		)
	);
}

/** A song's facts as the admin prototype has them at `at`: what made it, from the job log, and its Keep, from
 *  admin-data.js `library` (every fifth song is kept). */
export function protoSongFacts(at: Moment, mediaId: string): { madeWith: MadeWith | null; kept: boolean } {
	const tried = logAt(at, 0).filter((a) => a.mediaId === mediaId);
	return {
		madeWith: madeWithOf(tried, (w) => LOG_NAMES[w] ?? w),
		kept: fixtureSongs(adminMoment(at)).findIndex((s) => s.id === mediaId) % 5 === 0
	};
}

const LIBRARY_DETAIL = /^\/api\/admin\/library\/([^/]+)$/;
/** The prototype's online workers (admin.js `vSong`'s Using), in the real route's words, for a box with none. */
const PROTO_REMAKE = [
	{ id: 'default', label: 'Default profile' },
	{ id: 'best', label: 'Best available' },
	{ id: 'stage-gpu', label: "Stage GPU's own settings" },
	{ id: 'kitchen-laptop', label: "Kitchen laptop's own settings" }
];
/** A-12's `GET /api/admin/library/{id}`: the real route's answer with the prototype's facts above, Keep only until the
 *  box saves one, and the prototype's Using while the box has no worker online. A song the box hides or lacks goes on
 *  to the real route, which refuses it. */
export async function answerLibraryDetail(at: Moment, url: URL, event: AdminEvent): Promise<Response | null> {
	const id = LIBRARY_DETAIL.exec(url.pathname)?.[1];
	if (id === undefined) return null;
	const refused = requireAdmin(event);
	if (refused) return refused;
	const app = getApp();
	const m = app.mediaById.get(id);
	if (!m || app.pendingDeletes.has(id) || metricsContext(app).hidden.has(id)) return null;
	const detail = await libraryDetailOf(app, m, url.searchParams.get('lines') === 'all');
	const proto = protoSongFacts(at, id);
	const saved = (await readSidecar(id))?.library.keep;
	// The prototype's `?state=first` box has no worker: its page asks with that state, so the box's own rows stand.
	const ref = event.request?.headers.get('referer') ?? '';
	const page = URL.canParse(ref) ? new URL(ref) : url;
	const first = page.searchParams.getAll('state').some((s) => s.split(',').includes('first'));
	const remakeOptions = detail.remakeOptions.length > 1 || first ? detail.remakeOptions : PROTO_REMAKE;
	return apiOk({ ...detail, madeWith: proto.madeWith ?? detail.madeWith, kept: saved ?? proto.kept, remakeOptions });
}
