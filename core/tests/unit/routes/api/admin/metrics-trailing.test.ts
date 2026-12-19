// ENC-API-091 (D-16, A-23, A-24): the metrics' trailing routes. The CSV is the filtered attempts, so its row count is
// the metrics' `n`, with a formula-looking cell escaped; the queue; one song's log, 404 for a song that isn't there.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import { GET as metricsRoute } from '$routes/api/admin/metrics/+server';
import { GET as csvRoute } from '$routes/api/admin/metrics.csv/+server';
import { GET as failuresRoute } from '$routes/api/admin/metrics/failures/+server';
import { GET as queueRoute } from '$routes/api/admin/metrics/queue/+server';
import { GET as songRoute } from '$routes/api/admin/metrics/songs/[mediaId]/+server';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 4, 12);
const KEY = 'admin-key';

const song = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: `r-${id}`,
	title: `Song ${id}`,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

function install() {
	const db = migratedDb();
	const attempts = new AttemptLedger(db);
	let n = 0;
	/** One finished attempt `daysAgo` back, failed with `error` when one is given. */
	const finish = (mediaId: string, daysAgo: number, error?: string) => {
		const at = NOW - daysAgo * DAY;
		seedRows(db, { media: [mediaId] });
		const job = { id: `job-${++n}`, mediaId, processingId: `p-${n}`, jobType: 'stems' as const };
		attempts.open(job, at - 60_000);
		attempts.assigned(job.id, 'w1', {}, at - 50_000);
		attempts.started(job.id, at - 40_000);
		attempts.closed(job.id, error ? 'failed' : 'ready', at, error ?? null);
		return job.id;
	};
	const app = {
		now: () => NOW,
		attempts,
		hostKey: { isHost: (t?: string | null) => t === KEY },
		people: { byDevice: () => null },
		savedWorkers: { get: () => ({ name: 'Den PC' }) },
		mediaById: new Map([['m1', song('m1')]]),
		media: { byId: () => null },
		state: { entries: [] },
		playLog: { forMedia: (id: string) => (id === 'm1' ? [{ at: NOW, entryId: 'e1' }] : []) },
		jobs: { byId: () => ({ singerId: 's-theo' }), listByStatus: () => [] },
		singers: { byId: () => ({ id: 's-theo', displayName: 'Theo' }) },
		workerHub: { workers: () => [], held: () => false }
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, finish };
}
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

const cookies = (admin: boolean) => ({ get: (k: string) => (admin && k === 'encore_admin' ? KEY : undefined) });
const event = (path: string, admin = true, params: Record<string, string> = {}) =>
	routeEvent({ url: new URL(`http://127.0.0.1${path}`), cookies: cookies(admin), params }) as never;

test('ENC-API-091 AC1, AC2: the CSV has one row per filtered attempt, the metrics’ `n`, and a cell starting with = is escaped', async () => {
	const { finish } = install();
	finish('m1', 1);
	finish('m1', 2, '=HYPERLINK("http://x","y")');
	finish('m1', 3, '@SUM(1)');
	finish('m1', 40); // outside the 7 days
	const metrics = (await (await metricsRoute(event('/api/admin/metrics?days=7'))).json()) as { data: { n: number } };
	const res = await csvRoute(event('/api/admin/metrics.csv?days=7'));
	expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
	// A-23 §6's name, the one the page gives its download (`csvName`), so the URL opened directly names it alike (#4906).
	expect(res.headers.get('content-disposition')).toBe('attachment; filename="encore-attempts-7d.csv"');
	const narrow = await csvRoute(event('/api/admin/metrics.csv?days=1&worker=stage-gpu&jobType=align'));
	expect(narrow.headers.get('content-disposition')).toBe(
		'attachment; filename="encore-attempts-1d-stage-gpu-align.csv"'
	);
	const lines = (await res.text()).split('\r\n').filter(Boolean);
	expect(lines.length - 1).toBe(metrics.data.n);
	expect(metrics.data.n).toBe(3);
	const csv = lines.join('\n');
	expect(csv).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
	expect(csv).toContain(`'@SUM(1)`);
	expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
	// The same filters: a narrower window is fewer rows, a bad one is a 400.
	expect(
		(await (await csvRoute(event('/api/admin/metrics.csv?days=1'))).text()).split('\r\n').filter(Boolean)
	).toHaveLength(2);
	expect((await csvRoute(event('/api/admin/metrics.csv?from=2026-12-04'))).status).toBe(400);
	expect((await csvRoute(event('/api/admin/metrics.csv?jobType=nope'))).status).toBe(400);
});

test('the song log: newest attempt first, sung count, and the failure A-24 names; 404 for a song not there', async () => {
	const { finish } = install();
	finish('m1', 2);
	const failedJob = finish('m1', 1, 'CUDA out of memory');
	const res = await songRoute(event('/api/admin/metrics/songs/m1', true, { mediaId: 'm1' }));
	const body = (await res.json()) as {
		data: { media: { id: string }; sung: number; attempts: { jobId: string }[]; failure?: Record<string, unknown> };
	};
	expect(body.data.media.id).toBe('m1');
	expect(body.data.sung).toBe(1);
	expect(body.data.attempts[0]?.jobId).toBe(failedJob);
	expect(body.data.failure).toMatchObject({ job: 'stems', worker: 'Den PC', by: { singerId: 's-theo', name: 'Theo' } });
	const gone = await songRoute(event('/api/admin/metrics/songs/nope', true, { mediaId: 'nope' }));
	expect([gone.status, ((await gone.json()) as { code: string }).code]).toEqual([404, 'not_found']);
});

test('the song log is 404 for a waiting surprise, the same as a song not there, and back once it is no secret', async () => {
	const { app, finish } = install();
	finish('m1', 1);
	const turn = { id: 't-s', mediaId: 'm1', singerId: 's-theo', status: 'queued', addedAt: NOW, rotationSeq: 0 };
	const log = () => songRoute(event('/api/admin/metrics/songs/m1', true, { mediaId: 'm1' }));
	// Theo's surprise is waiting: the metrics never name it, so its log is not found, word for word.
	app.state.entries = [{ ...turn, surprise: true }] as never;
	const hidden = await log();
	expect([hidden.status, await hidden.json()]).toEqual([404, { ok: false, code: 'not_found', retryable: false }]);
	// Someone else's open turn names the same song, so it is no secret.
	app.state.entries = [
		{ ...turn, surprise: true },
		{ ...turn, id: 't-open', singerId: 's-ana' }
	] as never;
	expect((await log()).status).toBe(200);
	// The surprise is on stage (no longer waiting): the log is back.
	app.state.entries = [{ ...turn, surprise: true, status: 'playing' }] as never;
	expect((await log()).status).toBe(200);
});

test('the failures list drops a waiting surprise’s rows, so neither its title nor who asked is named', async () => {
	const { app, finish } = install();
	app.mediaById.set('m2', song('m2'));
	finish('m1', 1, 'CUDA out of memory');
	finish('m2', 1, 'boom');
	const turn = { id: 't-s', mediaId: 'm1', singerId: 's-theo', status: 'queued', addedAt: NOW, rotationSeq: 0 };
	const fails = async () =>
		(
			(await (await failuresRoute(event('/api/admin/metrics/failures?days=7'))).json()) as {
				data: { items: { mediaId: string; failure?: unknown }[] };
			}
		).data.items;
	expect((await fails()).map((r) => r.mediaId).sort()).toEqual(['m1', 'm2']);
	app.state.entries = [{ ...turn, surprise: true }] as never;
	const hidden = await fails();
	expect(hidden.map((r) => r.mediaId)).toEqual(['m2']);
	expect(JSON.stringify(hidden)).not.toContain('Song m1');
	// On stage it is no secret: its row is back, with the failure.
	app.state.entries = [{ ...turn, surprise: true, status: 'playing' }] as never;
	expect((await fails()).find((r) => r.mediaId === 'm1')?.failure).toBeDefined();
});

test('every route is the admin’s only: 401 without a session', async () => {
	install();
	expect((await csvRoute(event('/api/admin/metrics.csv', false))).status).toBe(401);
	expect((await queueRoute(event('/api/admin/metrics/queue', false))).status).toBe(401);
	expect((await songRoute(event('/api/admin/metrics/songs/m1', false, { mediaId: 'm1' }))).status).toBe(401);
	const q = (await (await queueRoute(event('/api/admin/metrics/queue'))).json()) as { data: unknown };
	expect(q.data).toEqual({ running: [], waiting: [] });
});
