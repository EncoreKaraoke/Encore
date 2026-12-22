// ENC-API-090 (D-16, A-23): GET /api/admin/metrics and /api/admin/metrics/failures over a real attempt ledger.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { jobAttempts } from '$lib/server/db/schema';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { GET as metricsGET } from '$routes/api/admin/metrics/+server';
import { GET as failuresGET } from '$routes/api/admin/metrics/failures/+server';
import type { ApiOk, FailurePage, Metrics } from '$lib/contract';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-metrics';
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const MIN = 60_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

type Row = typeof jobAttempts.$inferInsert;
let seq = 0;
/** One sealed attempt, `ago` minutes before T0, that took `took` minutes of work on a `audioSec` song. */
function row(over: Partial<Row> & Pick<Row, 'processingId' | 'jobType' | 'workerId'>, ago: number, took = 1): Row {
	seq++;
	const finishedAt = T0 - ago * MIN;
	return {
		id: `a${String(seq).padStart(3, '0')}`,
		jobId: `j${seq}`,
		mediaId: `m-${over.processingId}`,
		attempt: 1,
		enqueuedAt: finishedAt - took * MIN - MIN,
		assignedAt: finishedAt - took * MIN - MIN / 2,
		startedAt: finishedAt - took * MIN,
		finishedAt,
		outcome: 'ready',
		audioSec: 200,
		...over
	};
}

function boot(rows: Row[]) {
	const db = seedRows(migratedDb(), { media: rows.map((r) => r.mediaId) });
	if (rows.length) db.insert(jobAttempts).values(rows).run();
	const hostKey = new HostKey(new KeySessions(db), KEY);
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		db,
		attempts: new AttemptLedger(db),
		savedWorkers: new SavedWorkers(db),
		mediaById: new Map(),
		media: { byId: () => undefined, all: () => [] },
		state: { entries: [] },
		workers: { list: () => [] },
		// Kai asked for job j-kai; every other job was the box's own.
		jobs: { byId: (id: string) => (id === 'j-kai' ? { singerId: 'kai' } : undefined) },
		singers: {
			bySessionToken: () => undefined,
			byId: (id: string) => (id === 'kai' ? { id, displayName: 'Kai' } : undefined)
		},
		hostKey,
		now: () => T0
	};
	return { get: (n: string) => (n === ADMIN_COOKIE ? hostKey.open(T0) : undefined), set() {} };
}

const guest = { get: () => undefined, set() {} };

function call(handler: typeof metricsGET, cookies: unknown, path: string) {
	const url = new URL(path, ORIGIN);
	return handler(routeEvent({ url, cookies, request: new Request(url) }) as never) as Promise<Response>;
}
async function data<T>(res: Response): Promise<T> {
	expect(res.status).toBe(200);
	return ((await res.json()) as ApiOk<T>).data;
}

/** p1 on the GPU box and p2 on the CPU box both reach ready; p3 fails out of memory on the CPU box. p2's align is
 *  from before the aligner column. */
const LEDGER = (): Row[] => [
	row(
		{ processingId: 'p1', jobType: 'stems', workerId: 'gpu1', device: 'cuda', engine: 'demucs', model: 'htdemucs' },
		30,
		1
	),
	row(
		{
			processingId: 'p1',
			jobType: 'align',
			workerId: 'gpu1',
			device: 'cuda',
			asrModel: 'small',
			aligner: 'HUBERT_ASR_LARGE'
		},
		28
	),
	row(
		{ processingId: 'p2', jobType: 'stems', workerId: 'cpu1', device: 'cpu', engine: 'demucs', model: 'htdemucs' },
		20,
		4
	),
	row({ processingId: 'p2', jobType: 'align', workerId: 'cpu1', device: 'cpu', asrModel: 'small', aligner: null }, 15),
	row(
		{
			processingId: 'p3',
			jobType: 'stems',
			workerId: 'cpu1',
			device: 'cpu',
			model: 'htdemucs',
			outcome: 'failed',
			error: 'CUDA out of memory'
		},
		10
	)
];

test('filtering by worker changes n and every breakdown to that worker’s rows', async () => {
	const cookies = boot(LEDGER());
	const all = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1'));
	expect(all.n).toBe(5);
	expect(all.byWorker.map((w) => w.workerId).sort()).toEqual(['cpu1', 'gpu1']);
	expect(all.byModel).toMatchObject([{ model: 'htdemucs', label: 'HT-Demucs', runs: 2 }]);
	expect(all.overview).toMatchObject({ okPct: 67, failedPct: 33 });
	expect(all.failuresByCause).toEqual([{ cause: 'out-of-memory', count: 1, newestError: 'CUDA out of memory' }]);
	expect(all.gpuVsCpu.gpu).toBeLessThan(all.gpuVsCpu.cpu);

	const gpu = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1&worker=gpu1'));
	expect(gpu.n).toBe(2);
	expect(gpu.byWorker).toMatchObject([{ workerId: 'gpu1', device: 'gpu', jobs: 2, failed: 0 }]);
	expect(gpu.byModel).toMatchObject([{ model: 'htdemucs', runs: 1, on: ['gpu1'] }]);
	expect(gpu.byAsr).toMatchObject([{ model: 'small', aligner: 'HUBERT_ASR_LARGE', runs: 1 }]);
	expect(gpu.overview).toMatchObject({ okPct: 100, failedPct: 0 });
	expect(gpu.failuresByCause).toEqual([]);
	expect(gpu.timeSplit.last8.map((s) => s.mediaId)).toEqual(['m-p1']);
	expect(gpu.gpuVsCpu.cpu).toBe(0);

	const cpu = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1&worker=cpu1'));
	expect(cpu.n).toBe(3);
	expect(cpu.byWorker).toMatchObject([{ workerId: 'cpu1', device: 'cpu', jobs: 3, failed: 1 }]);
	expect(cpu.overview).toMatchObject({ okPct: 50, failedPct: 50 });
	expect(cpu.failuresByCause).toHaveLength(1);
	expect(cpu.timeSplit.last8.map((s) => s.mediaId)).toEqual(['m-p2']);
});

test('rows from before the aligner column read null ("Not recorded"); other steps carry no aligner', async () => {
	const cookies = boot([
		...LEDGER(),
		row(
			{
				processingId: 'p4',
				jobType: 'align',
				workerId: 'cpu1',
				asrModel: 'small',
				aligner: null,
				outcome: 'failed',
				error: 'x'
			},
			5
		)
	]);
	const m = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1&worker=cpu1'));
	expect(m.byAsr).toMatchObject([{ model: 'small', aligner: null, runs: 1 }]);
	const page = await data<FailurePage>(await call(failuresGET, cookies, '/api/admin/metrics/failures?days=1'));
	const [align, stems] = page.items;
	expect(align).toMatchObject({ kind: 'align', jobType: 'align', aligner: null, outcome: 'failed', reason: 'other' });
	expect(stems).toMatchObject({ kind: 'stems', jobType: 'stems', reason: 'out-of-memory', device: 'cpu' });
	expect(stems).not.toHaveProperty('aligner');
	expect(page.next).toBeUndefined();
});

test("a song that gave up carries its newest try's fail facts on that try only, with the run's singer (A-23 §5)", async () => {
	const fail = (id: string, attempt: number, error: string, ago: number, jobId = `j-${id}`) =>
		row({ id, jobId, processingId: 'q', jobType: 'stems', workerId: 'cpu1', attempt, outcome: 'failed', error }, ago);
	const cookies = boot([
		fail('q1', 1, 'CUDA out of memory', 9, 'j-kai'),
		fail('q2', 2, 'stopped as hung: no progress for 600 s', 5),
		// Retried, then made: no sentence, it's ready now.
		row({ id: 'r1', processingId: 'r', jobType: 'stems', workerId: 'cpu1', outcome: 'abandoned', error: 'boom' }, 8),
		row({ processingId: 'r', jobType: 'stems', workerId: 'cpu1', attempt: 2 }, 4)
	]);
	const page = await data<FailurePage>(await call(failuresGET, cookies, '/api/admin/metrics/failures?days=1'));
	expect(page.items.map((r) => [r.id, r.failure])).toEqual([
		['q2', { job: 'stems', worker: 'cpu1', reason: 'hung', by: { singerId: 'kai', name: 'Kai' } }],
		['r1', undefined],
		['q1', undefined]
	]);
});

test('the trend has one row per local day in the range, with that day’s made, failed and median', async () => {
	const cookies = boot(LEDGER());
	const m = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=3'));
	expect(m.daily.length).toBeGreaterThanOrEqual(3);
	expect(m.daily.reduce((s, d) => s + d.made, 0)).toBe(2);
	expect(m.daily.reduce((s, d) => s + d.failed, 0)).toBe(1);
	expect(m.daily.filter((d) => d.made === 0).every((d) => d.p50ReadySec === null)).toBe(true);
	expect(m.tooFew).toBe(true);
	expect(m.overview.madeWeek).toBe(2);
});

test('#4906: "Show all {n}", the Failed count and the trend count the Failures list rows: no cancel, no surprise', async () => {
	const cookies = boot([
		row({ processingId: 'f1', jobType: 'stems', workerId: 'cpu1', outcome: 'failed', error: 'boom' }, 9),
		row({ processingId: 'f2', jobType: 'stems', workerId: 'cpu1', outcome: 'abandoned', error: 'hung' }, 8),
		// A cancel is not a failure, and a waiting surprise's rows are never shown.
		row({ processingId: 'c', jobType: 'stems', workerId: 'cpu1', outcome: 'canceled' }, 7),
		row({ processingId: 's', jobType: 'stems', workerId: 'cpu1', outcome: 'failed', error: 'boom' }, 6)
	]);
	const app = (globalThis as unknown as Record<PropertyKey, { state: { entries: unknown[] } }>)[APP_KEY]!;
	app.state.entries = [
		{ id: 't-s', mediaId: 'm-s', singerId: 's-theo', status: 'queued', addedAt: T0, rotationSeq: 0, surprise: true }
	];
	const m = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1'));
	const page = await data<FailurePage>(await call(failuresGET, cookies, '/api/admin/metrics/failures?days=1'));
	expect(page.items.map((r) => r.mediaId)).toEqual(['m-f2', 'm-f1']);
	expect(m.overview.failedAttempts).toBe(page.items.length);
	expect(m.daily.reduce((s, d) => s + d.failed, 0)).toBe(page.items.length);
});

test('#4782: a song whose stems sealed before the window, and made inside it, counts as made, not failed', async () => {
	// Stems sealed 2 minutes before the 1-day window, so before local midnight too; its align sealed at now.
	const cookies = boot([
		row({ processingId: 's', jobType: 'stems', workerId: 'cpu1', model: 'htdemucs' }, 1442),
		row({ processingId: 's', jobType: 'align', workerId: 'cpu1', asrModel: 'small' }, 0)
	]);
	const m = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1'));
	expect(m.n).toBe(1);
	expect(m.overview).toMatchObject({ made: 1, songs: 1, okPct: 100, failedPct: 0, madeToday: 1, madeWeek: 1 });
	// It began before the window, so it gives no pick-to-ready time (SERVER.md, Processing metrics).
	expect(m.overview.p50ReadySec).toBe(0);
	expect(m.daily.reduce((s, d) => s + d.made, 0)).toBe(1);
});

test('#5201: the overview counts songs, not runs: one still being made, or Ready after a re-make, is not failed', async () => {
	const cookies = boot([
		// a: made, then its lyrics re-made alone (a second process with only an align).
		row({ processingId: 'a1', mediaId: 'm-a', jobType: 'stems', workerId: 'cpu1' }, 40),
		row({ processingId: 'a1', mediaId: 'm-a', jobType: 'align', workerId: 'cpu1' }, 38),
		row({ processingId: 'a2', mediaId: 'm-a', jobType: 'align', workerId: 'cpu1' }, 5),
		// b: its worker went mid-split; a new run made it.
		row({ processingId: 'b1', mediaId: 'm-b', jobType: 'stems', workerId: 'cpu1', outcome: 'abandoned' }, 30),
		row({ processingId: 'b2', mediaId: 'm-b', jobType: 'stems', workerId: 'cpu1' }, 20),
		row({ processingId: 'b2', mediaId: 'm-b', jobType: 'align', workerId: 'cpu1' }, 18),
		// c: still being made, its download done and its split running.
		row({ processingId: 'c1', mediaId: 'm-c', jobType: 'fetch', workerId: 'cpu1' }, 1),
		// d: failed out.
		row({ processingId: 'd1', mediaId: 'm-d', jobType: 'stems', workerId: 'cpu1', outcome: 'failed', error: 'x' }, 2)
	]);
	const m = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1'));
	// On main: 5 runs ended, 2 reached, so 40% with a song being made and a Ready one counted as not ready.
	expect(m.overview).toMatchObject({ made: 2, songs: 3, okPct: 67, failedPct: 33 });
});

test('#4862: fresh is a box with no job log at all, not a quiet range on one with history', async () => {
	const empty = await data<Metrics>(await call(metricsGET, boot([]), '/api/admin/metrics?days=1'));
	expect(empty).toMatchObject({ n: 0, fresh: true });
	// Made a song two days ago: Today holds nothing, and is "No jobs match", not "No songs made yet".
	const cookies = boot([row({ processingId: 'y', jobType: 'stems', workerId: 'cpu1' }, 2 * 1440)]);
	const quiet = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1'));
	expect(quiet).toMatchObject({ n: 0, fresh: false });
	const week = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=7'));
	expect(week).toMatchObject({ n: 1, fresh: false });
});

test('#4782: a job-type filter narrows the rows, not the songs’ outcomes', async () => {
	const cookies = boot(LEDGER());
	const stems = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1&jobType=stems'));
	expect(stems.n).toBe(3);
	expect(stems.overview).toMatchObject({ made: 2, songs: 3, okPct: 67 });
	expect(stems.timeSplit.last8.map((s) => s.mediaId)).toEqual(['m-p2', 'm-p1']);
	const align = await data<Metrics>(await call(metricsGET, cookies, '/api/admin/metrics?days=1&jobType=align'));
	expect(align.overview).toMatchObject({ made: 2, songs: 2, okPct: 100 });
});

test('the failure list pages 50 at a time behind an opaque cursor', async () => {
	const rows = Array.from({ length: 53 }, (_, i) =>
		row(
			{
				processingId: `f${i}`,
				jobType: 'stems',
				workerId: 'cpu1',
				outcome: i % 2 ? 'failed' : 'abandoned',
				error: 'boom'
			},
			i + 1
		)
	);
	const cookies = boot(rows);
	const first = await data<FailurePage>(await call(failuresGET, cookies, '/api/admin/metrics/failures?days=1'));
	expect(first.items).toHaveLength(50);
	expect(first.items[0]).toMatchObject({ outcome: 'retried', mediaId: 'm-f0' });
	const second = await data<FailurePage>(
		await call(failuresGET, cookies, `/api/admin/metrics/failures?days=1&cursor=${first.next}`)
	);
	expect(second.items.map((r) => r.mediaId)).toEqual(['m-f50', 'm-f51', 'm-f52']);
	expect(second.next).toBeUndefined();
	expect((await call(failuresGET, cookies, '/api/admin/metrics/failures?cursor=nonsense')).status).toBe(400);
});

test('a bad filter is a 400', async () => {
	const cookies = boot([]);
	for (const q of ['jobType=video', 'from=2026-12-04', 'from=2026-12-05&to=2026-12-04', `worker=${'w'.repeat(129)}`])
		expect((await call(metricsGET, cookies, `/api/admin/metrics?${q}`)).status, q).toBe(400);
	const range = await data<Metrics>(
		await call(metricsGET, cookies, '/api/admin/metrics?from=2026-12-01&to=2026-12-03')
	);
	expect(range.range).toEqual({ from: '2026-12-01', to: '2026-12-03' });
	expect(range.daily.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
	expect(range).toMatchObject({ n: 0, tooFew: true, byWorker: [], failuresByCause: [] });
});

test('guests get no metrics at all', async () => {
	boot(LEDGER());
	expect((await call(metricsGET, guest, '/api/admin/metrics')).status).toBe(401);
	expect((await call(failuresGET, guest, '/api/admin/metrics/failures')).status).toBe(401);
});
