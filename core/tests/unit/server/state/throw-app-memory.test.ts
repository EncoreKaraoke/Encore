// #5740, #5741: a command that throws takes its app memory back with its rows (#5428 slices 4 and 6). Its op is not
// in the ledger, so the phone's resend applies; the night it ended is not ending, so no timer closes it; and a job it
// filed is never sent to a worker, whose row the throw took back, nor left `queued` on the song in memory.
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_SONG_PROFILE, PROTOCOL, type Media, type WorkerCommand } from '$lib/contract';
import type { Ws } from '$lib/server/ws/socket-data';

const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-throw-app-memory-'));
process.env.DATA_DIR = dataDir;
const { ownApp, bootPassesDone } = await import('../own-app');
ownApp();

const { getApp } = await import('$lib/server/app');
const { seedRows } = await import('$lib/server/db/test-db');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { endNight, endedView, phaseClockRuns, settleNightEnd, undoEnd } = await import('$lib/server/nights/night-end');
const { startProcess } = await import('$lib/server/jobs/start-process');

let app: ReturnType<typeof getApp>;
let ana: { id: string };

beforeAll(async () => {
	app = getApp();
	await bootPassesDone(app);
	seedRows(app.db, { media: ['m0', 'm2'] });
	ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
});

afterAll(() => {
	app.state.hydrate([], null);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

/** Runs `run` as a command that throws once it is done, as one whose last write fails does. */
function throwsAfter(run: () => void): void {
	const err = spyOn(console, 'error').mockImplementation(() => {});
	try {
		expect(() =>
			app.state.atomically(() => {
				run();
				throw new Error('part-way');
			})
		).toThrow('part-way');
	} finally {
		err.mockRestore();
	}
}

test("an op whose command threw is not in the ledger, so the phone's resend is applied, not re-acked", () => {
	const room = createRoomChannel(app, createTvChannel(app));
	const phone = { data: { role: 'phone', singerId: ana.id, roomId: app.activeRoomId } } as unknown as Ws;
	const deps = room.depsFor(phone);
	throwsAfter(() => expect(deps.seenOp?.('op-thrown')).toBe(false));
	expect(deps.hasOp?.('op-thrown')).toBe(false);
	// The same, committed: it is.
	app.state.atomically(() => deps.seenOp?.('op-kept'));
	expect(deps.hasOp?.('op-kept')).toBe(true);
});

test('a night end whose command threw leaves the night on, and its close timer closes nothing', () => {
	app.rooms.start(app.activeRoomId, app.now());
	app.state.hydrate(
		[{ id: 'w1', singerId: ana.id, mediaId: 'm0', status: 'queued', rotationSeq: 0, addedAt: 0 }],
		null
	);
	const timers: (() => void)[] = [];
	throwsAfter(() => {
		const ended = endNight(app, { singerId: ana.id }, 'now', (_ms, run) => void timers.push(run));
		expect(ended.ok).toBe(true);
	});
	expect(app.rooms.endedAt(app.activeRoomId)).toBeNull();
	expect(endedView(app)).toBeNull();
	expect(phaseClockRuns(app)).toBe(true);
	// The window's minute has passed: its timer, and any settle, find no end to close.
	const later = spyOn(app, 'now').mockReturnValue(Date.now() + 10 * 60_000);
	try {
		for (const run of timers) run();
		settleNightEnd(app);
	} finally {
		later.mockRestore();
	}
	expect(app.state.entries.map((e) => e.id)).toEqual(['w1']);
	expect(app.rooms.startedAt(app.activeRoomId)).not.toBeNull();
});

test('a job filed in a command that threw reaches no worker, and the song in memory is as it was', () => {
	const song: Media = {
		id: 'm2',
		source: 'local',
		sourceRef: 'm2.mp3',
		title: 'm2',
		durationSec: 100,
		stemStatus: 'none',
		lyricsStatus: 'ready',
		songProfile: EMPTY_SONG_PROFILE
	};
	app.mediaById.set('m2', song);
	const sent: WorkerCommand[] = [];
	const toWorker = spyOn(app, 'toWorker').mockImplementation((_id, cmd) => void sent.push(cmd));
	try {
		app.workerHub.handle({
			type: 'worker:hello',
			workerId: 'w-5741',
			capabilities: ['fetch', 'stems'],
			concurrency: 1,
			version: '1',
			protocol: PROTOCOL
		});
		const assigns = () => sent.filter((c) => c.type === 'job:assign');
		throwsAfter(() => void startProcess(app, 'm2', ana.id, false));
		expect(assigns()).toEqual([]);
		expect(app.mediaById.get('m2')?.stemStatus).toBe('none');
		expect(app.jobs.findLive('m2', 'stems') ?? app.jobs.findLive('m2', 'fetch')).toBeFalsy();
		// The same, committed: the worker is sent it.
		app.state.atomically(() => void startProcess(app, 'm2', ana.id, false));
		expect(assigns().map((c) => c.mediaId)).toEqual(['m2']);
		expect(app.mediaById.get('m2')?.stemStatus).toBe('queued');
	} finally {
		toWorker.mockRestore();
	}
});

test("an Undo whose command threw leaves the night ending, and End now's timer still closes it", () => {
	app.state.hydrate(
		[{ id: 'w2', singerId: ana.id, mediaId: 'm0', status: 'queued', rotationSeq: 0, addedAt: 0 }],
		null
	);
	const timers: (() => void)[] = [];
	expect(endNight(app, { singerId: ana.id }, 'now', (_ms, run) => void timers.push(run)).ok).toBe(true);
	throwsAfter(() => expect(undoEnd(app)).toBe(true));
	expect(app.rooms.endedAt(app.activeRoomId)).not.toBeNull();
	expect(endedView(app)?.by).toEqual({ singerId: ana.id });
	const later = spyOn(app, 'now').mockReturnValue(Date.now() + 10 * 60_000);
	try {
		for (const run of timers) run();
	} finally {
		later.mockRestore();
	}
	// Closed: the waiting turn is gone and the next party waits for its Start.
	expect(app.state.entries.map((e) => e.id)).toEqual([]);
	expect(app.rooms.endedAt(app.activeRoomId)).toBeNull();
	expect(app.rooms.startedAt(app.activeRoomId)).toBeNull();
});

test("#5774: a close whose command threw is still to come, and End now's timer closes the night (#5791)", () => {
	app.rooms.start(app.activeRoomId, app.now());
	app.state.hydrate(
		[{ id: 'w3', singerId: ana.id, mediaId: 'm0', status: 'queued', rotationSeq: 0, addedAt: 0 }],
		null
	);
	const song = { title: 'm0' } as unknown as NonNullable<typeof app.lastSong>;
	app.lastSong = song;
	// Ana's phone went offline tonight: the close forgets it, so the next party's roster doesn't hold her.
	app.presence.connect(ana.id, app.now());
	app.presence.disconnect(ana.id, app.now());
	const timers: (() => void)[] = [];
	expect(endNight(app, { singerId: ana.id }, 'now', (_ms, run) => void timers.push(run)).ok).toBe(true);
	const later = spyOn(app, 'now').mockReturnValue(Date.now() + 10 * 60_000);
	try {
		throwsAfter(() => settleNightEnd(app));
		// Taken back whole: still ending, the turn still waiting, tonight's last song and offline phone kept.
		expect(app.rooms.endedAt(app.activeRoomId)).not.toBeNull();
		expect(app.state.entries.map((e) => e.id)).toEqual(['w3']);
		expect(app.lastSong).toBe(song);
		expect(app.presence.known()).toContain(ana.id);
		// End now's timer, due a ms later, still closes it (#5791), rather than reading the thrown close as done and
		// reopening the night.
		for (const run of timers) run();
	} finally {
		later.mockRestore();
	}
	expect(app.state.entries.map((e) => e.id)).toEqual([]);
	expect(app.rooms.endedAt(app.activeRoomId)).toBeNull();
	expect(app.rooms.startedAt(app.activeRoomId)).toBeNull();
	expect(app.presence.known()).not.toContain(ana.id);
});
