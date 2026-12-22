// A-23 and A-24's fixture job log (#2099): the port draws the prototype's own rows, the fixture door answers the admin's
// metrics reads from it only when asked to and only for the admin, and its numbers are the real route's (A-23-AT-02).
import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import type { RequestEvent } from '@sveltejs/kit';
import { at } from '$test';
import type { ApiOk, FailurePage, Metrics, SongLog } from '$lib/contract';
import { attemptsCsv } from '$lib/server/jobs/metrics';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { jobAttempts } from '$lib/server/db/schema';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { GET as metricsGET } from '$routes/api/admin/metrics/+server';
import { LOG_NAMES, PROTO_NOW, protoJobLog } from '$lib/server/dev/fixture-job-log';
import { answerMetrics, protoSongFacts } from '$lib/server/dev/fixture-metrics';
import { handleFixture } from '$lib/server/dev/fixture-route';
import { routeEvent } from '../http/route-event';

const SHARED = at('tests/parity/design/prototypes/app/shared');
const NIGHT = ['doors', 'arrive', 'theo', 'jo', 'duet', 'late', 'finale'] as const;
const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-fixture-log';
// Whole days after the prototype's clock (a local time): the door counts days on that clock and the real route on
// this one, so any other gap moves a midnight between them in some zone (A-23-AT-02 failed at UTC+3 to +5).
const NOW = PROTO_NOW + 3 * 86_400_000;

interface ProtoAttempt {
	stages: unknown;
	[k: string]: unknown;
}
/** The prototype's job log at `moment`, as its admin page builds it. */
function prototypeLog(moment: string): ProtoAttempt[] {
	const sandbox = { window: {} as { ENC_ADMIN?: { attempts: ProtoAttempt[] } }, location: { search: `?at=${moment}` } };
	for (const f of ['party.js', 'admin-data.js']) runInNewContext(readFileSync(join(SHARED, f), 'utf8'), sandbox);
	return sandbox.window.ENC_ADMIN!.attempts;
}

const env = { fixtures: process.env.ENCORE_FIXTURES, jobs: process.env.ENCORE_FIXTURE_JOBS };
afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	for (const [k, v] of [
		['ENCORE_FIXTURES', env.fixtures],
		['ENCORE_FIXTURE_JOBS', env.jobs]
	] as const)
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
});

/** A box whose ledger holds `rows`; its admin's cookies. */
function boot(rows: (typeof jobAttempts.$inferInsert)[] = []) {
	const db = seedRows(migratedDb(), { media: [...new Set(rows.map((r) => r.mediaId))] });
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
		singers: { bySessionToken: () => undefined },
		hostKey,
		now: () => NOW
	};
	const cookies = { get: (n: string) => (n === ADMIN_COOKIE ? hostKey.open(NOW) : undefined), set() {} };
	return routeEvent({ cookies }) as never;
}
const nobody = { get: (_: string): string | undefined => undefined, set() {} };
const guest = routeEvent({ cookies: nobody }) as never;
/** The cookies of an event `boot` or `guest` made. */
const jarOf = (event: never) => (event as { cookies: typeof nobody }).cookies;
const url = (path: string) => new URL(`http://127.0.0.1:5173${path}`);
async function data<T>(res: Response | null): Promise<T> {
	expect(res?.status).toBe(200);
	return ((await res!.json()) as ApiOk<T>).data;
}

describe('the port', () => {
	for (const moment of NIGHT)
		test(`at ${moment} it draws the prototype's rows`, () => {
			const want = prototypeLog(moment).map((a) => ({ ...a, stages: JSON.stringify(a.stages) }));
			const keys = Object.keys(want[0]!);
			const got = protoJobLog(moment).map((a) =>
				Object.fromEntries(Object.entries(a).filter(([k]) => keys.includes(k)))
			);
			expect(got).toEqual(want);
		});
});

describe('the answer', () => {
	test('only the admin reads it, and only the metrics paths', async () => {
		const admin = boot();
		expect(answerMetrics('theo', url('/api/admin/metrics?days=7'), guest, NOW)!.status).toBe(401);
		expect(answerMetrics('theo', url('/api/admin/metrics/songs/bohemian'), guest, NOW)!.status).toBe(401);
		expect(answerMetrics('theo', url('/api/admin/metrics/queue'), admin, NOW)).toBeNull();
		expect(answerMetrics('theo', url('/api/admin/metricsx'), admin, NOW)).toBeNull();
		expect(answerMetrics('theo', url('/api/admin/metrics?days=x&jobType=nope'), admin, NOW)!.status).toBe(400);
	});

	test('7 days hold the prototype week; Stage GPU its share; the CSV the same rows with its columns', async () => {
		const admin = boot();
		const week = prototypeLog('theo').filter((a) => (a.finishedAt as number) >= PROTO_NOW - 7 * 86_400_000);
		const gpu = week.filter((a) => a.workerId === 'stage-gpu');
		expect((await data<Metrics>(answerMetrics('theo', url('/api/admin/metrics?days=7'), admin, NOW))).n).toBe(
			week.length
		);
		const q = '/api/admin/metrics.csv?days=7&worker=stage-gpu';
		const csv = (await answerMetrics('theo', url(q), admin, NOW)!.text()).trim().split('\r\n');
		expect(csv[0]).toBe(attemptsCsv([]).trim());
		expect(csv.length - 1).toBe(gpu.length);
		const fails = await data<FailurePage>(answerMetrics('theo', url('/api/admin/metrics/failures?days=7'), admin, NOW));
		expect(fails.items.length).toBe(week.filter((a) => a.outcome !== 'ready').length);
	});

	test("A-08's last 10 jobs: the prototype's newest asked for, only the admin's, none for a worker with no rows", async () => {
		const admin = boot();
		const jobs = async (id: string) =>
			(
				await data<{ items: { id: string; workerId: string | null }[] }>(
					answerMetrics('theo', url(`/api/admin/workers/${id}/jobs?limit=10`), admin, NOW)
				)
			).items;
		const kitchen = await jobs('kitchen-laptop');
		expect(kitchen.every((a) => a.workerId === 'kitchen-laptop')).toBe(true);
		// admin.js `vWorker`: the worker's attempts in asked-for order, the last 10, newest first.
		const proto = protoJobLog('theo').filter((a) => a.workerId === 'kitchen-laptop');
		expect(kitchen.map((a) => a.id)).toEqual(
			proto
				.slice(-10)
				.reverse()
				.map((a) => a.id)
		);
		expect(await jobs('gone')).toEqual([]);
		expect(answerMetrics('theo', url('/api/admin/workers/kitchen-laptop/jobs'), guest, NOW)!.status).toBe(401);
	});

	test("A-23-AT-05's states: Old mini's week is too few songs to trust; a worker with no rows matches nothing", async () => {
		const admin = boot();
		const at = async (q: string) => data<Metrics>(answerMetrics('theo', url(`/api/admin/metrics?${q}`), admin, NOW));
		// A song counts by its whole run (#4782), so Stage GPU's day, its songs' other steps on the laptop, is 10 songs
		// made of 11: once each however many runs it took (#5201).
		expect(await at('days=1&worker=stage-gpu')).toMatchObject({
			n: 25,
			tooFew: false,
			overview: { made: 10, songs: 11 }
		});
		expect(await at('days=7&worker=old-mini')).toMatchObject({ n: 4, tooFew: true });
		expect(await at('days=7&worker=stage-gpu')).toMatchObject({ n: 76, tooFew: false });
		expect((await at('days=7&worker=gone')).n).toBe(0);
	});

	test("A-23's card counts songs in all three: Made today, This week and In this range agree, as does the spark", async () => {
		const admin = boot();
		const at = async (q: string) => data<Metrics>(answerMetrics('theo', url(`/api/admin/metrics?${q}`), admin, NOW));
		const day = await at('days=1');
		const week = await at('days=7');
		expect(day.overview.madeToday).toBe(day.overview.made);
		expect(week.overview.madeWeek).toBe(week.overview.made);
		// The song two runs made, both today, is one on its day as in the range.
		expect(day.daily.reduce((n, d) => n + d.made, 0)).toBe(day.overview.made);
	});

	test("A-24: Bohemian's log ends on the out-of-memory try, then two hung ones; Kai's at late names Kai", async () => {
		const admin = boot();
		const bo = await data<SongLog>(answerMetrics('theo', url('/api/admin/metrics/songs/bohemian'), admin, NOW));
		const stems = bo.attempts.filter((a) => a.jobType === 'stems').map((a) => [a.attempt, a.workerName, a.reason]);
		expect(stems.slice(0, 3).reverse()).toEqual([
			[1, 'Stage GPU', 'out-of-memory'],
			[2, 'Kitchen laptop', 'hung'],
			[3, 'Kitchen laptop', 'hung']
		]);
		// The line names the last failed try, where the admin has to look (#3872), as A-06 does.
		expect(bo.failure).toEqual({ job: 'stems', worker: 'Kitchen laptop', reason: 'hung' });
		const kai = await data<SongLog>(answerMetrics('late', url('/api/admin/metrics/songs/livin-prayer'), admin, NOW));
		expect(kai.failure).toEqual({
			job: 'stems',
			worker: 'Kitchen laptop',
			reason: 'hung',
			by: { singerId: 'kai', name: 'Kai' }
		});
		expect(answerMetrics('theo', url('/api/admin/metrics/songs/nope'), admin, NOW)!.status).toBe(404);
		// A-23 §5: the failures list carries the same facts, on Bohemian's newest try alone.
		const fails = await data<FailurePage>(answerMetrics('theo', url('/api/admin/metrics/failures?days=7'), admin, NOW));
		const marked = fails.items.filter((r) => r.mediaId === 'bohemian' && r.failure);
		expect(marked.map((r) => [r.attempt, r.failure])).toEqual([[3, bo.failure]]);
	});

	test('A-23-AT-02: its numbers are the real route’s over the same rows in a real ledger', async () => {
		const shift = NOW - PROTO_NOW;
		const rows = protoJobLog('theo').map(({ by: _, ...a }) => ({
			...a,
			enqueuedAt: a.enqueuedAt + shift,
			assignedAt: a.assignedAt! + shift,
			startedAt: a.startedAt! + shift,
			finishedAt: a.finishedAt! + shift
		}));
		const admin = boot(rows);
		for (const q of ['?days=7', '?days=30', '?days=7&worker=stage-gpu', '?days=30&model=htdemucs&jobType=stems']) {
			const door = await data<Metrics>(answerMetrics('theo', url(`/api/admin/metrics${q}`), admin, NOW));
			const u = url(`/api/admin/metrics${q}`);
			const real = await data<Metrics>(
				await (metricsGET(
					routeEvent({ url: u, cookies: jarOf(admin), request: new Request(u) }) as never
				) as Promise<Response>)
			);
			// Names and days are the prototype's on the door (its workers, its clock); everything counted is the same.
			const strip = (m: Metrics) => ({
				...m,
				range: null,
				daily: m.daily.map((d) => d.made),
				overview: { ...m.overview, madeToday: null },
				timeSplit: { ...m.timeSplit, last8: m.timeSplit.last8.map((s) => s.mediaId) },
				byWorker: m.byWorker.map((w) => ({ ...w, name: null })),
				byModel: m.byModel.map((x) => ({ ...x, on: null })),
				byAsr: m.byAsr.map((x) => ({ ...x, on: null }))
			});
			expect(strip(door)).toEqual(strip(real));
		}
	});
});

describe('the door', () => {
	const event = (path: string, from = '127.0.0.1') =>
		routeEvent({
			url: url(path),
			request: new Request(url(path)),
			cookies: jarOf(boot()),
			getClientAddress: () => from,
			locals: {}
		}) as unknown as RequestEvent;

	test('answers only with ENCORE_FIXTURES=1 and ENCORE_FIXTURE_JOBS=1, on loopback', async () => {
		process.env.ENCORE_FIXTURES = '1';
		delete process.env.ENCORE_FIXTURE_JOBS;
		expect(await handleFixture(event('/api/admin/metrics?days=7'))).toBeNull();
		process.env.ENCORE_FIXTURE_JOBS = '1';
		expect(await handleFixture(event('/api/admin/metrics?days=7', '192.168.1.20'))).toBeNull();
		expect((await handleFixture(event('/api/admin/metrics?days=7')))?.status).toBe(200);
		delete process.env.ENCORE_FIXTURES;
		expect(await handleFixture(event('/api/admin/metrics?days=7'))).toBeNull();
	});
});

describe("A-12's song facts", () => {
	test("each song's made-with and Keep are the admin prototype's (admin.js `madeWith`, admin-data.js `library`)", () => {
		const sandbox = {
			window: {} as {
				ENC_ADMIN?: {
					attempts: { mediaId: string; outcome: string; jobType: string; model: string; workerId: string }[];
					library: Record<string, { kept: boolean }>;
				};
			},
			location: { search: '?at=theo' }
		};
		for (const f of ['party.js', 'admin-data.js']) runInNewContext(readFileSync(join(SHARED, f), 'utf8'), sandbox);
		const A = sandbox.window.ENC_ADMIN!;
		const ids = Object.keys(A.library);
		expect(ids.length).toBeGreaterThan(0);
		for (const id of ids) {
			const ready = A.attempts.filter((a) => a.mediaId === id && a.outcome === 'ready');
			const st = ready.filter((a) => a.jobType === 'stems').pop();
			const al = ready.filter((a) => a.jobType === 'align').pop();
			const facts = protoSongFacts('theo', id);
			expect(facts.kept).toBe(A.library[id]!.kept);
			if (!st) continue;
			expect(facts.madeWith).toMatchObject({
				stemsModel: st.model,
				stemsWorker: LOG_NAMES[st.workerId],
				...(al ? { alignWorker: LOG_NAMES[al.workerId] } : {})
			});
		}
	});
});
