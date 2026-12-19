// #3807: a worker's report is tied to the assignment it answers, so a stale run can neither publish nor be
// taken for the current one. The lease is the open attempt row's id; a frame without one never counts (#3986).
import { test, expect, spyOn } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { validateWorkerMessage } from '$lib/server/jobs/worker-wire';
import { LEASE_PROTOCOL, WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { JobReaper } from '$lib/server/jobs/reaper';
import { DEFAULT_LEASE_CONFIG } from '$lib/server/jobs/leases';
import { PROTOCOL, type Media, type WorkerCommand, type WorkerMessage } from '$lib/contract';

const T0 = 1_700_000_000_000;
type Sent = { workerId: string; cmd: WorkerCommand };

/** `protocol` is the worker's hello's, core's by default; `null` sends none, as a worker older than the field. */
function setup(
	verifyInstrumental?: (ref: string) => Promise<'silent' | 'audible'>,
	protocol: number | null = PROTOCOL
) {
	const db = seedRows(migratedDb(), { media: ['m1'] });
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
			...(protocol === null ? {} : { protocol })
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
	const reaper = new JobReaper(jobs, {
		now: () => clock,
		onRequeued: (id, spent) => hub.backOff(id, spent),
		onReaped: () => hub.dispatch()
	});
	return { redial, jobs, attempts, job, leases, claim, frame, sent, hub, reaper, tick: (ms: number) => (clock += ms) };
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
	expect(claim()).toBe('revoked'); // a claim that names no lease is not this assignment's (#3986)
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

// #3986: every worker stamps every frame, so a lease-less one is refused and logged once.
test('a lease-less frame is refused', () => {
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		const { jobs, job, leases, claim, frame } = setup();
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

// #3986: a worker below LEASE_PROTOCOL cannot have its accept taken, so offering it a job would only spend the
// job's attempts on ack timeouts. It is never offered one: the job waits for a worker that leases, and if none
// comes it ends as the version skew it is, with the update-the-worker message (A-07).
const olderWorker = (protocol: number | null) => {
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		const { jobs, job, leases, frame, tick, reaper, hub } = setup(undefined, protocol);
		for (let i = 0; i < 5; i++) {
			frame({ type: 'job:accept', workerId: 'w1', jobId: job.id });
			tick(DEFAULT_LEASE_CONFIG.ackTimeoutMs + 1);
			reaper.tick();
			hub.dispatch();
		}
		expect(leases()).toEqual([]);
		expect(jobs.byId(job.id)).toMatchObject({ status: 'queued', attempts: 0 });
		tick(10 * 60_000); // past the unservable TTL
		hub.dispatch();
		expect(leases()).toEqual([]);
		expect(jobs.byId(job.id)!.status).toBe('failed');
		expect(jobs.byId(job.id)!.error).toContain('update the worker');
	} finally {
		warn.mockRestore();
	}
};
test.each([0, null])('protocol %p: a lone older worker leaves the job queued, not failed', olderWorker);

test('beside an older worker, the one that leases gets the job', () => {
	const { jobs, job, leases, sent, frame } = setup(undefined, 0);
	const hello = { type: 'worker:hello', capabilities: ['stems'], concurrency: 1, version: '1' };
	frame({ ...hello, workerId: 'w2', protocol: LEASE_PROTOCOL });
	expect(sent.filter((s) => s.cmd.type === 'job:assign').map((s) => s.workerId)).toEqual(['w2']);
	expect(jobs.byId(job.id)).toMatchObject({ status: 'assigned', workerId: 'w2' });
	expect(leases()).toEqual([expect.any(String)]);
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
