// ENC-API-146 (D-46): the admin library. The list (states, filters, search, paging, "made with"), and the rename,
// delete with its signed undo, restore and Keep routes, with the refusals each one names.
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migratedDb } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { createSigner } from '$lib/server/signed-token';
import { PendingDeletes } from '$lib/server/media/library-manage';
import { readSidecar } from '$lib/server/media/sidecar';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import {
	LIBRARY_PAGE_SIZE,
	libraryPage,
	madeWithOf,
	offsetOf,
	type AdminLibraryDeps
} from '$lib/server/media/admin-library';
import { GET as list } from '$routes/api/admin/library/+server';
import { DELETE as remove, PATCH as rename } from '$routes/api/admin/library/[mediaId]/+server';
import { POST as restore } from '$routes/api/admin/library/[mediaId]/restore/+server';
import { PUT as keep } from '$routes/api/admin/library/[mediaId]/keep/+server';
import { GET as sameSong } from '$routes/api/admin/library/same-song/+server';
import { POST as different } from '$routes/api/admin/library/different/+server';
import { GET as getSizes } from '$routes/api/admin/library/sizes/+server';
import type { Job, JobAttempt, LibraryDeleteAnswer, LibraryPage, Media } from '$lib/contract';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

const song = (id: string, over: Partial<Media> = {}): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 200,
	stemStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	lyricsStatus: 'ready',
	lyricsRef: `derived/lyrics/${id}.json`,
	...over
});
const unmade = (id: string, over: Partial<Media> = {}) =>
	song(id, {
		stemStatus: undefined,
		instrumentalRef: undefined,
		lyricsStatus: undefined,
		lyricsRef: undefined,
		...over
	});
const job = (mediaId: string, status: Job['status']) => ({ id: `j-${mediaId}`, mediaId, status }) as Job;

function deps(media: Media[], over: Partial<AdminLibraryDeps> = {}): AdminLibraryDeps {
	return {
		media,
		pending: () => false,
		hidden: new Set(),
		asked: new Set(),
		outstanding: new Set(),
		outstandingJob: () => null,
		lastChainJob: () => null,
		held: () => false,
		attempts: () => [],
		workerName: (id) => `name-${id}`,
		openReports: new Map(),
		kept: async () => false,
		bytes: async () => 3 * 1024 * 1024 + 300_000,
		...over
	};
}
const page = (d: AdminLibraryDeps, q: Partial<{ q: string; show: 'all' | 'problem' | 'making' | 'kept' }> = {}) =>
	libraryPage(d, { q: '', show: 'all', offset: 0, ...q });

describe('GET /api/admin/library (A-11)', () => {
	it('#5202: a ready song with no lyrics stays Ready, is tagged No lyrics, and is listed under Needs a fix', async () => {
		const d = deps([song('a-sung'), song('b-wordless', { lyricsRef: undefined })]);
		const all = await page(d);
		expect(all.items.map((r) => [r.song.id, r.state, r.noLyrics])).toEqual([
			['a-sung', 'ready', false],
			['b-wordless', 'ready', true]
		]);
		expect((await page(d, { show: 'problem' })).items.map((r) => r.song.id)).toEqual(['b-wordless']);
	});

	it("lists every song on the box with A-11's state, and leaves out search hits nobody asked for", async () => {
		const media = [
			song('a-ready'),
			unmade('b-waiting', { stemStatus: 'queued' }),
			unmade('c-held', { stemStatus: 'queued' }),
			unmade('d-making', { stemStatus: 'queued' }),
			unmade('e-cant'),
			unmade('f-prep', { source: 'local', sourceRef: 'library/f.mp3' }),
			unmade('g-search-hit'),
			song('h-deleting'),
			song('i-surprise')
		];
		const outstanding = new Set(['b-waiting', 'c-held', 'd-making']);
		const d = deps(media, {
			pending: (id) => id === 'h-deleting',
			hidden: new Set(['i-surprise']),
			asked: new Set([...outstanding, 'e-cant']),
			outstanding,
			outstandingJob: (id) => job(id, id === 'd-making' ? 'running' : 'queued'),
			lastChainJob: (id) => (id === 'e-cant' ? job(id, 'failed') : null),
			held: (j) => j.mediaId === 'c-held',
			openReports: new Map([['a-ready', 2]])
		});
		const out = await page(d);
		expect(out.items.map((r) => [r.song.id, r.state])).toEqual([
			['a-ready', 'ready'],
			['b-waiting', 'waiting'],
			['c-held', 'held'],
			['d-making', 'making'],
			['e-cant', 'cant'],
			['f-prep', 'prep']
		]);
		expect(out.total).toBe(6);
		expect(out.next).toBeUndefined();
		expect(out.items[0]).toMatchObject({ sizeMb: 3.3, kept: false, openReports: 2, madeWith: null });

		expect((await page(d, { show: 'problem' })).items.map((r) => r.song.id)).toEqual(['a-ready', 'e-cant']);
		expect((await page(d, { show: 'making' })).items.map((r) => r.song.id)).toEqual([
			'b-waiting',
			'c-held',
			'd-making'
		]);
		const kept = deps(media, { kept: async (id) => id === 'a-ready' });
		expect((await page(kept, { show: 'kept' })).items.map((r) => [r.song.id, r.kept])).toEqual([['a-ready', true]]);
	});

	it('searches title and artist, and pages 50 at a time with an opaque cursor', async () => {
		const media = Array.from({ length: 120 }, (_, i) => song(`s${String(i).padStart(3, '0')}`, { artist: 'ABBA' }));
		media.push(song('valerie', { title: 'Valerie', artist: 'Amy' }));
		expect((await page(deps(media), { q: 'valer' })).items.map((r) => r.song.id)).toEqual(['valerie']);
		// DL-BLD-305: `all` is the whole library, whatever the search or filter, for A-11's "{n} songs".
		expect(await page(deps(media), { q: 'amy' })).toMatchObject({ total: 1, all: 121 });
		expect((await page(deps(media), { show: 'kept' })).all).toBe(121);

		const first = await page(deps(media), { q: 'abba' });
		expect(first.items).toHaveLength(LIBRARY_PAGE_SIZE);
		expect(first.total).toBe(120);
		const second = await libraryPage(deps(media), { q: 'abba', show: 'all', offset: offsetOf(first.next!)! });
		expect(second.items[0]!.song.id).toBe('s050');
		const third = await libraryPage(deps(media), { q: 'abba', show: 'all', offset: offsetOf(second.next!)! });
		expect(third.items).toHaveLength(20);
		expect(third.next).toBeUndefined();
		expect(offsetOf('not-a-cursor')).toBeNull();
	});

	it('"made with" is the newest finished stems and lyrics attempts, and null with no job log', () => {
		const at = (o: Partial<JobAttempt>) =>
			({ jobType: 'stems', outcome: 'ready', finishedAt: 1, workerId: 'w1', model: null, ...o }) as JobAttempt;
		const attempts = [
			at({ model: 'htdemucs', finishedAt: 1 }),
			at({ jobType: 'stems-remake', model: 'mdx', workerId: 'w2', finishedAt: 5 }),
			at({ jobType: 'stems', model: 'broken', outcome: 'failed', finishedAt: 9 }),
			at({ jobType: 'align', workerId: 'w3', asrModel: 'whisper-small', aligner: 'wav2vec' })
		];
		expect(madeWithOf(attempts, (id) => `name-${id}`)).toEqual({
			stemsModel: 'mdx',
			stemsWorker: 'name-w2',
			alignWorker: 'name-w3',
			asrModel: 'whisper-small',
			aligner: 'wav2vec'
		});
		expect(madeWithOf([], String)).toBeNull();
	});
});

// The routes, over a stub app with a real signer, a real Undo window and sidecars in a temp media folder.
let root: string;
let savedRoot: string | undefined;
beforeEach(() => {
	savedRoot = process.env.MEDIA_DIR;
	root = mkdtempSync(join(tmpdir(), 'encore-146-'));
	process.env.MEDIA_DIR = root;
});
afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	if (savedRoot === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = savedRoot;
	rmSync(root, { recursive: true, force: true });
});

function boot(windowMs = 10_000) {
	const db = migratedDb();
	const hostKey = new HostKey(db, 'correct-horse-battery-staple-146');
	const published: { type: string }[] = [];
	const removed: string[] = [];
	const mediaById = new Map([
		['m1', song('m1', { title: 'Valerie', artist: 'Amy' })],
		['m2', song('m2')]
	]);
	const upserts: Media[] = [];
	const app = {
		db,
		hostKey,
		mediaById,
		media: { upsert: (m: Media) => void upserts.push({ ...m }) },
		pendingDeletes: new PendingDeletes((id) => void removed.push(id), windowMs),
		signer: createSigner(),
		singers: {
			bySessionToken: (t?: string) => (t === 'guest' ? { id: 'g1' } : undefined),
			listTonight: () => []
		},
		presence: { online: () => [], known: () => [] },
		rooms: { startedAt: () => null },
		settings: new SettingsRepository(db),
		workerHub: { canMake: () => true, canFetch: () => true, canShift: () => false },
		activeRoomId: 'room-1',
		state: new AuthoritativeState(),
		publish: (e: { type: string }) => void published.push(e),
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const admin = jar({ [ADMIN_COOKIE]: hostKey.open(T0) });
	return { app, admin, published, removed, upserts };
}

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set() {}, delete() {} });

function call<H extends (e: never) => unknown>(
	handler: H,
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
		...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) })
	});
	const routeId = path.replace(/\/m\d(?=\/|$)/, '/[mediaId]').split('?')[0];
	return handler(routeEvent({ request, url, cookies, params, route: { id: routeId } }) as never) as Promise<Response>;
}

async function data<T>(res: Response): Promise<T> {
	expect(res.status).toBe(200);
	return ((await res.json()) as { data: T }).data;
}

describe('the A-11 and A-12 library writes (D-46)', () => {
	it('PATCH renames the song (trimmed, 1-120), answers the old title for Undo, and tells every screen', async () => {
		const { admin, published, upserts } = boot();
		const at = '/api/admin/library/m1';
		expect(
			await data(await call(rename, 'PATCH', at, admin, { mediaId: 'm1' }, { title: '  Valerie \u0007 \n (Live)  ' }))
		).toEqual({ title: 'Valerie (Live)', was: 'Valerie' });
		expect(upserts.at(-1)).toMatchObject({ titleCanonical: 'Valerie (Live)', artistCanonical: 'Amy' });
		expect((await readSidecar('m1'))?.canonical.title).toBe('Valerie (Live)');
		expect(published.map((e) => e.type)).toEqual(['media:status', 'queue:sync']);
		// Undo is the same PATCH with `was`.
		expect(await data(await call(rename, 'PATCH', at, admin, { mediaId: 'm1' }, { title: 'Valerie' }))).toEqual({
			title: 'Valerie',
			was: 'Valerie (Live)'
		});
		for (const title of ['', '   ', 'x'.repeat(121), 42])
			expect((await call(rename, 'PATCH', at, admin, { mediaId: 'm1' }, { title })).status, String(title)).toBe(400);
		const unknown = await call(rename, 'PATCH', '/api/admin/library/m9', admin, { mediaId: 'm9' }, { title: 'x' });
		expect(unknown.status).toBe(404);
		expect(await unknown.json()).toEqual({ ok: false, code: 'not_found', retryable: false });
	});

	it('DELETE answers a signed undo; restore with it inside the window brings the song back, once', async () => {
		const { app, admin, published } = boot();
		const at = '/api/admin/library/m1';
		const answer = await data<LibraryDeleteAnswer>(await call(remove, 'DELETE', at, admin, { mediaId: 'm1' }));
		expect(answer.undoMs).toBe(10_000);
		expect(app.pendingDeletes.has('m1')).toBe(true);
		expect(published.at(-1)).toMatchObject({ type: 'media:status', mediaId: 'm1', status: 'canceled' });

		// Another song's undo, or none at all, does not bring this one back.
		const other = await data<LibraryDeleteAnswer>(
			await call(remove, 'DELETE', '/api/admin/library/m2', admin, { mediaId: 'm2' })
		);
		const wrong = await call(restore, 'POST', `${at}/restore`, admin, { mediaId: 'm1' }, { undo: other.undo });
		expect(wrong.status).toBe(410);
		expect((await call(restore, 'POST', `${at}/restore`, admin, { mediaId: 'm1' }, {})).status).toBe(400);

		expect(
			await data(await call(restore, 'POST', `${at}/restore`, admin, { mediaId: 'm1' }, { undo: answer.undo }))
		).toEqual({});
		expect(app.pendingDeletes.has('m1')).toBe(false);
		expect(published.at(-1)).toMatchObject({ type: 'media:status', mediaId: 'm1', status: 'ready' });
		const again = await call(restore, 'POST', `${at}/restore`, admin, { mediaId: 'm1' }, { undo: answer.undo });
		expect(again.status).toBe(410);
		expect(await again.json()).toMatchObject({ code: 'undo_expired' });
		app.pendingDeletes.undo('m2');
	});

	it('XR-API-08: a repeated DELETE inside the window answers an undo again, and that undo brings the song back', async () => {
		const { app, admin, published } = boot();
		const at = '/api/admin/library/m1';
		await data<LibraryDeleteAnswer>(await call(remove, 'DELETE', at, admin, { mediaId: 'm1' }));
		const told = published.length;
		// The first reply was lost: the retry is the same delete, not a 404.
		const retry = await data<LibraryDeleteAnswer>(await call(remove, 'DELETE', at, admin, { mediaId: 'm1' }));
		expect(retry.undoMs).toBe(10_000);
		expect(published).toHaveLength(told);
		expect(
			await data(await call(restore, 'POST', `${at}/restore`, admin, { mediaId: 'm1' }, { undo: retry.undo }))
		).toEqual({});
		expect(app.pendingDeletes.has('m1')).toBe(false);
	});

	it('restore past the window is 410 undo_expired, and the files are gone', async () => {
		const { admin, removed } = boot(20);
		const at = '/api/admin/library/m1';
		const answer = await data<LibraryDeleteAnswer>(await call(remove, 'DELETE', at, admin, { mediaId: 'm1' }));
		await Bun.sleep(60);
		expect(removed).toEqual(['m1']);
		const late = await call(restore, 'POST', `${at}/restore`, admin, { mediaId: 'm1' }, { undo: answer.undo });
		expect(late.status).toBe(410);
	});

	it('DELETE of a queued or kept song is 409 stale naming why, and an unknown one 404', async () => {
		const { app, admin } = boot();
		const state = app.state;
		app.state = { entries: [{ mediaId: 'm1', status: 'queued' }] } as never;
		const queued = await call(remove, 'DELETE', '/api/admin/library/m1', admin, { mediaId: 'm1' });
		expect(queued.status).toBe(409);
		expect(await queued.json()).toEqual({ ok: false, code: 'stale', retryable: false, detail: { reason: 'queued' } });
		app.state = state;

		await data(await call(rename, 'PATCH', '/api/admin/library/m2', admin, { mediaId: 'm2' }, { title: 'm2' }));
		expect(
			await data(await call(keep, 'PUT', '/api/admin/library/m2/keep', admin, { mediaId: 'm2' }, { kept: true }))
		).toEqual({
			kept: true
		});
		const kept = await call(remove, 'DELETE', '/api/admin/library/m2', admin, { mediaId: 'm2' });
		expect(await kept.json()).toMatchObject({ code: 'stale', detail: { reason: 'kept' } });
		expect((await call(remove, 'DELETE', '/api/admin/library/m9', admin, { mediaId: 'm9' })).status).toBe(404);
	});

	it('PUT keep takes a boolean only, and an unknown song is 404', async () => {
		const { admin } = boot();
		await call(rename, 'PATCH', '/api/admin/library/m1', admin, { mediaId: 'm1' }, { title: 'Valerie' });
		const at = '/api/admin/library/m1/keep';
		for (const body of [{}, { kept: 'yes' }, { keep: true }, 'not-json'])
			expect((await call(keep, 'PUT', at, admin, { mediaId: 'm1' }, body)).status).toBe(400);
		expect((await readSidecar('m1'))?.library.keep).toBeUndefined();
		expect(await data(await call(keep, 'PUT', at, admin, { mediaId: 'm1' }, { kept: true }))).toEqual({ kept: true });
		expect((await readSidecar('m1'))?.library.keep).toBe(true);
		expect(await data(await call(keep, 'PUT', at, admin, { mediaId: 'm1' }, { kept: false }))).toEqual({ kept: false });
		expect(
			(await call(keep, 'PUT', '/api/admin/library/m9/keep', admin, { mediaId: 'm9' }, { kept: true })).status
		).toBe(404);
	});

	it('#5036: a waiting surprise is 404 on every write, word for word an unknown song, never 409 queued', async () => {
		const { app, admin, upserts } = boot();
		const turn = { id: 't-s', mediaId: 'm1', singerId: 's-theo', status: 'queued', addedAt: T0, rotationSeq: 0 };
		app.state = { entries: [{ ...turn, surprise: true }] } as never;
		const at = '/api/admin/library/m1';
		const unknown = await (
			await call(rename, 'PATCH', '/api/admin/library/m9', admin, { mediaId: 'm9' }, { title: 'x' })
		).text();
		for (const res of [
			await call(rename, 'PATCH', at, admin, { mediaId: 'm1' }, { title: 'x' }),
			await call(remove, 'DELETE', at, admin, { mediaId: 'm1' }),
			await call(keep, 'PUT', `${at}/keep`, admin, { mediaId: 'm1' }, { kept: true })
		]) {
			expect(res.status).toBe(404);
			expect(await res.text()).toBe(unknown);
		}
		expect(upserts).toEqual([]);
		expect(app.pendingDeletes.has('m1')).toBe(false);
		expect((await readSidecar('m1'))?.library.keep).toBeUndefined();
	});

	it('#5036: same-song, different and sizes answer on the ApiOk envelope like every other admin route', async () => {
		const { app, admin } = boot();
		Object.assign(app, { jobs: { latestOfType: () => new Map() } });
		Object.assign(app.media, { listReady: () => [] });
		expect(await (await call(sameSong, 'GET', '/api/admin/library/same-song', admin)).json()).toEqual({
			ok: true,
			data: { pairs: [] }
		});
		// Each needs a sidecar to mark, as a rename writes.
		for (const id of ['m1', 'm2'])
			await data(await call(rename, 'PATCH', `/api/admin/library/${id}`, admin, { mediaId: id }, { title: id }));
		const body = { mediaIds: ['m1', 'm2'] };
		expect(await (await call(different, 'POST', '/api/admin/library/different', admin, {}, body)).json()).toEqual({
			ok: true,
			data: {}
		});
		const sizes = await (await call(getSizes, 'GET', '/api/admin/library/sizes', admin)).json();
		expect(sizes).toMatchObject({ ok: true, data: { songs: {}, totalBytes: 0, keptBytes: 0 } });
	});

	it('a bad filter or cursor on the list is 400 bad_request', async () => {
		const { admin } = boot();
		for (const q of ['?show=everything', '?cursor=zzz'])
			expect((await call(list, 'GET', `/api/admin/library${q}`, admin)).status, q).toBe(400);
	});

	it('no admin session is 401 not_joined, and a joined guest 403 admin_only, on every route', async () => {
		boot();
		const nobody = jar({});
		const guest = jar({ [SESSION_COOKIE]: 'guest' });
		const routes: [string, Promise<Response>, Promise<Response>][] = [
			['GET', call(list, 'GET', '/api/admin/library', nobody), call(list, 'GET', '/api/admin/library', guest)],
			[
				'PATCH',
				call(rename, 'PATCH', '/api/admin/library/m1', nobody, { mediaId: 'm1' }, { title: 'x' }),
				call(rename, 'PATCH', '/api/admin/library/m1', guest, { mediaId: 'm1' }, { title: 'x' })
			],
			[
				'DELETE',
				call(remove, 'DELETE', '/api/admin/library/m1', nobody, { mediaId: 'm1' }),
				call(remove, 'DELETE', '/api/admin/library/m1', guest, { mediaId: 'm1' })
			],
			[
				'restore',
				call(restore, 'POST', '/api/admin/library/m1/restore', nobody, { mediaId: 'm1' }, { undo: 'x' }),
				call(restore, 'POST', '/api/admin/library/m1/restore', guest, { mediaId: 'm1' }, { undo: 'x' })
			],
			[
				'keep',
				call(keep, 'PUT', '/api/admin/library/m1/keep', nobody, { mediaId: 'm1' }, { kept: true }),
				call(keep, 'PUT', '/api/admin/library/m1/keep', guest, { mediaId: 'm1' }, { kept: true })
			]
		];
		for (const [name, none, joined] of routes) {
			const a = await none;
			expect(a.status, name).toBe(401);
			expect(await a.json(), name).toMatchObject({ code: 'not_joined' });
			const b = await joined;
			expect(b.status, name).toBe(403);
			expect(await b.json(), name).toMatchObject({ code: 'admin_only' });
		}
	});
});

it('the old library write paths are deleted, with no alias left behind (D-46)', async () => {
	const { existsSync } = await import('node:fs');
	const { at } = await import('$test');
	for (const old of ['rename', 'delete', 'undo', 'keep', 'delete-media'])
		expect(existsSync(at(`src/routes/api/admin/library/${old}`)), old).toBe(false);
	expect(LIBRARY_PAGE_SIZE).toBe(50);
	void ({} as LibraryPage);
});
