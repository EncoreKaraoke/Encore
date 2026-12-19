// ENC-API-146 (D-46 edge case): a deleted song's open lyrics reports close with it, once its Undo window has closed
// and the delete has really run, through the real app's delete runner. Another song's reports stay open.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media } from '$lib/contract';

const saved = { data: process.env.DATA_DIR, media: process.env.MEDIA_DIR };
const root = mkdtempSync(join(tmpdir(), 'enc-146-reports-'));
process.env.DATA_DIR = join(root, 'data');
process.env.MEDIA_DIR = join(root, 'media');

const { getApp } = await import('$lib/server/app');
const { LyricsReports } = await import('$lib/server/songs/lyrics-reports-repository');
const { adminSnapshot } = await import('$lib/server/admin/snapshot');
const { participants } = await import('$lib/server/db/schema');
const APP_KEY = Symbol.for('encore.app');
let restore = () => {};

afterAll(() => {
	restore();
	for (const [key, value] of [
		['DATA_DIR', saved.data],
		['MEDIA_DIR', saved.media]
	] as const)
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	rmSync(root, { recursive: true, force: true });
});

const song = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 200,
	stemStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`
});

test("a finished delete closes the song's open reports, and only that song's", async () => {
	// The app is a process-wide singleton: one an earlier file built would carry its own data folder, so this test
	// builds its own over the temp one and puts the earlier one back after.
	const g = globalThis as Record<PropertyKey, unknown>;
	const before = g[APP_KEY];
	delete g[APP_KEY];
	const app = getApp();
	restore = () => {
		if (before === undefined) delete g[APP_KEY];
		else g[APP_KEY] = before;
	};
	for (const id of ['gone', 'kept']) {
		const m = song(id);
		app.media.upsert(m);
		app.mediaById.set(id, m);
	}
	const reports = new LyricsReports(app.db);
	app.db
		.insert(participants)
		.values({ id: 's-ana', displayName: 'Ana', slot: 6, sessionToken: 'h-ana', joinedAt: 0, roomId: app.activeRoomId })
		.run();
	const ana = { singerId: 's-ana', name: 'Ana' } as never;
	expect(reports.open('gone', ana, 'words', null, app.now())).toBe('ok');
	expect(reports.open('kept', ana, 'timing', null, app.now())).toBe('ok');
	// A-11's inbox draws the reporter in their own colour.
	expect(reports.listOpen()[0]!.by).toMatchObject({ name: 'Ana', slot: 6 });

	app.pendingDeletes.schedule('gone');
	// Inside the window nothing is closed: an Undo would bring the song back with its reports.
	expect(
		reports
			.listOpen()
			.map((r) => r.mediaId)
			.sort()
	).toEqual(['gone', 'kept']);
	// Shutdown's flush runs the waiting delete now, through the same runner the timer uses.
	expect(await app.pendingDeletes.flush()).toEqual([]);
	expect(app.mediaById.has('gone')).toBe(false);
	expect(reports.listOpen().map((r) => r.mediaId)).toEqual(['kept']);
	// The admin snapshot's count (A-11's view chip and nav badge) follows.
	expect(reports.countOpen()).toBe(1);
	expect(adminSnapshot(app, { via: 'key' } as never).openReports).toBe(1);
});

test("#3908: a merge's dropped song closes its open reports too; the kept song's stay open", async () => {
	const { getApp: live, mergeSongsNow } = await import('$lib/server/app');
	const app = live();
	for (const id of ['dupe', 'keeper']) {
		// A merge takes library songs only: ready to sing, lyrics included.
		const m: Media = { ...song(id), lyricsStatus: 'ready' };
		app.media.upsert(m);
		app.mediaById.set(id, m);
	}
	const reports = new LyricsReports(app.db);
	const ana = { singerId: 's-ana', name: 'Ana' } as never;
	expect(reports.open('dupe', ana, 'words', null, app.now())).toBe('ok');
	expect(reports.open('keeper', ana, 'words', null, app.now())).toBe('ok');
	await mergeSongsNow(app, 'keeper', 'dupe');
	expect(app.mediaById.has('dupe')).toBe(false);
	expect(
		reports
			.listOpen()
			.map((r) => r.mediaId)
			.sort()
	).toEqual(['keeper', 'kept']);
});
