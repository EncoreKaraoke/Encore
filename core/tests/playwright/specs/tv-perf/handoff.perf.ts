// 04 §9 Handoff silence (DL-OWN-22, TV-78): T-02 → T-03 → T-04 for a song whose first line is 8 s in. The time from
// T-03's first frame to the first frame the stage's output (the analyser on the page's one AudioContext) goes above
// −50 dBFS, over RUNS hand-overs at each CPU rate; the target is a median at most 1.5 s. Report-only: perf budgets
// block nothing, so the median is an annotation, and the test fails only if a hand-over never sounds or never ends.
import { test, expect } from '../../world/fixtures';
import { resumeStageAudio, tone } from '../../world/audio';
import { handOver, markHandOver } from '../../world/hand-over';
import { TV_RATES } from '../../world/tv';
import { needsTvBranch } from '../../world/tv-branches';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const RUNS = 5;
const TARGET_MS = 1_500;

for (const rate of TV_RATES)
	test(`Handoff silence at ${rate}× CPU: T-03's first frame to sound, median of ${RUNS}`, async ({
		world,
		browser
	}, testInfo) => {
		needsTvBranch('encStageAudio');
		test.setTimeout(30_000 * RUNS);
		const wav = tone({ seconds: 30, hz: [440], amp: 0.4 });
		const gaps: number[] = [];
		for (let i = 0; i < RUNS; i++) {
			const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-02', wav, init: markHandOver });
			try {
				await expect(tv.root).toHaveAttribute('data-screen', 'T-02');
				const cdp = await tv.ctx.newCDPSession(tv.page);
				await cdp.send('Emulation.setCPUThrottlingRate', { rate });
				await tv.load('theo', 'T-03/lead-in');
				// The harness's frame has had its press (world/sound-on.ts); this only waits for the stage's graph.
				await resumeStageAudio(tv.page);
				await expect(tv.root).toHaveAttribute('data-screen', 'T-04', { timeout: 15_000 });
				await expect.poll(async () => (await handOver(tv.page)).audible, { timeout: 5_000 }).not.toBeNull();
				const h = await handOver(tv.page);
				gaps.push(h.audible! - h.t03!);
			} finally {
				await tv.close();
			}
		}
		const sorted = [...gaps].sort((a, b) => a - b);
		const median = sorted[Math.floor(sorted.length / 2)]!;
		testInfo.annotations.push({
			type: median <= TARGET_MS ? 'handoff' : 'handoff over target',
			description: `${rate}×: median ${Math.round(median)} ms (target ≤ ${TARGET_MS}); runs ${gaps.map(Math.round).join(', ')} ms`
		});
		expect(gaps).toHaveLength(RUNS);
	});
