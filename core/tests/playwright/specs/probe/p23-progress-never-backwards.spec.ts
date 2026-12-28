// P23 — THE FIGURE NEVER RUNS BACKWARDS. The fake worker interleaves a timer keepalive's `pct: 0` between its real
// figures, which is the frame order a worker produced before its keepalive repeated the last figure. Core must
// never let a figure fall within a stage. No phone screen draws a making figure; the admin's queue (A-08) is where a
// running job's `stage` and `pct` are shown, so the admin channel's queue is the whole claim.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import { adminQueues, songState } from '../../world/frames';

test('keepalives between real figures never move a running job back', async ({ world }) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world, { slowMs: 1_200, keepaliveMs: 250 });
	const admin = await adminQueues(world.baseURL);
	try {
		const maya = await world.openPhone('Maya');
		const track = await world.awaitDemoTrack('caroline');
		await openBrowseFromHome(maya);
		await maya.locator(SEL.search).fill('caroline');
		await maya
			.locator(SEL.songRow)
			.filter({ hasText: /caroline/i })
			.locator(SEL.singAction)
			.first()
			.press('Enter');

		// Each running job of this song, as each window sent it: its id, stage and figure.
		const figures = () =>
			admin.queues.flatMap((q) =>
				q.running.filter((j) => j.mediaId === track.id).map((j) => ({ job: j.jobId, stage: j.stage, pct: j.pct ?? 0 }))
			);
		const film = () =>
			figures()
				.map((f) => `${f.stage}@${f.pct}`)
				.join(' ');
		// Done once the song's jobs have run and none is left running or waiting.
		const left = () => {
			const q = admin.queues.at(-1)!;
			return [...q.running, ...q.waiting].some((j) => j.mediaId === track.id);
		};
		await expect
			.poll(() => figures().length > 0 && !left(), {
				timeout: 90_000,
				message: `the song's jobs never finished; saw ${film()}`
			})
			.toBe(true);
		expect(await songState(maya, track.id), `the song never reached ready; saw ${film()}`).toBe('ready');
		const fs = figures();
		// FIXTURE INVARIANT: a run with no figures between stages has nothing that could fall.
		expect(fs.filter((f) => f.pct > 0).length, 'the worker reported figures while the song cooked').toBeGreaterThan(2);
		const fell = fs.filter(
			(f, i) => i > 0 && f.job === fs[i - 1]!.job && f.stage === fs[i - 1]!.stage && f.pct < fs[i - 1]!.pct
		);
		expect(fell, `a figure fell within a stage: ${film()}`).toEqual([]);
	} finally {
		admin.close();
		await worker.stop();
	}
});
