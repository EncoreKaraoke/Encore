// ENC-API-146 (D-46, A-12): a song's detail, and its lyrics save and undo. A source pick, line edits by index (one
// past the end adds a line, an empty one drops it), the nudge, a rev that someone else moved, and the 10 s undo.
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { createSigner } from '$lib/server/signed-token';
import { AttemptLedger } from '$lib/server/jobs/attempts';
import { JobRepository } from '$lib/server/jobs/repository';
import { MediaRepository } from '$lib/server/media/repository';
import { PlayLog } from '$lib/server/media/play-log';
import { sidecarFromMedia, writeSidecar } from '$lib/server/media/sidecar';
import { LyricsReports } from '$lib/server/songs/lyrics-reports';
import { AuthoritativeState } from '$lib/server/state/store';
import { applyEdits } from '$lib/server/media/admin-lyrics';
import { GET as detail } from '$routes/api/admin/library/[mediaId]/+server';
import { PUT as save } from '$routes/api/admin/library/[mediaId]/lyrics/+server';
import { POST as undo } from '$routes/api/admin/library/[mediaId]/lyrics/undo/+server';
import type { JobAttempt, LibraryDetail, LyricsSaveAnswer, Media } from '$lib/contract';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const LRCLIB = 'derived/lyrics/m1-lrclib.json';
const ASR = 'derived/lyrics/m1-asr.json';

const doc = (...lines: string[]) => ({
	lines: lines.map((text, i) => ({ start: i * 2, end: i * 2 + 1.5, text, words: [] }))
});

let root: string;
let savedRoot: string | undefined;
beforeEach(() => {
	savedRoot = process.env.MEDIA_DIR;
	root = mkdtempSync(join(tmpdir(), 'encore-146b-'));
	process.env.MEDIA_DIR = root;
});
afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	if (savedRoot === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = savedRoot;
	rmSync(root, { recursive: true, force: true });
});

async function boot(clock = { now: T0 }) {
	const db = seedRows(migratedDb(), { participants: ['s1', 'g1'] });
	const attempts = new AttemptLedger(db);
	const song: Media = {
		id: 'm1',
		source: 'youtube',
		sourceRef: 'vid',
		title: 'Valerie',
		durationSec: 200,
		stemStatus: 'ready',
		instrumentalRef: 'derived/stems/m1-instrumental.flac',
		vocalsRef: 'derived/stems/m1-vocals.flac',
		lyricsStatus: 'ready',
		lyricsRef: LRCLIB,
		lyricsCandidates: [
			{ ref: LRCLIB, textSource: 'lrclib', timing: 'word', textConfidence: 'high' },
			{ ref: ASR, textSource: 'asr', timing: 'word', textConfidence: 'low' }
		]
	} as Media;
	// Undo keeps what a save replaced in the song's sidecar.
	await writeSidecar(sidecarFromMedia(song, T0));
	const files = new Map<string, unknown>([
		[LRCLIB, doc('Well sometimes I go out', 'by myself', 'and I look across the water')],
		[ASR, doc('well some times', 'i go out')]
	]);
	const synced: string[] = [];
	const hostKey = new HostKey(db, 'correct-horse-battery-staple-146b');
	const app = {
		db,
		lyricsReports: new LyricsReports(db),
		hostKey,
		signer: createSigner(undefined, () => clock.now),
		mediaById: new Map([['m1', song]]),
		media: new MediaRepository(db),
		mediaStore: {
			get: async (ref: string) => (files.has(ref) ? new Blob([JSON.stringify(files.get(ref))]).stream() : null),
			size: async () => 1024 * 1024
		},
		pendingDeletes: { has: () => false },
		jobs: new JobRepository(db, attempts),
		attempts,
		playLog: new PlayLog(db),
		savedWorkers: { get: () => undefined },
		workers: { list: () => [] },
		workerHub: { dispatch() {}, held: () => false },
		// `old` is a session from an earlier room (#4663).
		singers: {
			bySessionToken: (t?: string) =>
				t === 'guest' ? { id: 'g1', roomId: 'room-now' } : t === 'old' ? { id: 'g0', roomId: 'room-before' } : undefined
		},
		activeRoomId: 'room-now',
		nights: { closedAt: () => null },
		state: new AuthoritativeState(),
		rooms: { host: () => null },
		publish: () => {},
		syncRoom: () => void synced.push('sync'),
		now: () => clock.now
	};
	app.media.upsert(song);
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const admin = jar({ [ADMIN_COOKIE]: hostKey.open(T0) });
	return { app, admin, song, synced, clock };
}

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set() {}, delete() {} });

function call(
	handler: (e: never) => unknown,
	method: string,
	path: string,
	cookies: ReturnType<typeof jar>,
	body?: unknown
) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	const mediaId = url.pathname.split('/')[4] ?? '';
	return handler(routeEvent({ request, url, cookies, params: { mediaId } }) as never) as Promise<Response>;
}

async function data<T>(res: Response): Promise<T> {
	const body = (await res.json()) as { data: T };
	expect(res.status, JSON.stringify(body)).toBe(200);
	return body.data;
}

const AT = '/api/admin/library/m1';
const put = (admin: ReturnType<typeof jar>, body: unknown) => call(save, 'PUT', `${AT}/lyrics`, admin, body);

describe('GET /api/admin/library/{mediaId} (A-12)', () => {
	it('answers the song, its shown lyrics with their source and the others, and its open reports', async () => {
		const { app, admin } = await boot();
		new LyricsReports(app.db).open('m1', { singerId: 's1', name: 'Ana' } as never, 'words', 'line 2 is wrong', T0);
		const d = await data<LibraryDetail>(await call(detail, 'GET', AT, admin));
		expect(d.song).toMatchObject({ id: 'm1', title: 'Valerie' });
		expect(d).toMatchObject({ state: 'ready', kept: false, sung: 0, madeWith: null });
		// Every file a delete would free, at 1 MB each from the stub store.
		expect(d.sizeMb).toBeGreaterThanOrEqual(1);
		expect(d.lyrics).toEqual({
			source: 'lrclib',
			candidates: ['lrclib', 'asr'],
			offsetMs: 0,
			lineCount: 3,
			lines: [
				{ index: 0, text: 'Well sometimes I go out', startMs: 0, endMs: 1500 },
				{ index: 1, text: 'by myself', startMs: 2000, endMs: 3500 },
				{ index: 2, text: 'and I look across the water', startMs: 4000, endMs: 5500 }
			],
			rev: 0,
			note: null
		});
		expect(d.reports.map((r) => r.kind)).toEqual(['words']);
		expect(d.remakeOptions).toEqual([{ id: 'default', label: 'Default profile' }]);
		expect((await call(detail, 'GET', '/api/admin/library/m9', admin)).status).toBe(404);
	});

	it('#3544: a song with no lyrics says why (the latest align note), and takes a pasted sheet', async () => {
		const { app, admin, song } = await boot();
		Object.assign(song, { lyricsRef: undefined, lyricsCandidates: [] });
		const align = (finishedAt: number, lyricsNote: string | null) =>
			({ jobType: 'align', finishedAt, lyricsNote }) as JobAttempt;
		app.attempts.byMedia = () => [align(1, 'asr-babble'), align(2, 'asr-offline')];
		let d = await data<LibraryDetail>(await call(detail, 'GET', AT, admin));
		expect(d.lyrics).toMatchObject({ lineCount: 0, lines: [], note: 'asr-offline' });
		// A note core doesn't know is no reason.
		app.attempts.byMedia = () => [align(3, 'something-else')];
		d = await data<LibraryDetail>(await call(detail, 'GET', AT, admin));
		expect(d.lyrics.note).toBeNull();

		const pasted = [
			{ index: 0, text: 'Sweet Caroline' },
			{ index: 1, text: 'Good times never seemed so good' }
		];
		expect(await data<LyricsSaveAnswer>(await put(admin, { rev: 0, lines: pasted }))).toMatchObject({
			lineCount: 2,
			rev: 1
		});
		expect(song.lyricsOverrideText).toBe('Sweet Caroline\nGood times never seemed so good');
	});
});

describe('PUT …/lyrics and POST …/lyrics/undo (D-46)', () => {
	it('line edits by index: a line changed, one added past the end, one dropped; re-timed, reports closed', async () => {
		const { app, admin, song } = await boot();
		new LyricsReports(app.db).open('m1', { singerId: 's1', name: 'Ana' } as never, 'words', null, T0);
		const out = await data<LyricsSaveAnswer>(
			await put(admin, {
				rev: 0,
				lines: [
					{ index: 1, text: '' },
					{ index: 0, text: 'Well sometimes I go out ' },
					{ index: 3, text: 'and I wonder' }
				]
			})
		);
		expect(out).toMatchObject({ lineCount: 3, rev: 1, undoMs: 10_000 });
		expect(song.lyricsOverrideText).toBe('Well sometimes I go out\nand I look across the water\nand I wonder');
		expect(app.jobs.findLive('m1', 'align')).not.toBeNull();
		expect(new LyricsReports(app.db).listOpen()).toEqual([]);
		// A second admin still on rev 0 is refused, and nothing changes.
		const stale = await put(admin, { rev: 0, lines: [{ index: 0, text: 'x' }] });
		expect(stale.status).toBe(409);
		expect(await stale.json()).toMatchObject({ code: 'stale', detail: { reason: 'stale' } });
		expect(song.lyricsEditRev).toBe(1);

		// Undo inside the window puts the picked words back, once.
		expect(await data(await call(undo, 'POST', `${AT}/lyrics/undo`, admin, { undo: out.undo }))).toEqual({});
		expect(song.lyricsOverrideText).toBeUndefined();
		expect(song.lyricsEditRev).toBe(2);
		expect((await call(undo, 'POST', `${AT}/lyrics/undo`, admin, { undo: out.undo })).status).toBe(410);
	});

	it('a source pick re-times the stored words from there; a source the song lacks is 409', async () => {
		const { admin, song } = await boot();
		const out = await data<LyricsSaveAnswer>(await put(admin, { source: 'asr' }));
		expect(song.lyricsOverrideRef).toBe(ASR);
		expect(out).toMatchObject({ lineCount: 2, rev: 1 });
		const none = await put(admin, { source: 'captions' });
		expect(none.status).toBe(409);
		expect(await none.json()).toMatchObject({ detail: { reason: 'unknown-candidate' } });
	});

	it('the nudge moves every word with no re-time, closes the reports, and its undo puts the old nudge back', async () => {
		const { app, admin, song, synced } = await boot();
		new LyricsReports(app.db).open('m1', { singerId: 's1', name: 'Ana' } as never, 'timing', null, T0);
		const out = await data<LyricsSaveAnswer>(await put(admin, { offsetMs: -230 }));
		// #4994: "Words come in early" is fixed by the nudge alone.
		expect(new LyricsReports(app.db).listOpen()).toEqual([]);
		expect(song.lyricsOffsetMs).toBe(-250);
		expect(song.lyricsEditRev ?? 0).toBe(0);
		expect(out).toMatchObject({ lineCount: 3, rev: 0 });
		expect(synced.length).toBeGreaterThan(0);
		await data(await call(undo, 'POST', `${AT}/lyrics/undo`, admin, { undo: out.undo }));
		expect(song.lyricsOffsetMs).toBe(0);
	});

	it("the undo is refused past 10 s, and 409 once someone else's save moved the rev", async () => {
		const { admin, clock } = await boot();
		const first = await data<LyricsSaveAnswer>(await put(admin, { offsetMs: 100 }));
		clock.now += 10_001;
		const late = await call(undo, 'POST', `${AT}/lyrics/undo`, admin, { undo: first.undo });
		expect(late.status).toBe(410);
		expect(await late.json()).toMatchObject({ code: 'undo_expired' });

		const mine = await data<LyricsSaveAnswer>(await put(admin, { source: 'asr' }));
		await data(await put(admin, { source: 'lrclib' }));
		expect((await call(undo, 'POST', `${AT}/lyrics/undo`, admin, { undo: mine.undo })).status).toBe(409);
	});

	it("#4663: a save's re-time and its undo's are credited to the admin's singer only when joined in this room", async () => {
		// `guest` is the CONTROL: the same admin joined here is credited.
		for (const [session, credited] of [
			['old', null],
			['guest', 'g1']
		] as const) {
			const { app, admin } = await boot();
			const as = jar({ [ADMIN_COOKIE]: admin.get(ADMIN_COOKIE)!, [SESSION_COOKIE]: session });
			const retimed = () => {
				const job = app.jobs.findLive('m1', 'align')!;
				app.jobs.cancel(job.id, T0);
				return job.singerId;
			};
			const edit = async (rev: number, text: string) =>
				data<LyricsSaveAnswer>(await put(as, { rev, lines: [{ index: 0, text }] }));
			await edit(0, 'first');
			expect(retimed(), session).toBe(credited);
			// Undo of a second edit puts the first edit's words back, no longer stored, so they are re-timed too.
			const second = await edit(1, 'second');
			retimed();
			await data(await call(undo, 'POST', `${AT}/lyrics/undo`, as, { undo: second.undo }));
			expect(retimed(), `${session}: the undo`).toBe(credited);
		}
	});

	it('every wrong shape is 400 bad_request, and nothing changes', async () => {
		const { admin, song } = await boot();
		for (const body of [
			{},
			{ source: 'lyrics' },
			{ offsetMs: 5_001 },
			{ offsetMs: '50' },
			{ lines: [] },
			{ lines: 'a list' },
			{ lines: [{ index: -1, text: 'x' }] },
			{ lines: [{ index: 0, text: 'x'.repeat(301) }] },
			{ lines: [{ index: 9, text: 'past the end' }] },
			{ source: 'asr', lines: [{ index: 0, text: 'x' }] },
			{ offsetMs: 0, rev: 'one' }
		])
			expect((await put(admin, body)).status, JSON.stringify(body)).toBe(400);
		expect((await call(undo, 'POST', `${AT}/lyrics/undo`, admin, {})).status).toBe(400);
		expect(song.lyricsEditRev ?? 0).toBe(0);
		expect(song.lyricsOffsetMs ?? 0).toBe(0);
	});

	it('no admin session is 401 not_joined, and a joined guest 403 admin_only', async () => {
		await boot();
		for (const [cookies, status, code] of [
			[jar({}), 401, 'not_joined'],
			[jar({ [SESSION_COOKIE]: 'guest' }), 403, 'admin_only']
		] as const)
			for (const res of [
				await call(detail, 'GET', AT, cookies),
				await put(cookies, { offsetMs: 0 }),
				await call(undo, 'POST', `${AT}/lyrics/undo`, cookies, { undo: 'x' })
			]) {
				expect(res.status).toBe(status);
				expect(await res.json()).toMatchObject({ code });
			}
	});
});

it('applyEdits adds only at the end, and leaves untouched lines as they were', () => {
	expect(
		applyEdits(
			['a', 'b'],
			[
				{ index: 2, text: 'c' },
				{ index: 3, text: 'd' }
			]
		)
	).toEqual(['a', 'b', 'c', 'd']);
	expect(applyEdits(['a', 'b'], [{ index: 3, text: 'd' }])).toBeNull();
});

it('the old lyrics paths are deleted, with no alias left behind (D-46)', async () => {
	const { existsSync } = await import('node:fs');
	const { at } = await import('$test');
	for (const old of ['lyrics-edit', 'lyrics-reselect'])
		expect(existsSync(at(`src/routes/api/admin/library/${old}`)), old).toBe(false);
});
