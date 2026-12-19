// Migrate a temp db and round-trip one row of each table.
import { test, expect } from 'bun:test';
import { openDb } from '$lib/server/db/index';
import { runMigrations, hydrate } from '$lib/server/db/migrate';
import { seedRows } from '$lib/server/db/test-db';
import {
	rooms,
	participants,
	people,
	media,
	queueEntries,
	playbackState,
	jobs,
	jobAttempts,
	roomSettings,
	performances
} from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { sqlitePersistence } from '$lib/server/state/persistence-repository';
import type { PlaybackState, QueueEntry } from '$lib/contract';

test('migrations create all tables and every entity round-trips', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);

	const now = 1_700_000_000_000;

	db.insert(rooms).values({ id: 'room1', code: 'PARTY', createdAt: now }).run();
	db.insert(participants)
		.values({ id: 's1', displayName: 'Maya', slot: 1, sessionToken: 'tok', joinedAt: now, roomId: 'room1' })
		.run();
	db.insert(media)
		.values({
			id: 'm1',
			source: 'youtube',
			sourceRef: 'abc',
			title: 'Take On Me',
			durationSec: 225,
			stemStatus: 'none'
		})
		.run();
	db.insert(queueEntries)
		.values({
			id: 'q1',
			mediaId: 'm1',
			singerId: 's1',
			status: 'queued',
			rotationSeq: 0,
			addedAt: now,
			roomId: 'room1'
		})
		.run();
	db.insert(playbackState).values({ roomId: 'room1', currentEntryId: 'q1', positionSec: 0, isPlaying: false }).run();
	db.insert(jobs)
		.values({
			id: 'j1',
			mediaId: 'm1',
			jobType: 'stems',
			status: 'queued',
			priority: 0,
			createdAt: now,
			updatedAt: now
		})
		.run();

	expect(db.select().from(rooms).all()).toHaveLength(1);
	expect(db.select().from(participants).all()[0]!.displayName).toBe('Maya');
	expect(db.select().from(jobs).all()[0]!.jobType).toBe('stems');

	const { entries, playback } = hydrate(db, 'room1');
	expect(entries).toHaveLength(1);
	expect(entries[0]!.id).toBe('q1');
	expect(playback?.currentEntryId).toBe('q1');
});

// #5429: the database holds a participant's links, not the code.
test('a participant needs its room; deleting the person leaves a guest, deleting the room takes the row', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	const row = { displayName: 'Maya', slot: 1, joinedAt: 1, roomId: 'room1' };
	expect(() =>
		db
			.insert(participants)
			.values({ ...row, id: 's0', sessionToken: 't0' })
			.run()
	).toThrow(/FOREIGN KEY/);

	db.insert(rooms).values({ id: 'room1', code: 'PARTY', createdAt: 1 }).run();
	db.insert(people).values({ id: 'p1', displayName: 'Maya', slot: 1, createdAt: 1 }).run();
	db.insert(participants)
		.values({ ...row, id: 's1', sessionToken: 't1', personId: 'p1' })
		.run();
	db.delete(people).run();
	expect(db.select().from(participants).all()[0]!.personId).toBeNull();
	db.delete(rooms).run();
	expect(db.select().from(participants).all()).toEqual([]);
});

// #5429: a turn is its singer's and, once kept, its person's (Delete me); a partner going only blanks their column.
test('a performance goes with its singer or its person; its partner going leaves it, blanked', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	db.insert(rooms).values({ id: 'room1', code: 'PARTY', createdAt: 1 }).run();
	db.insert(people).values({ id: 'p1', displayName: 'Maya', slot: 1, createdAt: 1 }).run();
	for (const id of ['s1', 's2'])
		db.insert(participants)
			.values({ id, displayName: id, slot: 1, sessionToken: id, joinedAt: 1, roomId: 'room1' })
			.run();
	seedRows(db, { nights: ['n1'], room: 'room1' });
	const turn = { roomId: 'room1', nightId: 'n1', mediaId: 'm1', startedAt: 1, endedAt: 2, end: 'finished' as const };
	expect(() =>
		db
			.insert(performances)
			.values({ ...turn, id: 'x', singerId: 'nobody', entryId: 'e0' })
			.run()
	).toThrow(/FOREIGN KEY/);
	db.insert(performances)
		.values([
			{ ...turn, id: 'a', singerId: 's1', personId: 'p1', partnerSingerId: 's2', entryId: 'e1' },
			{ ...turn, id: 'b', singerId: 's1', partnerSingerId: 's2', entryId: 'e2' }
		])
		.run();
	const rows = () => db.select().from(performances).all();
	db.delete(participants).where(eq(participants.id, 's2')).run();
	expect(rows().map((r) => [r.id, r.partnerSingerId])).toEqual([
		['a', null],
		['b', null]
	]);
	db.delete(people).run();
	expect(rows().map((r) => r.id)).toEqual(['b']);
	db.delete(participants).run();
	expect(db.select().from(performances).all()).toEqual([]);
});

test('media defaults: stemStatus none', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	db.insert(media).values({ id: 'm2', source: 'local', sourceRef: 'f.mp4', title: 'X', durationSec: 100 }).run();
	const row = db.select().from(media).all()[0]!;
	expect(row.stemStatus).toBe('none');
});

// media.lyrics_override_ref arrives via migration 0010, defaults null, and round-trips a stored ref.
test('media.lyrics_override_ref defaults null and round-trips a stored ref', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	const cols = (sqlite.query('PRAGMA table_info(media)').all() as { name: string }[]).map((c) => c.name);
	expect(cols).toContain('lyrics_override_ref'); // the migration added it
	db.insert(media).values({ id: 'o0', source: 'youtube', sourceRef: 'a', title: 'A', durationSec: 200 }).run();
	db.insert(media)
		.values({
			id: 'o1',
			source: 'youtube',
			sourceRef: 'b',
			title: 'B',
			durationSec: 200,
			lyricsOverrideRef: 'derived/lyrics/o1-manual-word.json'
		})
		.run();
	const byId = new Map(
		db
			.select()
			.from(media)
			.all()
			.map((r) => [r.id, r.lyricsOverrideRef])
	);
	expect(byId.get('o0')).toBeNull(); // no override
	expect(byId.get('o1')).toBe('derived/lyrics/o1-manual-word.json');
});

// media.lyrics_override_text arrives via migration 0011, defaults null, and round-trips the words behind a pasted
// override — the column that makes a paste survive a restart between enqueue and dispatch, where `assignParams`
// re-derives the align job's `pinnedText` from this row, newlines and all.
test('media.lyrics_override_text defaults null and round-trips pasted words', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	const cols = (sqlite.query('PRAGMA table_info(media)').all() as { name: string }[]).map((c) => c.name);
	expect(cols).toContain('lyrics_override_text'); // the migration added it
	db.insert(media).values({ id: 't0', source: 'youtube', sourceRef: 'a', title: 'A', durationSec: 200 }).run();
	db.insert(media)
		.values({
			id: 't1',
			source: 'youtube',
			sourceRef: 'b',
			title: 'B',
			durationSec: 200,
			lyricsOverrideRef: 'derived/lyrics/t1-manual-word.json',
			lyricsOverrideText: 'hello darkness my old friend\nive come to talk with you again'
		})
		.run();
	const byId = new Map(
		db
			.select()
			.from(media)
			.all()
			.map((r) => [r.id, r.lyricsOverrideText])
	);
	expect(byId.get('t0')).toBeNull(); // no pasted text — a ref pick, or no pin at all
	expect(byId.get('t1')).toBe('hello darkness my old friend\nive come to talk with you again');
});

// The room_settings.lyrics_ball COLUMN default is 'off'. This pins the SQLite default itself: a raw insert
// omitting lyrics_ball must read back 'off'. The app read path never hits it, so this guards the migration /
// hand-edited-DB path it governs.
test('room_settings column defaults: lyrics_ball is off', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	seedRows(db, { rooms: ['r1'] });
	db.insert(roomSettings).values({ roomId: 'r1' }).run();
	const row = db.select().from(roomSettings).all()[0]!;
	expect(row.lyricsBall).toBe('off');
});

// job_attempts.selection must arrive as an INCREMENTAL migration (0001), not an edit to the baseline: drizzle
// replays only migrations it has not recorded, so editing 0000 in place makes an existing DB replay the baseline
// and throw on CREATE TABLE of an already-existing table — an availability failure.
test('job_attempts.selection is added by migration and round-trips', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	seedRows(db, { media: ['m1'] });

	const cols = (sqlite.query('PRAGMA table_info(job_attempts)').all() as { name: string }[]).map((c) => c.name);
	expect(cols).toContain('selection');

	const now = 1_700_000_000_000;
	const rec = JSON.stringify({
		baselineFallback: false,
		winnerSuspect: false,
		winnerScore: 0.94,
		choices: [{ textSource: 'lrclib', chosen: 'v1', decidedBy: 'agreement', votes: 2, rejected: [] }]
	});
	db.insert(jobAttempts)
		.values({
			id: 'a1',
			jobId: 'j1',
			mediaId: 'm1',
			processingId: 'c1',
			jobType: 'align',
			attempt: 1,
			enqueuedAt: now,
			selection: rec
		})
		.run();
	const [row] = db.select().from(jobAttempts).all();
	expect(row.selection).toBe(rec);
	db.insert(jobAttempts)
		.values({
			id: 'a2',
			jobId: 'j2',
			mediaId: 'm1',
			processingId: 'c1',
			jobType: 'stems',
			attempt: 1,
			enqueuedAt: now
		})
		.run();
	const a2 = db
		.select()
		.from(jobAttempts)
		.all()
		.find((r) => r.id === 'a2')!;
	expect(a2.selection).toBeNull();
});

// playback_state is KEYED BY ROOM: without the `room_id` primary key the second insert collides, so hydrate can
// only ever return one room's playback.
test('two rooms hold independent playback state, keyed by room_id', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	const now = 1_700_000_000_000;

	db.insert(rooms).values({ id: 'roomA', code: 'AAAAAA', createdAt: now }).run();
	db.insert(rooms).values({ id: 'roomB', code: 'BBBBBB', createdAt: now }).run();

	db.insert(playbackState)
		.values({ roomId: 'roomA', currentEntryId: 'entryA', positionSec: 12, isPlaying: true, keyShift: 2 })
		.run();
	db.insert(playbackState)
		.values({ roomId: 'roomB', currentEntryId: 'entryB', positionSec: 99, isPlaying: false, keyShift: -3 })
		.run();

	expect(db.select().from(playbackState).all()).toHaveLength(2);

	const a = hydrate(db, 'roomA').playback;
	const b = hydrate(db, 'roomB').playback;
	expect(a?.currentEntryId).toBe('entryA');
	expect(a?.positionSec).toBe(12);
	expect(a?.isPlaying).toBe(true);
	expect(a?.keyShift).toBe(2);
	expect(b?.currentEntryId).toBe('entryB');
	expect(b?.positionSec).toBe(99);
	expect(b?.isPlaying).toBe(false);
	expect(b?.keyShift).toBe(-3);
});

// queue_entries is KEYED BY ROOM, via the `room_id` column plus write-behind and boot-hydrate both scoping by it.
// Without it, hydrate(roomA)/hydrate(roomB) each return BOTH rooms' entries.
test('two rooms hold independent queues, keyed by room_id (persist + hydrate)', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	const now = 1_700_000_000_000;
	db.insert(rooms).values({ id: 'roomA', code: 'AAAAAA', createdAt: now }).run();
	db.insert(rooms).values({ id: 'roomB', code: 'BBBBBB', createdAt: now }).run();
	seedRows(db, { media: ['m-a1', 'm-a2', 'm-a3', 'm-b1'] });

	const idle: PlaybackState = {
		currentEntryId: null,
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null
	};
	const qe = (id: string, singerId: string, seq: number): QueueEntry => ({
		id,
		mediaId: 'm-' + id,
		singerId,
		status: 'queued',
		rotationSeq: seq,
		addedAt: now + seq
	});

	sqlitePersistence(db, 'roomA').persist({ entries: [qe('a1', 'ana', 0), qe('a2', 'ana', 1)], playback: idle });
	sqlitePersistence(db, 'roomB').persist({ entries: [qe('b1', 'ben', 0)], playback: idle });

	expect(db.select().from(queueEntries).all()).toHaveLength(3);

	// Boot-hydrate reads each room's OWN queue, independently. A song queued in A never appears in B.
	expect(
		hydrate(db, 'roomA')
			.entries.map((e) => e.id)
			.sort()
	).toEqual(['a1', 'a2']);
	expect(hydrate(db, 'roomB').entries.map((e) => e.id)).toEqual(['b1']);

	// AND a room's write-behind replace clears only ITS OWN rows — a global `delete` in the sink fails this.
	sqlitePersistence(db, 'roomA').persist({ entries: [qe('a3', 'ana', 0)], playback: idle });
	expect(hydrate(db, 'roomA').entries.map((e) => e.id)).toEqual(['a3']);
	expect(hydrate(db, 'roomB').entries.map((e) => e.id)).toEqual(['b1']); // roomB untouched
});
