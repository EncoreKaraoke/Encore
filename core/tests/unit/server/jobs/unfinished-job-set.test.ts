// `mediaWithUnfinishedJob` is the boot eviction pass's one select for "a remake still to run" (#5441). It must agree
// with the per-song rule it replaced, `findLive` plus `!isTerminalJob`, for every status, and read only the types asked.
import { expect, test } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { JobRepository } from '$lib/server/jobs/repository';
import { isTerminalJob, type JobStatus, type JobType } from '$lib/contract';
import { ackDeadline, progressDeadline } from '$lib/server/jobs/leases';

const T0 = 1_700_000_000_000;
const REMAKES: JobType[] = ['stems-upgrade', 'stems-remake', 'align-remake'];

function jobAt(jobs: JobRepository, mediaId: string, jobType: JobType, status: JobStatus): void {
	const job = jobs.enqueue(mediaId, jobType, 0, T0);
	if (status === 'queued') return;
	jobs.assign(job.id, 'w1', ackDeadline(T0), T0);
	if (status === 'assigned') return;
	if (status === 'canceled') {
		jobs.cancel(job.id, T0 + 1);
		return;
	}
	jobs.accept(job.id, progressDeadline(T0), T0 + 1);
	if (status === 'running') return;
	if (status === 'failed') jobs.fail(job.id, 'boom', T0 + 2);
	else jobs.complete(job.id, T0 + 2);
}

for (const status of ['queued', 'assigned', 'running', 'ready', 'failed', 'canceled'] as JobStatus[])
	test(`a ${status} stems-remake: the set agrees with findLive and isTerminalJob`, () => {
		const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1'] }));
		jobAt(jobs, 'm1', 'stems-remake', status);
		const one = jobs.findLive('m1', 'stems-remake');
		expect(jobs.mediaWithUnfinishedJob(REMAKES).has('m1')).toBe(!!one && !isTerminalJob(one.status));
	});

test('reads only the types asked, across many songs', () => {
	const jobs = new JobRepository(seedRows(migratedDb(), { media: ['up', 'align', 'plain', 'done'] }));
	jobAt(jobs, 'up', 'stems-upgrade', 'queued');
	jobAt(jobs, 'align', 'align-remake', 'running');
	jobAt(jobs, 'plain', 'stems', 'queued');
	jobAt(jobs, 'done', 'stems-remake', 'ready');
	expect([...jobs.mediaWithUnfinishedJob(REMAKES)].sort()).toEqual(['align', 'up']);
	expect([...jobs.mediaWithUnfinishedJob(['stems'])]).toEqual(['plain']);
});
