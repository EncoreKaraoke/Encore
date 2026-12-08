// ENC-TVP-001 (TVS-38, TVS-38a, TVS-35a): the throttled helpers, each at both rates, against a fixture page that
// passes it and one that fails it with a readable message.
import { test, expect } from '@playwright/test';
import { openTvFixture } from '../../world/tv-fixture-page';
import { ownPaints, tvBudget, tvDamage, tvPerf, TV_RATES } from '../../world/tv';

// A lyric engine's line change: the mark, then the row's new words, in the same frame.
const LINES = `let n=0;setInterval(()=>{performance.mark('ly:line');document.getElementById('row').textContent='line '+(++n)},1000)`;
const STAGE = `<p id="row" style="margin:0;font-size:3rem">line 0</p>
	<span data-damage-exempt="beat" style="position:absolute;right:0;top:0;width:48px;height:48px">
		<i class="dot" style="display:block;width:24px;height:24px;background:#f0f;border-radius:50%"></i></span>`;
// One long composited fade: a short CSS loop restyles at every turn, which the gate counts (seen at 0.5 s alternate).
const DOT = '.dot{animation:b 60s linear}@keyframes b{to{opacity:.2}}';
// A promoted layer away from 0,0, with an exempt box in it and a counter beside the box.
const LAYERED = `<div style="position:absolute;left:300px;top:200px;width:240px;height:140px;will-change:transform">
	<span data-damage-exempt="beat" style="position:absolute;left:20px;top:20px;width:60px;height:40px"><b id="in">0</b></span>
	<b id="out" style="position:absolute;left:150px;top:90px">0</b></div>`;

for (const rate of TV_RATES) {
	test(`tvPerf at ${rate}× CPU: an idle screen passes; long tasks, slow frames and layout in rAF fail`, async ({
		page
	}, testInfo) => {
		await openTvFixture(page, '<p>Lobby</p>');
		expect(await tvPerf(page, { seconds: 3, rate, state: 'idle', testInfo, forcedReflow: true })).toEqual([]);

		await openTvFixture(
			page,
			'<p id="p">busy</p>',
			'',
			// A 120 ms task every 200 ms, a rAF that writes a style and then reads layout, and a timer that does too.
			`setInterval(()=>{const t=performance.now();while(performance.now()-t<120);},200);
			 const p=document.getElementById('p');(function f(){p.style.width=(Math.random()*300|0)+'px';p.offsetHeight;requestAnimationFrame(f)})();
			 setInterval(()=>{p.style.height=(Math.random()*50|0)+'px';p.offsetHeight},100)`
		);
		const f = (await tvPerf(page, { seconds: 3, rate, state: 'busy', testInfo, forcedReflow: true })).join('\n');
		expect(f).toMatch(/long task: \d+ ms at \d+ ms.*, busy at \d× CPU/);
		expect(f).toMatch(/frames: \d+ gaps over 50 ms/);
		expect(f).toMatch(/fps: (median|p5) /);
		expect(f).toMatch(/layout in rAF: \d+ Layout\/UpdateLayoutTree inside requestAnimationFrame/);
		expect(f).toMatch(/forced reflow: \d+ Layout inside a script task/);
		// The evidence is attached for whoever reads the failure.
		expect(testInfo.attachments.map((a) => a.name)).toContain(`trace-busy-${rate}x.json`);
		expect(testInfo.attachments.map((a) => a.name)).toContain(`frames-busy-${rate}x.json`);
	});

	test(`tvDamage at ${rate}× CPU: paints only at line changes and in the exempt boxes pass; a ticking clock fails`, async ({
		page
	}, testInfo) => {
		// With a rAF loop running, as frame.ts's is: each frame restyles the fading dot, which is the animation ticking.
		await openTvFixture(page, STAGE, DOT, `${LINES};(function f(){requestAnimationFrame(f)})()`);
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
		// The clock, bottom left of `main` (inset 48,27).
		expect(f).toMatch(/paint outside the exempt boxes between lines: <p> \d+ × \d+ at 48,\d+/);
		expect(f).toMatch(/(layout|style recalc) between lines: \d+/);

		// #3560: a time box's tick, one text node rewritten in place, lays out its text: once a second passes, as
		// T-04's elapsed time does; four a second fails.
		const timeBox = (ms: number) =>
			openTvFixture(
				page,
				`${STAGE}<p data-damage-exempt="time" style="position:absolute;left:0;bottom:0;margin:0"><span id="t">0</span></p>`,
				DOT,
				`${LINES};let s=0;const t=document.getElementById('t').firstChild;setInterval(()=>{t.data=String(++s)},${ms})`
			);
		await timeBox(1000);
		await page.waitForTimeout(500);
		expect(await tvDamage(page, { seconds: 4, rate, state: 'time-1s', testInfo })).toEqual([]);
		await timeBox(250);
		await page.waitForTimeout(500);
		const g = (await tvDamage(page, { seconds: 4, rate, state: 'time-4s', testInfo })).join('\n');
		expect(g).toMatch(/time box text laid out [\d.]+\/s, over once a second, time-4s at \d× CPU/);

		// T-04-AT-19: a line change that writes its row twice, a frame apart, paints it twice.
		await openTvFixture(
			page,
			STAGE,
			DOT,
			`let n=0;const row=document.getElementById('row');setInterval(()=>{performance.mark('ly:line');row.textContent='a '+(++n);requestAnimationFrame(()=>requestAnimationFrame(()=>{row.textContent='b '+n}))},1000)`
		);
		await page.waitForTimeout(500);
		const twice = (await tvDamage(page, { seconds: 4, rate, state: 'twice', testInfo })).join('\n');
		// The row is in flow, so its paints are `main`'s (tv-fixture-page.ts's `<main class="scene">`).
		expect(twice).toMatch(/painted more than once at a line change: <main\.scene> ×2/);
	});

	// #3536: in a promoted layer away from 0,0, a paint is placed by the node it names, at its page box.
	test(`tvDamage at ${rate}× CPU, in a promoted layer: a paint in the exempt box passes; one beside it fails where it is`, async ({
		page
	}, testInfo) => {
		const tick = (ids: string) =>
			`let n=0;setInterval(()=>{for(const id of ${ids})document.getElementById(id).textContent=String(++n)},250)`;
		await openTvFixture(page, LAYERED, '', tick(`['in']`));
		await page.waitForTimeout(500);
		// A text tick restyles too, which the relayout rule fails: only the paints are this test's.
		const paints = (await tvDamage(page, { seconds: 3, rate, state: 'layered', testInfo })).filter((l) =>
			l.startsWith('paint outside')
		);
		expect(paints).toEqual([]);
		// The box's paints were seen, under the box's own node.
		const seen = testInfo.attachments.find((a) => a.name === `damage-layered-${rate}x.json`)?.body?.toString() ?? '';
		expect(seen).toContain('"layer":"<span>"');

		await openTvFixture(page, LAYERED, '', tick(`['in','out']`));
		await page.waitForTimeout(500);
		const f = (await tvDamage(page, { seconds: 3, rate, state: 'layered-out', testInfo })).join('\n');
		// `main` is inset 48,27 and the layer sits at 300,200 in it: #out is at 150,90 in the layer.
		expect(f).toMatch(/paint outside the exempt boxes between lines: <b> \d+ × \d+ at 498,317/);
		expect(f).not.toMatch(/at 0,0/);

		// An unpositioned counter in the layer, ticking with the exempt box: the layer repaints, and fails at its box.
		await openTvFixture(page, LAYERED.replace('</div>', '<b id="flat">0</b></div>'), '', tick(`['in','flat']`));
		await page.waitForTimeout(500);
		const g = (await tvDamage(page, { seconds: 3, rate, state: 'layered-flat', testInfo })).join('\n');
		expect(g).toMatch(/paint outside the exempt boxes between lines: <div> 240 × 140 at 348,227/);
	});
}

// #3536: this Chromium paints the layer above as one event, but a layer's paint that wraps another's must still count.
test("tvDamage's paints: only the document's wrapping paint is left out", () => {
	const paint = (ts: number, dur: number, nodeName: string) =>
		({ name: 'Paint', cat: '', ph: 'X', ts, dur, pid: 1, tid: 1, args: { data: { nodeName } } }) as const;
	const doc = paint(100, 50, '#document');
	const layer = paint(110, 30, 'DIV');
	const box = paint(120, 10, 'SPAN');
	expect(ownPaints([doc, layer, box])).toEqual([layer, box]);
	expect(ownPaints([paint(200, 5, '#document')])).toHaveLength(1);
});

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
