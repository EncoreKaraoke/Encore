// THE HOST SPEED PAGE ON REAL ROWS. Two machines process songs over the real worker protocol, a third returns a
// silent instrumental that core refuses. /api/admin/metrics must count only the songs that reached ready, list the
// refusal under its cause, and its CSV must serve the attempts. A-23's page has its own probe (a23-metrics.spec.ts).
import { test, expect } from '../../world/fixtures';
import { startFakeWorker, type FakeWorkerOptions } from '../../world/workers';
import type { World } from '../../world/fixtures';
import type { Page } from '@playwright/test';
import type { ApiOk, Metrics, Worker } from '$lib/contract';

async function metrics(world: World): Promise<Metrics> {
	return ((await (await world.hostGet('/api/admin/metrics')).json()) as ApiOk<Metrics>).data;
}

async function online(world: World): Promise<string[]> {
	const workers = ((await (await world.hostGet('/api/admin/workers')).json()) as ApiOk<Worker[]>).data;
	return workers.filter((w) => w.status !== 'offline').map((w) => w.id);
}

interface AuditBody {
	processes: { attempts: { jobType: string; outcome: string | null }[] }[];
}

/** The song's chain is over: its align ended ready, or (`failed`) a step failed so no align will run. */
async function settled(world: World, mediaId: string, end: 'align-ready' | 'failed'): Promise<boolean> {
	// The attempt history is the host's; anyone else gets the media row alone.
	const audit = (await (await world.hostGet(`/api/audit/${mediaId}`)).json()) as AuditBody;
	const attempts = audit.processes.flatMap((p) => p.attempts);
	return end === 'failed'
		? attempts.some((a) => a.outcome === 'failed')
		: attempts.some((a) => a.jobType === 'align' && a.outcome === 'ready');
}

/** One worker, its songs processed one at a time until each one's chain is over, then gone. */
async function drive(
	world: World,
	phone: Page,
	options: FakeWorkerOptions,
	queries: string[],
	end: 'align-ready' | 'failed' = 'align-ready'
) {
	const worker = await startFakeWorker(world, options);
	try {
		await expect.poll(async () => (await online(world)).includes(options.workerId!)).toBe(true);
		for (const q of queries) {
			const media = await world.awaitDemoTrack(q);
			const res = await phone.request.post('/api/process', { data: { mediaId: media.id } });
			expect(res.ok(), `/api/process refused ${q}: ${await res.text()}`).toBe(true);
			await expect
				.poll(() => settled(world, media.id, end), { timeout: 60_000, message: `${q}: ${worker.log()}` })
				.toBe(true);
		}
	} finally {
		await worker.stop();
	}
}

test('the speed numbers count only songs that reached ready, and name what went wrong', async ({ world }) => {
	test.setTimeout(180_000);
	const phone = await world.openPhone('Host');

	const mac = { backend: 'torch', device: 'mps', threads: 10 };
	await drive(world, phone, { workerId: 'studio-mac', profile: mac, slowMs: 100 }, ['caroline', 'believin']);
	const pc = { backend: 'torch', device: 'cpu', threads: 16 };
	await drive(world, phone, { workerId: 'den-pc', profile: pc, slowMs: 400 }, ['bohemian']);
	await drive(world, phone, { workerId: 'den-pc-2', silentInstrumental: true, slowMs: 100 }, ['prayer'], 'failed');

	const body = await metrics(world);
	// The refused song is a failure, never a fourth song made.
	expect([body.overview.made, body.overview.songs]).toEqual([3, 4]);
	expect(body.failuresByCause).toEqual([expect.objectContaining({ cause: 'silent' })]);
	expect(body.byWorker.map((w) => w.workerId).sort()).toEqual(['den-pc', 'den-pc-2', 'studio-mac']);
	// Each ready song is a stems and an align attempt (local tracks need no fetch); mps counts as a GPU.
	const row = (id: string) => body.byWorker.find((w) => w.workerId === id)!;
	expect(['studio-mac', 'den-pc'].map((id) => [row(id).device, row(id).jobs, row(id).failed])).toEqual([
		['gpu', 4, 0],
		['cpu', 2, 0]
	]);
	expect(row('den-pc-2').device).toBe('cpu');
	expect(row('den-pc-2').failed).toBeGreaterThan(0);

	const csv = await world.hostGet('/api/admin/metrics.csv');
	expect(csv.headers.get('content-type')).toContain('text/csv');
	const lines = (await csv.text()).trimEnd().split('\r\n');
	expect(lines[0]).toMatch(/^id,jobId,mediaId,processingId,jobType,/);
	expect(lines.some((l) => l.includes('digital silence'))).toBe(true);
});
