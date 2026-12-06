// P23 — THE FIGURE NEVER RUNS BACKWARDS. The fake worker interleaves a timer keepalive's `pct: 0` between its real
// figures, which is the frame order a worker produced before its keepalive repeated the last figure. Core must
// never let a figure fall within a stage, so the room's `media:status` never moves back. The old Queue tab's bar went
// with `/queue`; no phone screen draws a making figure now, so the room's frames are the whole claim.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { WebSocket } from 'ws';
import { HELLO, legacyEvents } from '../../world/frames';

test('keepalives between real figures never move the room status back', async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { slowMs: 1_200, keepaliveMs: 250 });
	const frames: { status: string; pct: number }[] = [];
	const ws = new WebSocket(`${world.baseURL.replace(/^http/, 'ws')}/ws?role=phone`);
	await new Promise<void>((resolve, reject) => {
		ws.once('open', () => resolve());
		ws.once('error', (err) => reject(err));
	});
	// A socket hears the room only after its hello is answered (D-01).
	ws.send(HELLO);
	ws.on('message', (raw: Buffer | string) => {
		for (const m of legacyEvents(raw) as { type?: string; status?: string; pct?: number }[])
			if (m.type === 'media:status') frames.push({ status: String(m.status), pct: m.pct ?? 0 });
	});
	try {
		const maya = await world.openPhone('Maya');
		await world.awaitDemoTrack('caroline');
		await openBrowseFromHome(maya);
		await maya.locator(SEL.search).fill('caroline');
		await maya
			.locator(SEL.songRow)
			.filter({ hasText: /caroline/i })
			.locator(SEL.singAction)
			.first()
			.click();

		await expect
			.poll(() => frames.some((f) => f.status === 'ready'), {
				timeout: 90_000,
				message: `the song never reached ready; saw ${frames.map((f) => `${f.status}@${f.pct}`).join(' ')}`
			})
			.toBe(true);
		// FIXTURE INVARIANT: a run with no figures between stages has nothing that could fall.
		expect(frames.filter((f) => f.pct > 0).length, 'the worker reported figures while the song cooked').toBeGreaterThan(
			2
		);
		const fell = frames.filter((f, i) => i > 0 && f.status === frames[i - 1]!.status && f.pct < frames[i - 1]!.pct);
		expect(fell, `media:status fell within a stage: ${frames.map((f) => `${f.status}@${f.pct}`).join(' ')}`).toEqual(
			[]
		);
	} finally {
		ws.close();
		await worker.stop();
	}
});
