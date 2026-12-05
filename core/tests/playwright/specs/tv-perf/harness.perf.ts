// ENC-TVP-001 (TVS-38, TVS-38a, TVS-35a): the throttled helpers, each at both rates, against a fixture page that
// passes it and one that fails it with a readable message.
import { test, expect } from '@playwright/test';
import { openTvFixture } from '../../world/tv-fixture-page';
import { tvBudget, tvDamage, tvPerf, TV_RATES } from '../../world/tv';

// A lyric engine's line change: the mark, then the row's new words, in the same frame.
const LINES = `let n=0;setInterval(()=>{performance.mark('ly:line');document.getElementById('row').textContent='line '+(++n)},1000)`;
const STAGE = `<p id="row" style="margin:0;font-size:3rem">line 0</p>
	<span data-damage-exempt="beat" style="position:absolute;right:0;top:0;width:48px;height:48px">
		<i class="dot" style="display:block;width:24px;height:24px;background:#f0f;border-radius:50%"></i></span>`;
// One long composited fade: a short CSS loop restyles at every turn, which the gate counts (seen at 0.5 s alternate).
const DOT = '.dot{animation:b 60s linear}@keyframes b{to{opacity:.2}}';

for (const rate of TV_RATES) {
	test(`tvPerf at ${rate}× CPU: an idle screen passes; long tasks, slow frames and layout in rAF fail`, async ({
		page
	}, testInfo) => {
		await openTvFixture(page, '<p>Lobby</p>');
		expect(await tvPerf(page, { seconds: 3, rate, state: 'idle', testInfo })).toEqual([]);

		await openTvFixture(
			page,
			'<p id="p">busy</p>',
			'',
			// A 120 ms task every 200 ms, and a rAF that writes a style and then reads layout.
			`setInterval(()=>{const t=performance.now();while(performance.now()-t<120);},200);
			 const p=document.getElementById('p');(function f(){p.style.width=(Math.random()*300|0)+'px';p.offsetHeight;requestAnimationFrame(f)})()`
		);
		const f = (await tvPerf(page, { seconds: 3, rate, state: 'busy', testInfo })).join('\n');
		expect(f).toMatch(/long task: \d+ ms at \d+ ms.*, busy at \d× CPU/);
		expect(f).toMatch(/frames: \d+ gaps over 50 ms/);
		expect(f).toMatch(/fps: (median|p5) /);
		expect(f).toMatch(/layout in rAF: \d+ Layout\/UpdateLayoutTree inside requestAnimationFrame/);
		// The evidence is attached for whoever reads the failure.
		expect(testInfo.attachments.map((a) => a.name)).toContain(`trace-busy-${rate}x.json`);
		expect(testInfo.attachments.map((a) => a.name)).toContain(`frames-busy-${rate}x.json`);
	});

	test(`tvDamage at ${rate}× CPU: paints only at line changes and in the exempt boxes pass; a ticking clock fails`, async ({
		page
	}, testInfo) => {
		await openTvFixture(page, STAGE, DOT, LINES);
		await page.waitForTimeout(500);
		expect(await tvDamage(page, { seconds: 4, rate, state: 'singing', testInfo })).toEqual([]);
		expect(testInfo.attachments.map((a) => a.name)).toContain(`damage-singing-${rate}x.json`);

		await openTvFixture(
			page,
			`${STAGE}<p id="clock" style="position:absolute;left:0;bottom:0;margin:0">0</p>`,
			DOT,
			`${LINES};let c=0;setInterval(()=>{document.getElementById('clock').textContent=String(++c)},250)`
		);
		await page.waitForTimeout(500);
		const f = (await tvDamage(page, { seconds: 4, rate, state: 'clock', testInfo })).join('\n');
		expect(f).toMatch(/paint outside the exempt boxes between lines: \d+ × \d+ at \d+,\d+/);
		expect(f).toMatch(/layout or style recalc between lines: \d+/);
	});
}

// TVS-28a (the ruling on #2111, and on animations): a lyric row's clip-and-mirror pair is ONE animation, as it is one
// layer. A pair and one other loop are 2 running, not 3.
test("tvBudget: a lyric row's wipe pair counts as one animation", async ({ page }) => {
	await openTvFixture(
		page,
		`<p class="row" style="position:relative;overflow:hidden;margin:0">
			<span class="ly-wipe" style="position:absolute;inset:0;overflow:hidden"><span class="ly-fill">sung</span></span>sung</p>
		<i class="dot" style="display:block;width:24px;height:24px;background:#f0f"></i>`,
		'.ly-wipe,.ly-fill,.dot{animation:w 60s linear infinite}@keyframes w{to{transform:translateX(10px)}}'
	);
	expect(await tvBudget(page, { maxAnimations: 2 })).toEqual([]);
	expect((await tvBudget(page, { maxAnimations: 1 })).join('\n')).toMatch(/animations: 2 running, over 1/);
});

// The host-pause rule (#3012) maps a long task onto the trace by tvPerf's `console.timeStamp('tv:perf')`: if Chrome
// stopped tracing it under devtools.timeline, every pause would fail again with no word why.
test("tvPerf's trace anchor: console.timeStamp is a TimeStamp event in a devtools.timeline trace", async ({ page }) => {
	await openTvFixture(page, '<p>Lobby</p>');
	const cdp = await page.context().newCDPSession(page);
	const events: { name: string; args?: { data?: { message?: string } } }[] = [];
	cdp.on('Tracing.dataCollected', ({ value }) => events.push(...(value as never[])));
	const done = new Promise<void>((r) => cdp.once('Tracing.tracingComplete', () => r()));
	await cdp.send('Tracing.start', {
		traceConfig: { includedCategories: ['devtools.timeline'] },
		transferMode: 'ReportEvents'
	});
	await page.evaluate(() => console.timeStamp('tv:perf'));
	await page.waitForTimeout(300);
	await cdp.send('Tracing.end');
	await done;
	expect(events.filter((e) => e.name === 'TimeStamp').map((e) => e.args?.data?.message)).toContain('tv:perf');
});
