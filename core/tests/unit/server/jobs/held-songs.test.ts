// ENC-API-036 (D-12, S-10): while the box can't make songs, turns on songs still to be made are `held` and keep their
// place, ready songs still play, and a capable worker connecting dispatches the held jobs in line order.
import { test, expect, jest } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { MAKER_GRACE_MS } from '$lib/server/jobs/maker-verdicts';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { requiredCapability } from '$lib/server/jobs/dispatch';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { PROTOCOL, type Media, type PlaybackState, type QueueEntry, type WorkerCommand } from '$lib/contract';
import { factsFor, nothingSung, WARMUP } from '../realtime/room-facts';

const T0 = 1_700_000_000_000;
const MAKER = [requiredCapability('stems'), requiredCapability('align')];
const media = (id: string, ready = false): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title: id,
	durationSec: 200,
	stemStatus: ready ? 'ready' : 'none',
	...(ready ? { instrumentalRef: `${id}/instrumental.m4a`, lyricsStatus: 'ready' as const } : {})
});
const entry = (id: string, mediaId: string, rotationSeq: number): QueueEntry => ({
	id,
	mediaId,
	singerId: 's0',
	status: 'queued',
	rotationSeq,
	addedAt: rotationSeq
});

/** Run `body` on a fake timer clock, restoring the real one whatever happens. */
function withFakeTimers(body: () => void): void {
	jest.useFakeTimers();
	try {
		body();
	} finally {
		jest.useRealTimers();
	}
}

test('with no maker, a held job outlives the unservable TTL, and a maker joining dispatches held jobs in line order', () =>
	withFakeTimers(() => {
		const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1', 'm2'] }));
		const registry = new WorkerRegistry();
		// The line as it stands: m2 was moved ahead of m1 while both were held, after their jobs were filed.
		const line = [entry('t2', 'm2', 0), entry('t1', 'm1', 1)];
		const sent: { workerId: string; cmd: WorkerCommand }[] = [];
		let clock = T0;
		const hub = new WorkerHub({
			jobs,
			registry,
			mediaById: new Map([
				['m1', media('m1')],
				['m2', media('m2')]
			]),
			toWorker: (workerId, cmd) => sent.push({ workerId, cmd }),
			broadcast: () => {},
			now: () => clock,
			queueEntries: () => line
		});
		const first = jobs.enqueue('m1', 'stems', 0, T0);
		const second = jobs.enqueue('m2', 'stems', 1, T0);
		jest.advanceTimersByTime(MAKER_GRACE_MS);
		expect(hub.canMake()).toBe(false);

		hub.dispatch();
		clock = T0 + 10 * 60_000; // far past the 120 s TTL that fails a job a connected fleet cannot run
		hub.dispatch();
		expect([jobs.byId(first.id)!.status, jobs.byId(second.id)!.status]).toEqual(['queued', 'queued']);

		hub.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities: MAKER,
			concurrency: 1,
			version: '1',
			protocol: PROTOCOL
		});
		expect(hub.canMake()).toBe(true);
		const assigned = sent.filter((s) => s.cmd.type === 'job:assign').map((s) => (s.cmd as { mediaId: string }).mediaId);
		expect(assigned).toEqual(['m2']);
	}));

test('with a maker connected nothing is held: a job whose capability is missing still fails at the 120 s TTL', () =>
	withFakeTimers(() => {
		const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1'] }));
		let clock = T0;
		const hub = new WorkerHub({
			jobs,
			registry: new WorkerRegistry(),
			mediaById: new Map([['m1', media('m1')]]),
			toWorker: () => {},
			broadcast: () => {},
			now: () => clock,
			queueEntries: () => [entry('t1', 'm1', 0)]
		});
		// A maker, but no fetcher: the room can make songs, and this search result's download has nowhere to run.
		hub.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities: MAKER,
			concurrency: 1,
			version: '1',
			protocol: PROTOCOL
		});
		jest.advanceTimersByTime(MAKER_GRACE_MS);
		expect([hub.canMake(), hub.canFetch()]).toEqual([true, false]);
		const job = jobs.enqueue('m1', 'fetch', 0, T0);

		hub.dispatch();
		clock = T0 + 119_000;
		hub.dispatch();
		expect(jobs.byId(job.id)!.status).toBe('queued');
		clock = T0 + 121_000;
		hub.dispatch();
		expect(jobs.byId(job.id)!.status).toBe('failed');
	}));

const IDLE: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};
const sync = (canMake: boolean | undefined): Sync => ({
	type: 'queue:sync',
	rev: 1,
	// Two singers, so the held turn is a first-round one and keeps a place (D-25: a later round's place is null).
	entries: [entry('t1', 'made', 0), { ...entry('t2', 'unmade', 1), singerId: 's1' }],
	singers: [{ id: 's0', displayName: 'Maya', slot: 1, joinedAt: 1 }],
	media: [media('made', true), media('unmade')],
	online: ['s0'],
	away: [],
	canMake
});
const snap = (canMake: boolean | undefined) =>
	buildRoomSnapshot(
		sync(canMake),
		IDLE,
		factsFor({
			roomId: 'r1',
			code: 'ABC123',
			viewer: 's0',
			tvStatus: 'ok',
			now: T0,
			cheers: EMPTY_CHEERS,
			started: true,
			canKey: true,
			cap: 20,
			phase: WARMUP,
			recap: nothingSung(1)
		})
	);

test('with no maker, the unmade song and its turn are held in their place; the ready one still plays', () => {
	const s = snap(false);
	expect(s.turns.map((t) => [t.id, t.status, t.place])).toEqual([
		['t1', 'queued', 1],
		['t2', 'held', 2]
	]);
	expect(s.songs.find((x) => x.id === 'unmade')?.state).toBe('held');
	expect(s.songs.find((x) => x.id === 'made')?.state).toBe('ready');
});

test('with a maker (or no verdict yet), the unmade turn is preparing, not held', () => {
	for (const canMake of [true, undefined]) {
		const s = snap(canMake);
		expect(s.turns.map((t) => t.status)).toEqual(['queued', 'preparing']);
		expect(s.songs.find((x) => x.id === 'unmade')?.state).toBe('prep');
	}
});
