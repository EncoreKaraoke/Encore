// #3827: a job transition and its attempt-ledger writes commit together, so a crash between them loses neither, and
// the in-memory effects (slot release, #3845's revoke) run only after the commit.
import { test, expect } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';

const T0 = 1_700_000_000_000;

function setup() {
	const db = seedRows(migratedDb(), { media: ['m1'] });
	const sqlite = (db as unknown as { $client: Database }).$client;
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const released: string[] = [];
	jobs.setSlotReleaseHook((w) => released.push(w));
	// Each revoke records whether a transaction was still open when it fired, and what the row said then.
	const revoked: { inTx: boolean; status: string | undefined }[] = [];
	jobs.setRevokeHook((held) => revoked.push({ inTx: sqlite.inTransaction, status: jobs.byId(held.id)?.status }));
	// The crash: a ledger write after the row update throws.
	const crash = (method: 'open' | 'assigned' | 'started') => {
		attempts[method] = () => {
			throw new Error('crash');
		};
	};
	const running = () => {
		const job = jobs.enqueue('m1', 'stems', 0, T0);
		jobs.assign(job.id, 'w1', T0 + 1_000, T0);
		jobs.accept(job.id, T0 + 30_000, T0);
		return job;
	};
	return { jobs, attempts, released, revoked, crash, running };
}

test('a crash opening the attempt rolls the enqueue back', () => {
	const { jobs, crash } = setup();
	crash('open');
	expect(() => jobs.enqueue('m1', 'stems', 0, T0)).toThrow('crash');
	expect(jobs.findLive('m1', 'stems')).toBeNull();
});

test('a crash opening the next attempt rolls the requeue back, attempt still open, slot still held', () => {
	const { jobs, attempts, released, crash } = setup();
	const job = jobs.enqueue('m1', 'stems', 0, T0);
	jobs.assign(job.id, 'w1', T0 + 1_000, T0);
	crash('open');
	expect(() => jobs.requeue(job.id, 0, T0 + 500, 'REJECT')).toThrow('crash');
	expect(jobs.byId(job.id)!.status).toBe('assigned');
	expect(attempts.openFor(job.id)).not.toBeNull();
	expect(released).toEqual([]);
});

test('assign and accept write the ledger in the same transaction as the row', () => {
	const { jobs, attempts, crash } = setup();
	const job = jobs.enqueue('m1', 'stems', 0, T0);
	crash('assigned');
	expect(() => jobs.assign(job.id, 'w1', T0 + 1_000, T0)).toThrow('crash');
	expect(jobs.byId(job.id)!.status).toBe('queued');

	const other = setup();
	const j2 = other.jobs.enqueue('m1', 'stems', 0, T0);
	other.jobs.assign(j2.id, 'w1', T0 + 1_000, T0);
	other.crash('started');
	expect(() => other.jobs.accept(j2.id, T0 + 30_000, T0)).toThrow('crash');
	expect(other.jobs.byId(j2.id)!.status).toBe('assigned');
	expect(attempts.openFor(job.id)!.workerId).toBeNull();
});

test('the revoke hook fires after the transition commits, never inside it', () => {
	const { jobs, revoked, running } = setup();
	const job = running();
	jobs.requeue(job.id, 1, T0 + 40_000, 'LEASE_EXPIRED');
	expect(revoked).toEqual([{ inTx: false, status: 'queued' }]);
});

test('a rolled-back transition fires no revoke', () => {
	const { jobs, revoked, crash, running } = setup();
	const job = running();
	crash('open');
	expect(() => jobs.requeue(job.id, 1, T0 + 40_000, 'LEASE_EXPIRED')).toThrow('crash');
	expect(jobs.byId(job.id)!.status).toBe('running');
	expect(revoked).toEqual([]);
});
