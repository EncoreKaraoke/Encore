// #5228: an install made before the op ledger went on disk boots as it is, with no reset. The ledger is a sidecar
// beside encore.sqlite, made on first boot; the schema baseline is untouched, so the database's own rows stay.
import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-opboot-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

afterAll(() => {
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

test('an existing database boots with no reset, keeps its rows, and gets an empty op ledger beside it', async () => {
	const { openDb, defaultDbPath } = await import('$lib/server/db');
	const { runMigrations } = await import('$lib/server/db/migrate');
	// The install as it was: its database made and its room in it, no sidecar.
	const before = openDb(defaultDbPath());
	runMigrations(before.db);
	const { RoomRepository } = await import('$lib/server/rooms/repository');
	const roomId = new RoomRepository(before.db).ensureActive(1).id;
	before.sqlite.close();
	expect(existsSync(join(dataDir, 'op-ledger.sqlite'))).toBe(false);

	const { getApp } = await import('$lib/server/app');
	const { createTvChannel } = await import('$lib/server/ws/tv');
	const { createRoomChannel } = await import('$lib/server/ws/room');
	const app = getApp();
	// The same room, so the ledger's keys (room, singer, opId) are the ones the old core wrote.
	expect(app.activeRoomId).toBe(roomId);
	const room = createRoomChannel(app, createTvChannel(app));
	expect(existsSync(join(dataDir, 'op-ledger.sqlite'))).toBe(true);
	room.flushOps();
	app.state.hydrate([], null);
});
