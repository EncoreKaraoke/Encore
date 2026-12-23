// ENC-API-246 (D-46): the library's remakes, rescan and lyrics reports. The bulk remake's groups and its one-request
// queue, Look for new files' count, a report's reopen inside 10 s, and the refusals each route names.
import { afterEach, describe, expect, it } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { JobRepository } from '$lib/server/jobs/repository';
import { NO_QUEUE_PRIORITY } from '$lib/server/jobs/process';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { olderModelGroups } from '$lib/server/media/remake-bulk';
import { GET as preview } from '$routes/api/admin/library/remake-bulk/preview/+server';
import { POST as remakeBulk } from '$routes/api/admin/library/remake-bulk/+server';
import { POST as rescan } from '$routes/api/admin/library/rescan/+server';
import { POST as remake } from '$routes/api/admin/library/[mediaId]/remake/+server';
import { POST as close } from '$routes/api/admin/library/reports/[id]/close/+server';
import { POST as reopen } from '$routes/api/admin/library/reports/[id]/reopen/+server';
import type { Media, RemakeBulkAnswer, RemakeGroup } from '$lib/contract';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const made = (id: string, engine: string, model: string, over: Partial<Media> = {}): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 200,
	stemStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	lyricsStatus: 'ready',
	separator: { engine, model },
	...over
});

function boot() {
	const db = seedRows(migratedDb(), { participants: ['s-ana'] });
	const clock = { now: T0 };
	const jobs = new JobRepository(db, new AttemptLedger(db));
	const media = [
		made('a1', 'demucs', 'htdemucs'),
		made('a2', 'demucs', 'htdemucs'),
		made('a3', 'demucs', 'htdemucs'),
		made('b1', 'demucs', 'htdemucs_ft'),
		made('new', 'roformer', 'bs-roformer-1297'),
		made('gone', 'demucs', 'htdemucs')
	];
	seedRows(db, { media: media.map((m) => m.id) });
	let dispatched = 0;
	const hostKey = new HostKey(new KeySessions(db), 'correct-horse-battery-staple-246');
	const app = {
		db,
		lyricsReports: new LyricsReports(db),
		hostKey,
		jobs,
		settings: new SettingsRepository(db),
		mediaById: new Map(media.map((m) => [m.id, m])),
		pendingDeletes: { has: (id: string) => id === 'gone' },
		workers: { list: () => [] },
		savedWorkers: { get: () => undefined },
		workerHub: { dispatch: () => void dispatched++, held: () => true },
		singers: { bySessionToken: (t?: string) => (t === 'guest' ? { id: 'g1' } : undefined) },
		rescanLibrary: async () => {},
		localLibrary: { addedSinceLastLook: () => 2, skipped: () => ['Broken Band - Not A Song.mp3'] },
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const admin = jar({ [ADMIN_COOKIE]: hostKey.open(T0) });
	return { app, admin, clock, jobs, dispatched: () => dispatched };
}

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set() {}, delete() {} });

function call(
	handler: (e: never) => unknown,
	method: string,
	path: string,
	cookies: ReturnType<typeof jar>,
	params: Record<string, string> = {},
	body?: unknown
) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	return handler(routeEvent({ request, url, cookies, params }) as never) as Promise<Response>;
}

async function data<T>(res: Response): Promise<T> {
	const body = (await res.json()) as { data: T };
	expect(res.status, JSON.stringify(body)).toBe(200);
	return body.data;
}

describe('the bulk remake (D-46, A-11)', () => {
	it('groups the songs made with an older model than the upgrade model, largest first', async () => {
		const { admin } = boot();
		const groups = await data<RemakeGroup[]>(
			await call(preview, 'GET', '/api/admin/library/remake-bulk/preview', admin)
		);
		expect(groups.map((g) => [g.oldModel.id, g.count])).toEqual([
			['htdemucs', 3],
			['htdemucs_ft', 1]
		]);
		expect(groups[0]!.oldModel).toMatchObject({ downloaded: false });
		expect(typeof groups[0]!.oldModel.rank).toBe('number');
	});

	it('queues one group, or every one with null, in one request, behind picked songs, with the upgrade model', async () => {
		const { admin, jobs, dispatched } = boot();
		const one = await data<RemakeBulkAnswer>(
			await call(remakeBulk, 'POST', '/api/admin/library/remake-bulk', admin, {}, { stemsModel: 'htdemucs_ft' })
		);
		expect(one.queued).toBe(1);
		expect(jobs.findLive('b1', 'stems-remake')).toMatchObject({
			priority: NO_QUEUE_PRIORITY,
			pinEngine: 'melband',
			pinModel: 'melband-kim-vocal-2'
		});
		// Everything older: b1's remake is already queued, so it joins rather than counting again.
		const all = await data<RemakeBulkAnswer>(
			await call(remakeBulk, 'POST', '/api/admin/library/remake-bulk', admin, {}, { stemsModel: null })
		);
		expect(all.queued).toBe(3);
		expect(all.batchId).not.toBe(one.batchId);
		expect(jobs.findLive('new', 'stems-remake')).toBeNull();
		expect(jobs.findLive('gone', 'stems-remake')).toBeNull();
		expect(dispatched()).toBe(2);
		for (const body of [{}, { stemsModel: 7 }, { stemsModel: '' }, { stemsModel: 'bs-roformer-1297' }])
			expect(
				(await call(remakeBulk, 'POST', '/api/admin/library/remake-bulk', admin, {}, body)).status,
				JSON.stringify(body)
			).toBe(400);
	});

	it('olderModelGroups leaves out a song with no recorded model, or one not ready', () => {
		const groups = olderModelGroups(
			[
				made('x', 'demucs', 'htdemucs', { separator: undefined }),
				made('y', 'demucs', 'htdemucs', { stemStatus: 'none' })
			],
			{ engine: 'roformer', model: 'bs-roformer-1297' },
			{ pending: () => false, downloaded: () => false }
		);
		expect(groups).toEqual([]);
	});
});

describe('a single remake and Look for new files (D-46)', () => {
	it("remake answers D-46's codes: 400 for a bad what, 404 for no song, 409 for lyrics with no vocals", async () => {
		const { admin } = boot();
		const at = (id: string, body: unknown) =>
			call(remake, 'POST', `/api/admin/library/${id}/remake`, admin, { mediaId: id }, body);
		expect(await (await at('a1', { what: 'everything' })).json()).toMatchObject({ code: 'bad_request' });
		expect(await (await at('nope', {})).json()).toMatchObject({ code: 'not_found' });
		const noVocals = await at('a1', { what: 'lyrics' });
		expect(noVocals.status).toBe(409);
		expect(await noVocals.json()).toMatchObject({ code: 'stale', detail: { reason: 'no-vocals' } });
		// A song with no worker online is held (the queue shows "On hold").
		expect(await data(await at('a1', { what: 'sound', using: 'default' }))).toMatchObject({ held: true });
		// 'auto' is the lyrics for a song with a vocals stem and no timed words.
		const app = (globalThis as Record<PropertyKey, unknown>)[APP_KEY] as { mediaById: Map<string, Media> };
		app.mediaById.get('a2')!.vocalsRef = 'derived/stems/a2-vocals.flac';
		const auto = await data<{ jobId: string }>(await at('a2', { what: 'auto' }));
		expect((app as unknown as { jobs: JobRepository }).jobs.byId(auto.jobId)?.jobType).toBe('align-remake');
	});

	it('rescan answers how many files are new since the last look, and names the ones it could not read', async () => {
		const { admin } = boot();
		expect(await data(await call(rescan, 'POST', '/api/admin/library/rescan', admin, {}, {}))).toEqual({
			found: 2,
			skipped: ['Broken Band - Not A Song.mp3']
		});
	});
});

describe('lyrics reports: close and reopen within 10 s (D-29, D-46)', () => {
	it('reopen takes back a close inside 10 s, once; past it is 410; a song gone or a report never closed is 404', async () => {
		const { app, admin, clock } = boot();
		const reports = new LyricsReports(app.db);
		const ana = { singerId: 's-ana', name: 'Ana' } as never;
		reports.open('a1', ana, 'words', null, T0);
		reports.open('b1', ana, 'timing', null, T0);
		const [r1, r2] = ['a1', 'b1'].map((id) => reports.listOpen().find((r) => r.mediaId === id)!.id);
		const at = (id: string, op: 'close' | 'reopen', body?: unknown) =>
			call(op === 'close' ? close : reopen, 'POST', `/api/admin/library/reports/${id}/${op}`, admin, { id }, body);

		expect((await at(r1!, 'reopen')).status, 'never closed').toBe(404);
		await data(await at(r1!, 'close', { reason: 'not-a-problem' }));
		expect(reports.listOpen().map((r) => r.mediaId)).toEqual(['b1']);
		clock.now += 9_000;
		expect(await data(await at(r1!, 'reopen'))).toEqual({});
		expect(
			reports
				.listOpen()
				.map((r) => r.mediaId)
				.sort()
		).toEqual(['a1', 'b1']);
		expect((await at(r1!, 'reopen')).status, 'already open').toBe(404);

		await data(await at(r2!, 'close', { reason: 'fixed' }));
		clock.now += 10_001;
		const late = await at(r2!, 'reopen');
		expect(late.status).toBe(410);
		expect(await late.json()).toMatchObject({ code: 'undo_expired' });

		await data(await at(r1!, 'close', { reason: 'fixed' }));
		app.mediaById.delete('a1');
		expect((await at(r1!, 'reopen')).status, 'its song is gone').toBe(404);
		expect((await at(r1!, 'close', { reason: 'later' })).status).toBe(400);
	});
});

it('no admin session is 401 not_joined, and a joined guest 403 admin_only, on every route', async () => {
	boot();
	const routes = (c: ReturnType<typeof jar>) => [
		call(preview, 'GET', '/api/admin/library/remake-bulk/preview', c),
		call(remakeBulk, 'POST', '/api/admin/library/remake-bulk', c, {}, { stemsModel: null }),
		call(rescan, 'POST', '/api/admin/library/rescan', c, {}, {}),
		call(remake, 'POST', '/api/admin/library/a1/remake', c, { mediaId: 'a1' }, {}),
		call(reopen, 'POST', '/api/admin/library/reports/r/reopen', c, { id: 'r' })
	];
	for (const res of await Promise.all(routes(jar({})))) {
		expect(res.status).toBe(401);
		expect(await res.json()).toMatchObject({ code: 'not_joined' });
	}
	for (const res of await Promise.all(routes(jar({ [SESSION_COOKIE]: 'guest' })))) {
		expect(res.status).toBe(403);
		expect(await res.json()).toMatchObject({ code: 'admin_only' });
	}
});
