// #3807: a worker's report is tied to the assignment it answers, so a stale run can neither publish nor be
// taken for the current one. The lease is the open attempt row's id; a frame without one counts only from an older
// worker (#3986 step 2).
import { test, expect, spyOn } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { WorkerHub, validateWorkerMessage } from '$lib/server/jobs/worker-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts';
import { PROTOCOL, type Media, type WorkerCommand, type WorkerMessage } from '$lib/contract';

const T0 = 1_700_000_000_000;
type Sent = { workerId: string; cmd: WorkerCommand };

/** `protocol` is the worker's hello's; without one it's an older worker, held to the lease-less fallback. */
function setup(verifyInstrumental?: (ref: string) => Promise<'silent' | 'audible'>, protocol?: number) {
	const db = migratedDb();
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const m: Media = { id: 'm1', source: 'youtube', sourceRef: 'v', title: 'm1', durationSec: 200, stemStatus: 'none' };
	const sent: Sent[] = [];
	let clock = T0;
	const hub = new WorkerHub({
		jobs,
		attempts,
		registry: new WorkerRegistry(),
		mediaById: new Map([['m1', m]]),
		toWorker: (workerId, cmd) => sent.push({ workerId, cmd }),
		broadcast: () => {},
		now: () => clock,
		queueEntries: () => [],
		verifyInstrumental
	});
	const job = jobs.enqueue('m1', 'stems', 0, T0);
	const redial = () =>
		hub.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities: ['stems'],
			concurrency: 1,
			version: '1',
			...(protocol === undefined ? {} : { protocol })
		});
	redial();
	const leases = () => sent.flatMap((s) => (s.cmd.type === 'job:assign' ? [(s.cmd as { lease?: string }).lease] : []));
	const claim = (lease?: string) => {
		hub.handle({
			type: 'job:claim',
			workerId: 'w1',
			jobIds: [job.id],
			leases: lease ? { [job.id]: lease } : undefined
		});
		const ack = sent.at(-1)!.cmd as Extract<WorkerCommand, { type: 'job:claim-ack' }>;
		return ack.owned.includes(job.id) ? 'owned' : 'revoked';
	};
	const frame = (msg: object) => hub.handle(msg as WorkerMessage);
	return { redial, jobs, attempts, job, leases, claim, frame, tick: (ms: number) => (clock += ms) };
}

const done = (jobId: string, lease?: string) => ({
	type: 'job:complete',
	workerId: 'w1',
	jobId,
	mediaUri: '',
	lease,
	artifacts: { stems: { instrumental: 'derived/stems/m1-instrumental.ogg' } }
});

test('an assignment carries its attempt as the lease', () => {
	const { job, leases, attempts } = setup();
	expect(leases()).toEqual([attempts.openFor(job.id)!.id]);
});

test('a claim for an earlier assignment of the same job to the same worker is revoked, not owned', () => {
	const { jobs, job, leases, claim, redial } = setup();
	const first = leases()[0]!;
	// Core restarts mid-run: boot recovery requeues, the worker redials and is assigned the job again.
	jobs.requeue(job.id, 0, T0 + 1, 'RECOVER');
	redial();
	const second = leases().at(-1)!;
	expect(second).not.toBe(first);
	expect(jobs.byId(job.id)!.status).toBe('assigned');
	expect(claim(first)).toBe('revoked');
	expect(claim(second)).toBe('owned');
	expect(claim()).toBe('owned'); // an older worker that sends no lease keeps today's answer
});

test("a stale run's accept, progress and completion do not touch the current assignment", () => {
	const { jobs, job, leases, frame, redial } = setup();
	const first = leases()[0]!;
	jobs.requeue(job.id, 0, T0 + 1, 'RECOVER');
	redial();
	const second = leases().at(-1)!;
	frame({ type: 'job:accept', workerId: 'w1', jobId: job.id, lease: first });
	expect(jobs.byId(job.id)!.status).toBe('assigned');
	frame({ type: 'job:accept', workerId: 'w1', jobId: job.id, lease: second });
	expect(jobs.byId(job.id)!.status).toBe('running');
	frame({ type: 'job:progress', workerId: 'w1', jobId: job.id, stage: 'separating', pct: 50, lease: first });
	expect(jobs.byId(job.id)!.progressPct).toBe(0);
	frame(done(job.id, first));
	expect(jobs.byId(job.id)!.status).toBe('running');
	frame({ type: 'job:failed', workerId: 'w1', jobId: job.id, error: 'x', retryable: false, lease: first });
	expect(jobs.byId(job.id)!.status).toBe('running');
	frame(done(job.id, second));
	expect(jobs.byId(job.id)!.status).toBe('ready');
});

// #3986 step 2: a worker on the lease protocol stamps every frame, so its lease-less one is refused and logged once.
test("a current worker's lease-less frames are refused and logged once; its leased ones count", () => {
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		const { jobs, job, leases, claim, frame } = setup(undefined, PROTOCOL);
		const lease = leases()[0]!;
		expect(claim()).toBe('revoked');
		frame({ type: 'job:accept', workerId: 'w1', jobId: job.id });
		expect(jobs.byId(job.id)!.status).toBe('assigned');
		frame({ type: 'job:accept', workerId: 'w1', jobId: job.id, lease });
		expect(jobs.byId(job.id)!.status).toBe('running');
		frame({ type: 'job:progress', workerId: 'w1', jobId: job.id, stage: 'separating', pct: 50 });
		expect(jobs.byId(job.id)!.progressPct).toBe(0);
		frame(done(job.id));
		frame({ type: 'job:failed', workerId: 'w1', jobId: job.id, error: 'x', retryable: false });
		expect(jobs.byId(job.id)!.status).toBe('running');
		const refused = warn.mock.calls.filter(([l]) => String(l).includes('without its lease'));
		expect(refused).toEqual([[`[hub] worker w1 sent a frame for job ${job.id} without its lease: refused`]]);
		expect(claim(lease)).toBe('owned');
		frame(done(job.id, lease));
		expect(jobs.byId(job.id)!.status).toBe('ready');
	} finally {
		warn.mockRestore();
	}
});

test("an older worker's lease-less frames keep the old check", () => {
	const { jobs, job, frame } = setup(undefined, 0);
	frame({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	expect(jobs.byId(job.id)!.status).toBe('running');
	frame(done(job.id));
	expect(jobs.byId(job.id)!.status).toBe('ready');
});

test('a completion extends the progress lease while its instrumental is checked', async () => {
	let finish: (v: 'audible') => void = () => {};
	const { jobs, job, leases, frame, tick } = setup(() => new Promise((r) => (finish = r)));
	frame({ type: 'job:accept', workerId: 'w1', jobId: job.id, lease: leases()[0] });
	tick(5_000);
	frame(done(job.id, leases()[0]));
	// The check may decode for up to a minute; a 30 s lease would let the reaper requeue a job that succeeded.
	expect(jobs.byId(job.id)!.leaseExpiresAt!).toBeGreaterThanOrEqual(T0 + 5_000 + 60_000);
	finish('audible');
	await Promise.resolve();
	await Promise.resolve();
	expect(jobs.byId(job.id)!.status).toBe('ready');
});

test('the gate refuses a lease that is not a string', () => {
	const base = { type: 'job:accept', workerId: 'w1', jobId: 'j' };
	expect(validateWorkerMessage({ ...base, lease: 'a' })).toBeNull();
	expect(validateWorkerMessage(base)).toBeNull();
	expect(validateWorkerMessage({ ...base, lease: 7 })).toBe('malformed lease');
	const claim = { type: 'job:claim', workerId: 'w1', jobIds: ['j'] };
	expect(validateWorkerMessage({ ...claim, leases: { j: 'a' } })).toBeNull();
	expect(validateWorkerMessage({ ...claim, leases: { j: 1 } })).toBe('malformed leases');
	expect(validateWorkerMessage({ ...claim, leases: ['a'] })).toBe('malformed leases');
});
