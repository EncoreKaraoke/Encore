// ENC-API-084 (D-15 B8): "Test this worker" through the real hub and the admin handlers, with a scripted worker. A test
// gives one step per job type the worker has on, and leaves the library, the jobs table and the line as they were.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { TEST_LYRICS, clearLeftoverTests, leftoverTestRefs, sampleWav } from '$lib/server/jobs/worker-test';
import { LocalMediaStore } from '$lib/server/media/store';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { POST as start } from '$routes/api/admin/workers/[id]/test/+server';
import { GET as read } from '$routes/api/admin/workers/[id]/test/[testId]/+server';
import type { ApiOk, Media, WorkerCommand, WorkerMessage, WorkerTest } from '$lib/contract';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-test';
const T0 = 1_700_000_000_000;
type Assign = Extract<WorkerCommand, { type: 'job:assign' }>;
/** How the scripted worker answers each assigned step: a frame to send back, or null to stay silent. */
type Answer = (a: Assign) => WorkerMessage | null;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function boot(answer: Answer = (a) => done(a), writeRef?: (ref: string) => Promise<void>) {
	const db = seedRows(migratedDb(), { media: ['m1'] });
	const registry = new WorkerRegistry();
	const savedWorkers = new SavedWorkers(db);
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const sent: WorkerCommand[] = [];
	const written: string[] = [];
	const deleted: string[] = [];
	const song: Media = { id: 'm1', title: 'Halo' } as Media;
	const mediaById = new Map([['m1', song]]);
	let clock = T0;
	const hub: WorkerHub = new WorkerHub({
		jobs,
		attempts,
		registry,
		savedWorkers,
		mediaById,
		toWorker: (_workerId, cmd) => {
			sent.push(cmd);
			if (cmd.type !== 'job:assign') return;
			clock += 1500;
			const reply = answer(cmd);
			if (reply) queueMicrotask(() => hub.handle(reply));
		},
		broadcast: () => {},
		now: () => clock,
		queueEntries: () => [],
		writeRef: writeRef ?? ((ref) => void written.push(ref)),
		deleteRefs: (refs) => void deleted.push(...refs)
	});
	const app = { db, workerHub: hub, hostKey: new HostKey(new KeySessions(db), KEY), now: () => T0 };
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	const join = (workerId: string, capabilities = ['fetch:ytdlp', 'stems', 'align']) =>
		hub.handle({ type: 'worker:hello', workerId, capabilities, concurrency: 1, version: '1' } as WorkerMessage);
	return { hub, registry, jobs, savedWorkers, mediaById, sent, written, deleted, admin, join };
}

const done = (a: Assign, artifacts = {}): WorkerMessage => ({
	type: 'job:complete',
	workerId: 'w1',
	jobId: a.jobId,
	mediaUri: `audio/${a.mediaId}.wav`,
	artifacts
});

function jar(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return { get: (n: string) => values.get(n), set: (n: string, v: string) => void values.set(n, v) };
}
const event = (cookies: ReturnType<typeof jar>, params: Record<string, string>) =>
	routeEvent({ request: new Request('http://192.168.1.20:3000/x', { method: 'POST' }), cookies, params }) as never;
const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(h: ReturnType<typeof boot>, workerId = 'w1') {
	const res = await start(event(h.admin, { id: workerId }));
	expect(res.status).toBe(200);
	const { testId } = ((await res.json()) as ApiOk<{ testId: string }>).data;
	for (let i = 0; i < 5; i++) await settle();
	const got = await read(event(h.admin, { id: workerId, testId }));
	return { testId, view: ((await got.json()) as ApiOk<WorkerTest>).data };
}

test('#5272: the fetch moves the sample into the library, so the steps after it read where the fetch put it', async () => {
	const h = boot();
	h.join('w1');
	await run(h);
	const assigns = h.sent.filter((c): c is Assign => c.type === 'job:assign');
	const id = assigns[0]!.mediaId;
	expect(assigns.map((a) => a.sourceUri)).toEqual([`test/${id}.wav`, `audio/${id}.wav`, `audio/${id}.wav`]);
});

test("#5272: a failed fetch, or one that names another song's file, leaves the next steps on the sample", async () => {
	for (const answer of [
		(a: Assign): WorkerMessage =>
			a.jobType === 'fetch' ? ({ type: 'job:failed', workerId: 'w1', jobId: a.jobId, error: 'no' } as never) : done(a),
		(a: Assign): WorkerMessage =>
			a.jobType === 'fetch' ? ({ ...done(a), mediaUri: 'audio/m1.wav' } as WorkerMessage) : done(a)
	]) {
		const h = boot(answer);
		h.join('w1');
		await run(h);
		const assigns = h.sent.filter((c): c is Assign => c.type === 'job:assign');
		expect(new Set(assigns.map((a) => a.sourceUri))).toEqual(new Set([h.written[0]]));
	}
});

test('B8: a test gives one step per job type the worker has on, each on the sample, and publishes nothing', async () => {
	const h = boot((a) =>
		done(a, a.jobType === 'stems' ? { stems: { instrumental: `derived/stems/${a.mediaId}-instrumental.flac` } } : {})
	);
	h.join('w1');
	const { view } = await run(h);
	expect(view.running).toBeNull();
	expect(view.result.steps).toEqual([
		{ job: 'fetch', ms: 1500, ok: true },
		{ job: 'stems', ms: 1500, ok: true },
		{ job: 'align', ms: 1500, ok: true }
	]);
	const assigns = h.sent.filter((c): c is Assign => c.type === 'job:assign');
	const id = assigns[0]!.mediaId;
	// The fetch reads the sample; the rest read where it moved it (#5272).
	expect(assigns.map((a) => [a.jobType, a.sourceUri, a.params.fetcher])).toEqual([
		['fetch', h.written[0], 'local'],
		['stems', `audio/${id}.wav`, 'local'],
		['align', `audio/${id}.wav`, 'local']
	]);
	// The library, the jobs table and the line are as they were.
	expect([...h.mediaById.keys()]).toEqual(['m1']);
	expect(h.jobs.listByStatus('queued')).toEqual([]);
	// The sample and everything the steps wrote are deleted at the end.
	expect(h.deleted.sort()).toEqual(
		[`audio/${id}.wav`, `derived/stems/${id}-instrumental.flac`, `test/${id}.wav`].sort()
	);
});

test('B8: the align step re-times the bundled words as a pasted fix, asks no provider, and its lyrics are deleted', async () => {
	const lyrics = (a: Assign) => `derived/lyrics/${a.mediaId}-manual-word.json`;
	const h = boot((a) => done(a, a.jobType === 'align' ? { lyrics: { uri: lyrics(a) } } : {}));
	h.join('w1', ['align']);
	expect((await run(h)).view.result.steps).toEqual([{ job: 'align', ms: 1500, ok: true }]);
	const align = h.sent.find((c): c is Assign => c.type === 'job:assign')!;
	expect(align.params).toMatchObject({ pinnedRef: lyrics(align), pinnedText: TEST_LYRICS });
	// No artist or title to look words up by, so no provider is asked.
	expect(align.params.artist).toBeUndefined();
	expect(align.params.track).toBeUndefined();
	expect(h.deleted).toContain(lyrics(align));
});

test('B8: no step carries an artist or title, so the fetch asks MusicBrainz nothing about "Encore test"', async () => {
	const h = boot();
	h.join('w1');
	await run(h);
	const assigns = h.sent.filter((c): c is Assign => c.type === 'job:assign');
	expect(assigns.map((a) => a.jobType)).toEqual(['fetch', 'stems', 'align']);
	for (const a of assigns) {
		expect([a.params.artist, a.params.track, a.params.artistCredit]).toEqual([undefined, undefined, undefined]);
	}
});

test("#5046: the worker's claim of the running step is owned, not unknown, and one of a finished step revoked", async () => {
	const h = boot(() => null);
	h.join('w1', ['stems', 'align']);
	await run(h);
	const claim = (jobIds: string[]) => h.hub.handle({ type: 'job:claim', workerId: 'w1', jobIds } as WorkerMessage);
	const acks = () => h.sent.filter((c) => c.type === 'job:claim-ack');
	const stems = h.sent.find((c): c is Assign => c.type === 'job:assign')!;
	claim([stems.jobId]);
	expect(acks().at(-1)).toEqual({ type: 'job:claim-ack', owned: [stems.jobId], revoked: [], unknown: [] });
	h.hub.handle(done(stems));
	await settle();
	const align = h.sent.filter((c): c is Assign => c.type === 'job:assign').at(-1)!;
	expect(align.jobType).toBe('align');
	claim([stems.jobId, align.jobId]);
	expect(acks().at(-1)).toEqual({ type: 'job:claim-ack', owned: [align.jobId], revoked: [stems.jobId], unknown: [] });
	// Another worker's claim of it is not owned.
	h.hub.handle({ type: 'job:claim', workerId: 'w2', jobIds: [align.jobId] } as WorkerMessage);
	expect(acks().at(-1)).toMatchObject({ owned: [], revoked: [align.jobId] });
});

test('B8: a job type turned off, or one it cannot do, is not a step', async () => {
	const h = boot();
	h.join('w1', ['fetch:ytdlp', 'stems']);
	h.savedWorkers.setSettings('w1', { overrides: {}, off: ['fetch'] });
	expect((await run(h)).view.result.steps.map((s) => s.job)).toEqual(['stems']);
});

test('B8: a failed or refused step says why and the next one still runs; a dropped worker fails its step', async () => {
	const h = boot((a) =>
		a.jobType === 'fetch'
			? { type: 'job:failed', workerId: 'w1', jobId: a.jobId, error: 'no ffmpeg', retryable: false }
			: a.jobType === 'stems'
				? { type: 'job:reject', workerId: 'w1', jobId: a.jobId, reason: 'busy' }
				: null
	);
	h.join('w1');
	const res = await start(event(h.admin, { id: 'w1' }));
	const { testId } = ((await res.json()) as ApiOk<{ testId: string }>).data;
	for (let i = 0; i < 5; i++) await settle();
	const mid = ((await (await read(event(h.admin, { id: 'w1', testId }))).json()) as ApiOk<WorkerTest>).data;
	expect(mid.running).toBe('align');
	expect(mid.result.steps).toEqual([
		{ job: 'fetch', ms: 1500, ok: false, error: 'no ffmpeg' },
		{ job: 'stems', ms: 1500, ok: false, error: 'busy' }
	]);
	h.hub.workerLeft(() => h.registry.remove('w1'), 'w1');
	const end = ((await (await read(event(h.admin, { id: 'w1', testId }))).json()) as ApiOk<WorkerTest>).data;
	expect(end.running).toBeNull();
	expect(end.result.steps[2]).toEqual({ job: 'align', ms: 1500, ok: false, error: 'worker disconnected' });
});

test('B8: a worker dropping during the first step fails every step at once, ends the test and cleans up', async () => {
	const h = boot(() => null);
	h.join('w1');
	const { testId } = ((await (await start(event(h.admin, { id: 'w1' }))).json()) as ApiOk<{ testId: string }>).data;
	h.hub.workerLeft(() => h.registry.remove('w1'), 'w1');
	const end = ((await (await read(event(h.admin, { id: 'w1', testId }))).json()) as ApiOk<WorkerTest>).data;
	expect(end.running).toBeNull();
	expect(end.result.steps).toEqual([
		{ job: 'fetch', ms: 1500, ok: false, error: 'worker disconnected' },
		{ job: 'stems', ms: 0, ok: false, error: 'worker disconnected' },
		{ job: 'align', ms: 0, ok: false, error: 'worker disconnected' }
	]);
	// Nothing more was sent to the gone worker, and the sample went.
	expect(h.sent.filter((c) => c.type === 'job:assign')).toHaveLength(1);
	expect(h.deleted).toEqual(h.written);
	// A worker that comes back can be tested again.
	h.join('w1');
	expect((await start(event(h.admin, { id: 'w1' }))).status).toBe(200);
});

test('B8: a worker making a song for the room is not tested (409, retryable, reason busy)', async () => {
	const h = boot();
	h.join('w1');
	const job = h.jobs.enqueue('m1', 'stems', 0, T0);
	h.jobs.assign(job.id, 'w1', T0 + 60_000, T0);
	const res = await start(event(h.admin, { id: 'w1' }));
	expect(res.status).toBe(409);
	expect(await res.json()).toMatchObject({ code: 'stale', retryable: true, detail: { reason: 'busy' } });
});

test('B8: at boot, only files named for a test are found as leftovers', () => {
	const store: Record<string, string[]> = {
		test: ['enc-test-a.wav'],
		audio: ['enc-test-a.m4a', 'm1.m4a'],
		'derived/stems': ['enc-test-a-instrumental.flac', 'm1-instrumental.flac'],
		'derived/captions/auto-captions': ['enc-test-a.captions.vtt']
	};
	expect(leftoverTestRefs((dir) => store[dir] ?? []).sort()).toEqual(
		[
			'test/enc-test-a.wav',
			'audio/enc-test-a.m4a',
			'derived/stems/enc-test-a-instrumental.flac',
			'derived/captions/auto-captions/enc-test-a.captions.vtt'
		].sort()
	);
});

test('B8: a second test while one runs is 409 stale; an offline worker 404; no admin 401; another worker’s test 404', async () => {
	const h = boot(() => null);
	h.join('w1');
	h.join('w2');
	const first = await start(event(h.admin, { id: 'w1' }));
	const { testId } = ((await first.json()) as ApiOk<{ testId: string }>).data;
	const again = await start(event(h.admin, { id: 'w1' }));
	expect(again.status).toBe(409);
	// #5284: the running test's id, so a second admin follows it.
	expect(await again.json()).toMatchObject({ code: 'stale', detail: { testId } });
	expect((await start(event(h.admin, { id: 'ghost' }))).status).toBe(404);
	expect((await start(event(jar(), { id: 'w1' }))).status).toBe(401);
	expect((await read(event(h.admin, { id: 'w2', testId }))).status).toBe(404);
	expect((await read(event(h.admin, { id: 'w1', testId: 'nope' }))).status).toBe(404);
});

test('A-10: the poll is admin only, and a finished test reads only through its own worker', async () => {
	const h = boot();
	h.join('w1');
	h.join('w2');
	const { testId, view } = await run(h);
	expect(view.running).toBeNull();
	// Finished, the run moves to the done list: the path's worker is still compared with the run's own.
	expect((await read(event(h.admin, { id: 'w1', testId }))).status).toBe(200);
	expect((await read(event(h.admin, { id: 'w2', testId }))).status).toBe(404);
	expect((await read(event(jar(), { id: 'w1', testId }))).status).toBe(401);
});

test('B8: core deletes only files named for the test, whatever the worker reports', async () => {
	const h = boot((a) =>
		done(a, { stems: { instrumental: 'derived/stems/m1-instrumental.flac', vocals: `../${a.mediaId}-x.flac` } })
	);
	h.join('w1', ['stems']);
	await run(h);
	expect(h.deleted.some((r) => r.includes('m1-') || r.includes('..'))).toBe(false);
});

test('the sample is a 20 s 16-bit mono WAV that is not silence', () => {
	const wav = sampleWav();
	const v = new DataView(wav.buffer);
	expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF');
	expect(v.getUint32(40, true) / (v.getUint32(24, true) * 2)).toBe(20);
	const peak = Math.max(...Array.from({ length: 1000 }, (_, i) => Math.abs(v.getInt16(44 + i * 200, true))));
	expect(peak).toBeGreaterThan(1000);
});

test('B8: the boot cleanup skips a test-named directory, deletes the test files, and leaves the rest', async () => {
	const root = mkdtempSync(join(tmpdir(), 'enc-worker-test-'));
	const was = process.env.MEDIA_DIR;
	process.env.MEDIA_DIR = root;
	try {
		const at = (ref: string) => join(root, ref);
		for (const dir of ['test', 'audio', 'derived/stems/enc-test-dir']) mkdirSync(at(dir), { recursive: true });
		for (const ref of ['test/enc-test-a.wav', 'audio/enc-test-a.m4a', 'audio/m1.m4a']) writeFileSync(at(ref), 'x');
		expect((await clearLeftoverTests(new LocalMediaStore())).sort()).toEqual([
			'audio/enc-test-a.m4a',
			'test/enc-test-a.wav'
		]);
		expect(existsSync(at('test/enc-test-a.wav'))).toBe(false);
		expect(existsSync(at('audio/enc-test-a.m4a'))).toBe(false);
		expect(existsSync(at('audio/m1.m4a'))).toBe(true);
		expect(existsSync(at('derived/stems/enc-test-dir'))).toBe(true);
	} finally {
		if (was === undefined) delete process.env.MEDIA_DIR;
		else process.env.MEDIA_DIR = was;
		rmSync(root, { recursive: true, force: true });
	}
});

test('#4860: read while the sample is still being written, the test is running its first step, not over', async () => {
	let wrote = () => {};
	const h = boot(undefined, () => new Promise<void>((r) => (wrote = r)));
	h.join('w1');
	const { testId } = h.hub.tests.start('w1') as { testId: string };
	await Bun.sleep(0);
	// A `running: null` with no steps is what A-10 reads as Passed.
	expect(h.hub.tests.get('w1', testId)).toEqual({ testId, running: 'fetch', result: { steps: [] } });
	wrote();
	for (let i = 0; i < 5; i++) await settle();
	expect(h.hub.tests.get('w1', testId)?.running).toBeNull();
	expect(h.hub.tests.get('w1', testId)?.result.steps).toHaveLength(3);
});

test('B8: a store that refuses the sample fails every step and sends the worker nothing', async () => {
	const h = boot(undefined, async () => {
		throw new Error('bucket says no');
	});
	h.join('w1', ['fetch:ytdlp']);
	const started = h.hub.tests.start('w1');
	const { testId } = started as { testId: string };
	await Bun.sleep(0);
	expect(h.hub.tests.get('w1', testId)).toEqual({
		testId,
		running: null,
		result: { steps: [{ job: 'fetch', ms: 0, ok: false, error: 'could not write the test sample' }] }
	});
	expect(h.sent.some((c) => c.type === 'job:assign')).toBe(false);
});
