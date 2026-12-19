// #5428 slice 4: the line is written as a row diff, at once or at the end of its command's one transaction.
import { expect, spyOn, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { hydrate } from '$lib/server/db/migrate';
import { AuthoritativeState } from '$lib/server/state/store';
import { sqlitePersistence } from '$lib/server/state/persistence-repository';
import { media } from '$lib/server/db/schema';
import { ulid, type QueueEntry } from '$lib/contract';

const ROOM = 'test-room';
const entry = (singerId: string, addedAt: number): QueueEntry => ({
	id: ulid(addedAt),
	mediaId: 'm-' + singerId + addedAt,
	singerId,
	status: 'queued',
	rotationSeq: -1,
	addedAt
});

function room(retryMs = 10_000) {
	const db = seedRows(migratedDb(), { media: ['m-a1', 'm-b2', 'm-c3'], rooms: [ROOM] });
	const state = new AuthoritativeState(sqlitePersistence(db, ROOM), retryMs);
	return { db, state };
}

/** The writes `run` makes, by kind: the SQL each statement it prepares starts with. */
function writesOf(db: ReturnType<typeof migratedDb>, run: () => void): string[] {
	const client = (db as unknown as { $client: Database }).$client;
	const prepare = client.prepare.bind(client);
	const query = client.query.bind(client);
	const seen: string[] = [];
	const count = (sql: string) => {
		const kind = /^\s*(insert|delete|update)(?:\s+into|\s+from)?\s+"(\w+)"/i.exec(sql);
		if (kind) seen.push(`${kind[1]!.toLowerCase()} ${kind[2]}`);
	};
	client.prepare = ((sql: string, ...rest: unknown[]) => (count(sql), prepare(sql, ...(rest as [])))) as typeof prepare;
	client.query = ((sql: string) => (count(sql), query(sql))) as typeof query;
	try {
		run();
	} finally {
		client.prepare = prepare;
		client.query = query;
	}
	return seen;
}

const onDisk = (db: ReturnType<typeof migratedDb>) => hydrate(db, ROOM).entries.map((e) => e.id);
const titles = (db: ReturnType<typeof migratedDb>) =>
	db
		.select()
		.from(media)
		.all()
		.map((m) => m.title);

test('a change is on disk at once, with no timer to wait for', () => {
	const { db, state } = room();
	state.applyQueueOp({ op: 'line.add', entry: entry('a', 1) });
	expect(onDisk(db)).toEqual(state.entries.map((e) => e.id));
});

test("after the first write, a change to one turn writes that turn's row only", () => {
	const { db, state } = room();
	for (const at of [1, 2, 3]) state.applyQueueOp({ op: 'line.add', entry: entry('abc'[at - 1]!, at) });
	const [, second] = state.entries;
	// A key change touches one turn: one update, and the playback row, unchanged, is not written.
	const one = writesOf(db, () =>
		state.applyQueueOp({ op: 'turn.prefs', id: second!.id, keyShift: 2, guideLevel: null })
	);
	expect(one).toEqual(['update queue_entries']);
	const gone = writesOf(db, () => state.applyQueueOp({ op: 'line.remove', id: second!.id }));
	expect(gone.filter((w) => w.startsWith('delete'))).toEqual(['delete queue_entries']);
	expect(onDisk(db).sort()).toEqual(state.entries.map((e) => e.id).sort());
	expect(hydrate(db, ROOM).entries.find((e) => e.id === second!.id)).toBeUndefined();
});

test("a turn id another room holds never overwrites that room's row; this room's write fails safe", () => {
	const db = seedRows(migratedDb(), { media: ['m-a1', 'm-b2'], rooms: [ROOM, 'room-b'] });
	const a = new AuthoritativeState(sqlitePersistence(db, ROOM), 10_000);
	const b = new AuthoritativeState(sqlitePersistence(db, 'room-b'), 10_000);
	const mine = entry('a', 1);
	a.applyQueueOp({ op: 'line.add', entry: mine });
	const realError = console.error;
	console.error = () => {};
	try {
		// Ids are minted by clients: room B adding the same id is refused, and retried, not written over A's.
		b.applyQueueOp({ op: 'line.add', entry: { ...mine, mediaId: 'm-b2' } });
		// B's next write, a change to that turn, is refused the same way.
		b.applyQueueOp({ op: 'turn.prefs', id: mine.id, keyShift: 3, guideLevel: null });
		// B gives the turn up, so its retry lands and stops: left failing, it would retry and log into later test files.
		b.hydrate([], null);
		b.flushNow();
	} finally {
		console.error = realError;
	}
	const [kept] = hydrate(db, ROOM).entries;
	expect(kept).toMatchObject({ id: mine.id, mediaId: 'm-a1' });
	expect(kept!.keyShift ?? 0).toBe(0);
	expect(hydrate(db, 'room-b').entries).toEqual([]);
});

test("a command's writes and its line land together, once, at the end of its transaction", () => {
	const { db, state } = room();
	const writes = writesOf(db, () =>
		state.atomically(() => {
			state.applyQueueOp({ op: 'line.add', entry: entry('a', 1) });
			// Nested: joins the outer one, so nothing is written until it ends.
			state.atomically(() => state.setPlayback({ currentEntryId: state.entries[0]!.id }));
			expect(onDisk(db)).toEqual([]);
		})
	);
	expect(writes.filter((w) => w === 'insert queue_entries')).toHaveLength(1);
	expect(onDisk(db)).toEqual(state.entries.map((e) => e.id));
	expect(hydrate(db, ROOM).playback?.currentEntryId).toBe(state.entries[0]!.id);
});

test("a failed line write inside a command throws nothing: the command's own write lands, the line is retried", async () => {
	const db = seedRows(migratedDb(), { media: ['m-a1'], rooms: [ROOM] });
	const sink = sqlitePersistence(db, ROOM);
	let failuresLeft = 1;
	const state = new AuthoritativeState(
		{
			atomic: sink.atomic,
			persist: (snap) => {
				if (failuresLeft-- > 0) throw new Error('SQLITE_FULL: database or disk is full');
				sink.persist(snap);
			}
		},
		5
	);
	const realError = console.error;
	console.error = () => {};
	try {
		// A stage timer runs like this: a throw out of it would be uncaught, and end the party.
		state.atomically(() => {
			state.applyQueueOp({ op: 'line.add', entry: entry('a', 1) });
			db.update(media).set({ title: 'kept' }).run();
		});
		expect(titles(db)).toContain('kept');
		expect(onDisk(db)).toEqual([]);
		await Bun.sleep(40);
	} finally {
		console.error = realError;
	}
	expect(onDisk(db)).toEqual(state.entries.map((e) => e.id));
});

test('a command that throws leaves the database and the line in memory as they were, and sends nothing', async () => {
	const { db, state } = room(5);
	state.applyQueueOp({ op: 'line.add', entry: entry('a', 1) });
	const before = { entries: state.entries, playback: state.playback, rev: state.rev };
	const sent: string[] = [];
	const logged: string[] = [];
	const err = spyOn(console, 'error').mockImplementation((line: unknown) => void logged.push(String(line)));
	expect(() =>
		state.atomically(() => {
			state.applyQueueOp({ op: 'line.add', entry: entry('b', 2) });
			state.setPlayback({ currentEntryId: state.entries[0]!.id, isPlaying: true });
			state.afterCommit(() => sent.push('broadcast'));
			// #5725: memory outside the store goes back too, newest first.
			state.onRollback(() => sent.push('undo 1'));
			// One undo that throws stops neither the others nor the restore, and the command's error is the one thrown.
			state.onRollback(() => {
				throw new Error('undo broke');
			});
			state.onRollback(() => sent.push('undo 2'));
			// A callback's own write, as a sung record or a job is.
			db.update(media).set({ title: 'changed' }).run();
			throw new Error('part-way');
		})
	).toThrow('part-way');
	err.mockRestore();
	expect(logged).toHaveLength(1);
	expect(logged[0]).toContain('[state] undoing a command that threw');
	expect(logged[0]).toContain('undo broke');
	expect(onDisk(db)).toHaveLength(1);
	expect(titles(db)).not.toContain('changed');
	// #5428 slice 6: memory is rolled back with the disk, and what waited for the commit is dropped.
	expect({ entries: state.entries, playback: state.playback, rev: state.rev }).toEqual(before);
	expect(sent).toEqual(['undo 2', 'undo 1']);
	sent.length = 0;
	await Bun.sleep(40);
	expect(onDisk(db)).toEqual(before.entries.map((e) => e.id));
	// The next command's own runs after its commit, and the dropped one never does.
	state.atomically(() => {
		state.applyQueueOp({ op: 'line.add', entry: entry('c', 3) });
		state.afterCommit(() => sent.push(`after ${onDisk(db).length}`));
		// A command that commits never runs its undo.
		state.onRollback(() => sent.push('undo 3'));
		expect(sent).toEqual([]);
	});
	expect(sent).toEqual(['after 2']);
});
