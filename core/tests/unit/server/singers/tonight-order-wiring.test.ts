// #3954, on the real getApp() wiring: the room's order reads tonight's roster, so a singer who sang tonight and has
// nothing queued keeps their sing-history when they add, as phones (and main's full roster) order them.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_SONG_PROFILE, type QueueEntry } from '$lib/contract';

const saved = { data: process.env.DATA_DIR, media: process.env.MEDIA_DIR };
const root = mkdtempSync(join(tmpdir(), 'enc-3954-'));
process.env.DATA_DIR = join(root, 'data');
process.env.MEDIA_DIR = join(root, 'media');

const { getApp } = await import('$lib/server/app');
const APP_KEY = Symbol.for('encore.app');
const g = globalThis as Record<PropertyKey, unknown>;
const before = g[APP_KEY];

afterAll(() => {
	if (before === undefined) delete g[APP_KEY];
	else g[APP_KEY] = before;
	for (const [key, value] of [
		['DATA_DIR', saved.data],
		['MEDIA_DIR', saved.media]
	] as const)
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	rmSync(root, { recursive: true, force: true });
});

const turn = (id: string, singerId: string, addedAt: number): QueueEntry =>
	({ id, mediaId: 'm1', singerId, status: 'queued', rotationSeq: -1, addedAt }) as QueueEntry;

test('least-recently-sung: Bea sang after Ann, has nothing queued, adds; Ann still goes first', () => {
	delete g[APP_KEY];
	const app = getApp();
	const room = app.activeRoomId;
	app.settings.setRoom({ queueOrder: 'least-recently-sung' }, room);
	const t = app.now();
	app.rooms.start(room, t);
	const ann = app.singers.create('Ann', 1, t + 1, room);
	const bea = app.singers.create('Bea', 2, t + 2, room);
	app.singers.markSang(ann.id, t + 10);
	app.singers.markSang(bea.id, t + 20);
	app.presence.connect(ann.id, t + 30);
	app.presence.connect(bea.id, t + 30);
	// The row the turns name, so the write-behind flush lands instead of retrying into later files (#5648).
	app.media.upsert({
		id: 'm1',
		source: 'youtube',
		sourceRef: 'm1',
		title: 'Song',
		durationSec: 120,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		songProfile: EMPTY_SONG_PROFILE
	});

	app.state.applyQueueOp({ op: 'line.add', entry: turn('a1', ann.id, t + 40) });
	app.state.applyQueueOp({ op: 'line.add', entry: turn('b1', bea.id, t + 41) });
	// Read as never sung, Bea would jump ahead of Ann.
	expect(app.state.entries.map((e) => e.singerId)).toEqual([ann.id, bea.id]);
	expect(() => app.state.flushNow()).not.toThrow();
});
