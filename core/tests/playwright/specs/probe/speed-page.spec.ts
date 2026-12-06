// THE HOST SPEED PAGE ON REAL ROWS. Two machines process songs over the real worker protocol, a third returns a
// silent instrumental that core refuses. /api/metrics must count only the songs that reached ready, list the
// refusal under its cause, and serve the attempts as CSV. The old /metrics page went with ENC-ADMA-090 (#3131); its
// successor, A-23 at /admin/metrics, has its own probe (a23-metrics.spec.ts).
import { test, expect } from '../../world/fixtures';
import { startFakeWorker, type FakeWorkerOptions } from '../../world/workers';
import type { World } from '../../world/fixtures';
import type { Page } from '@playwright/test';

interface SpeedBody {
	speed: { n: number; p50Multiple: number | null };
	devices: { workerId: string; device: string | null; threads: number | null; n: number }[];
	failures: { cause: string; songs: number }[];
	slowestProcesses: { steps: number }[];
	workers: { workerId: string }[];
}

async function metrics(world: World): Promise<SpeedBody> {
	return (await (await world.hostGet('/api/metrics')).json()) as SpeedBody;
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
		await expect
			.poll(async () => (await metrics(world)).workers.some((w) => w.workerId === options.workerId))
			.toBe(true);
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
	// The refused song is a failure, never a fourth song in the speed figure.
	expect(body.speed.n).toBe(3);
	// "Slowest songs" lists the same three, each with its stems and align (local tracks need no fetch).
	expect(body.slowestProcesses.map((p) => p.steps)).toEqual([2, 2, 2]);
	expect(body.failures).toEqual([expect.objectContaining({ cause: 'silent', songs: 1 })]);
	expect(body.devices.map((d) => [d.workerId, d.device, d.threads, d.n]).sort()).toEqual([
		['den-pc', 'cpu', 16, 1],
		['studio-mac', 'mps', 10, 2]
	]);

	const csv = await world.hostGet('/api/metrics?format=csv');
	expect(csv.headers.get('content-type')).toContain('text/csv');
	const lines = (await csv.text()).trimEnd().split('\r\n');
	expect(lines[0]).toMatch(/^id,jobId,mediaId,processingId,jobType,/);
	expect(lines.some((l) => l.includes('digital silence'))).toBe(true);
});
