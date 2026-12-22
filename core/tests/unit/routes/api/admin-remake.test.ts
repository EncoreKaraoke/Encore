// ENC-API-085 (D-15 B9): POST /api/admin/library/{mediaId}/remake { what, using } through the real hub and dispatch.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { POST as remake } from '$routes/api/admin/library/[mediaId]/remake/+server';
import { DELETE as forget } from '$routes/api/admin/workers/[id]/+server';
import { createSigner } from '$lib/server/signed-token';
import {
	PROTOCOL,
	type ApiError,
	type ApiOk,
	type Media,
	type RemakeAnswer,
	type WorkerCommand,
	type WorkerMessage
} from '$lib/contract';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-remake';
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const song = (over: Partial<Media> = {}): Media => ({
	id: 'm1',
	source: 'local',
	sourceRef: 'library/track07.mp3',
	title: 'track07',
	durationSec: 200,
	stemStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	vocalsRef: 'derived/stems/m1-vocals.flac',
	lyricsStatus: 'ready',
	...over
});

function boot() {
	const db = seedRows(migratedDb(), { media: ['m1'] });
	const workers = new WorkerRegistry();
	const savedWorkers = new SavedWorkers(db);
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const settings = new SettingsRepository(db);
	const mediaById = new Map([['m1', song()]]);
	const sent: { workerId: string; cmd: WorkerCommand }[] = [];
	const clock = { now: T0 };
	const hub = new WorkerHub({
		jobs,
		attempts,
		registry: workers,
		savedWorkers,
		mediaById,
		toWorker: (workerId, cmd) => void sent.push({ workerId, cmd }),
		broadcast: () => {},
		getSettings: () => settings.getEffective('room-1'),
		now: () => clock.now,
		queueEntries: () => []
	});
	const hostKey = new HostKey(new KeySessions(db), KEY);
	const app = {
		db,
		workers,
		savedWorkers,
		jobs,
		settings,
		mediaById,
		pendingDeletes: { has: () => false },
		workerHub: hub,
		state: { entries: [], playback: { currentEntryId: null } },
		hostKey,
		signer: createSigner(undefined, () => clock.now),
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const cookies = { get: (n: string) => (n === ADMIN_COOKIE ? hostKey.open(T0) : undefined), set() {} };
	const assigns = () => sent.filter((s) => s.cmd.type === 'job:assign');
	return { app, hub, jobs, cookies, assigns, clock };
}

const hello = (workerId: string, capabilities: string[], slots = 2): WorkerMessage =>
	({
		type: 'worker:hello',
		workerId,
		capabilities,
		concurrency: slots,
		version: '1',
		protocol: PROTOCOL
	}) as WorkerMessage;

function post(cookies: unknown, mediaId: string, body: unknown) {
	const request = new Request(new URL(`/api/admin/library/${mediaId}/remake`, ORIGIN), {
		method: 'POST',
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	return remake(routeEvent({ request, cookies, params: { mediaId }, url: new URL(ORIGIN) }) as never);
}

async function ok(res: Response): Promise<RemakeAnswer> {
	expect(res.status).toBe(200);
	return ((await res.json()) as ApiOk<RemakeAnswer>).data;
}

test('a remake with { workerId } routes the job to that worker, not the freer one', async () => {
	const { hub, jobs, cookies, assigns } = boot();
	// w2 has more free slots, so plain routing would pick it.
	hub.handle(hello('w1', ['stems', 'align'], 1));
	hub.handle(hello('w2', ['stems', 'align'], 4));
	const answer = await ok(await post(cookies, 'm1', { using: { workerId: 'w1' } }));
	expect(answer.held).toBe(false);
	expect(assigns().map((a) => a.workerId)).toEqual(['w1']);
	expect(jobs.byId(answer.jobId)).toMatchObject({ jobType: 'stems-remake', pinWorkerId: 'w1', workerId: 'w1' });
});

test('a remake pinned to an offline worker is held, and goes to it when it joins and to nobody else', async () => {
	const { app, hub, cookies, assigns, jobs } = boot();
	// w9 said hello once, so it is a saved worker; then it left.
	hub.handle(hello('w9', ['stems']));
	app.workers.remove('w9');
	hub.handle(hello('w2', ['stems'], 4));
	const answer = await ok(await post(cookies, 'm1', { using: { workerId: 'w9' } }));
	expect(answer.held).toBe(true);
	expect(assigns()).toEqual([]); // w2 is free and capable, and still not given it
	hub.handle(hello('w9', ['stems']));
	expect(assigns().map((a) => a.workerId)).toEqual(['w9']);
	expect(jobs.byId(answer.jobId)?.workerId).toBe('w9');
});

test('a remake pinned to an away worker is still held after 3 minutes, past the unservable timeout', async () => {
	const { app, hub, cookies, assigns, jobs, clock } = boot();
	hub.handle(hello('w9', ['stems']));
	app.workers.remove('w9');
	hub.handle(hello('w2', ['stems'], 4));
	const answer = await ok(await post(cookies, 'm1', { using: { workerId: 'w9' } }));
	expect(answer.held).toBe(true);
	clock.now = T0 + 1_000;
	hub.dispatch();
	clock.now = T0 + 180_000;
	hub.dispatch();
	expect(jobs.byId(answer.jobId)?.status).toBe('queued');
	expect(assigns()).toEqual([]);
	hub.handle(hello('w9', ['stems']));
	expect(assigns().map((a) => a.workerId)).toEqual(['w9']);
	expect(jobs.byId(answer.jobId)).toMatchObject({ workerId: 'w9' });
});

test('forgetting the pinned worker sends its held remake to default routing', async () => {
	const { app, hub, cookies, assigns, jobs } = boot();
	hub.handle(hello('w9', ['stems']));
	app.workers.remove('w9');
	hub.handle(hello('w2', ['stems'], 4));
	const answer = await ok(await post(cookies, 'm1', { using: { workerId: 'w9' } }));
	expect(assigns()).toEqual([]);
	const res = (await forget(routeEvent({ cookies, params: { id: 'w9' } }) as never)) as Response;
	expect(res.status).toBe(200);
	expect(assigns().map((a) => a.workerId)).toEqual(['w2']);
	expect(jobs.byId(answer.jobId)).toMatchObject({ pinWorkerId: null, workerId: 'w2' });
});

test('{ engine, model } sends that pair and routes by its capability', async () => {
	const { hub, cookies, assigns } = boot();
	hub.handle(hello('w1', ['stems']));
	hub.handle(hello('w2', ['stems', 'stems:roformer']));
	await ok(await post(cookies, 'm1', { using: { engine: 'roformer', model: 'bs-roformer-1297' } }));
	const [first] = assigns();
	expect(first?.workerId).toBe('w2');
	expect((first?.cmd as { params: { engine?: string; model?: string } }).params).toMatchObject({
		engine: 'roformer',
		model: 'bs-roformer-1297'
	});
});

test('"best" remakes on the highest-ranked stems model a connected worker reported downloaded', async () => {
	const { hub, jobs, cookies } = boot();
	hub.handle(hello('w1', ['stems', 'stems:roformer']));
	const info = (id: string, rank: number, downloaded = true) => ({ id, label: id, downloaded, rank });
	hub.handle({
		type: 'worker:catalogue',
		workerId: 'w1',
		capabilities: ['stems', 'stems:roformer'],
		separators: [],
		stems: [info('htdemucs', 10), info('bs-roformer-1297', 35), info('htdemucs_ft', 20, false)],
		aligners: [],
		asr: []
	} as WorkerMessage);
	const answer = await ok(await post(cookies, 'm1', { using: 'best' }));
	expect(jobs.byId(answer.jobId)).toMatchObject({ pinEngine: 'roformer', pinModel: 'bs-roformer-1297' });
});

test('default is the profile on any worker; nothing connected answers held', async () => {
	const { jobs, cookies } = boot();
	const answer = await ok(await post(cookies, 'm1', {}));
	expect(answer.held).toBe(true);
	expect(jobs.byId(answer.jobId)).toMatchObject({ pinWorkerId: null, pinEngine: null, pinModel: null });
});

test('a bad what, using, worker, pair or song is refused before anything is queued', async () => {
	const { jobs, cookies } = boot();
	for (const [body, status] of [
		[{ what: 'video' }, 400],
		[{ using: 'fastest' }, 400],
		[{ using: { workerId: 'ghost' } }, 404],
		[{ using: { workerId: '' } }, 400],
		[{ using: { engine: 'roformer', model: 'nope' } }, 400],
		[{ what: 'lyrics', using: { engine: 'roformer', model: 'bs-roformer-1297' } }, 400],
		[{ using: { workerId: 'w1', model: 'x' } }, 400]
	] as const) {
		const res = await post(cookies, 'm1', body);
		expect(res.status, JSON.stringify(body)).toBe(status);
		expect(((await res.json()) as ApiError).ok).toBe(false);
	}
	expect((await post(cookies, 'nope', {})).status).toBe(404);
	expect(jobs.listByStatus('queued')).toEqual([]);
});

test('a lyrics remake pinned to the best aligner sends that aligner', async () => {
	const { hub, cookies, assigns } = boot();
	hub.handle(hello('w1', ['align']));
	const info = (id: string, rank: number) => ({ id, label: id, downloaded: true, rank });
	hub.handle({
		type: 'worker:catalogue',
		workerId: 'w1',
		capabilities: ['align'],
		separators: [],
		stems: [],
		aligners: [info('HUBERT_ASR_LARGE', 2), info('HUBERT_ASR_XLARGE', 3)],
		asr: []
	} as WorkerMessage);
	await ok(await post(cookies, 'm1', { what: 'lyrics', using: 'best' }));
	const [assign] = assigns();
	expect((assign?.cmd as { params: { aligner?: string } }).params.aligner).toBe('HUBERT_ASR_XLARGE');
});

test('the route is admin only', async () => {
	boot();
	expect((await post({ get: () => undefined }, 'm1', {})).status).toBe(401);
});
