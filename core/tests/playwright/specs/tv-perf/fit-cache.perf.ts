// TV-58 (04 §11): text is measured once and cached. Every layout read is wrapped before the page's own code:
// `getBoundingClientRect` and `getClientRects` on `Element` and `Range`, and the `offset*`, `scroll*` and `client*`
// box getters. At each CPU rate, over 60 s of `theo` after the first line, every call falls in a batch
// (the calls one task makes) with a trigger of its own (TVS-15): a change to the lyric stack, as a row mounts one
// line ahead and is measured once. Never per frame.
import { test, expect } from '../../world/fixtures';
import { resumeStageAudio } from '../../world/audio';
import { openTvRoom } from '../../world/tv-room';
import { TV_RATES } from '../../world/tv';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';

interface Rects {
	on: boolean;
	/** Each batch's start, ms, and how many calls it made. */
	batches: { at: number; calls: number }[];
	/** Each change to the lyric stack (a row in or out, or a row's role moving up): the only triggers mid-song. */
	rows: number[];
	wipes: number;
}

function countRects() {
	const R: Rects = { on: false, batches: [], rows: [], wipes: 0 };
	(window as unknown as { __rects: Rects }).__rects = R;
	let open: { at: number; calls: number } | null = null;
	const hit = () => {
		if (!R.on) return;
		if (!open) {
			open = { at: performance.now(), calls: 0 };
			R.batches.push(open);
			// The batch closes with the task: the next task's calls are another batch.
			setTimeout(() => (open = null), 0);
		}
		open.calls++;
	};
	// Every read that forces layout to answer: the rect calls, and the box getters.
	for (const proto of [Element.prototype, Range.prototype])
		for (const name of ['getBoundingClientRect', 'getClientRects'] as const) {
			const read = proto[name] as (this: unknown) => unknown;
			(proto as unknown as Record<string, unknown>)[name] = function (this: unknown) {
				hit();
				return read.call(this);
			};
		}
	const boxes: [object, string[]][] = [
		[HTMLElement.prototype, ['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft']],
		[
			Element.prototype,
			[
				'scrollWidth',
				'scrollHeight',
				'scrollTop',
				'scrollLeft',
				'clientWidth',
				'clientHeight',
				'clientTop',
				'clientLeft'
			]
		]
	];
	for (const [proto, names] of boxes)
		for (const name of names) {
			const d = Object.getOwnPropertyDescriptor(proto, name)!;
			Object.defineProperty(proto, name, {
				...d,
				get(this: unknown) {
					hit();
					return d.get!.call(this);
				}
			});
		}
	// A lit row's wipe starting: the song clock moving, which the stack changes alone are too rare to show.
	const animate = Element.prototype.animate;
	Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
		if (R.on && this.matches('.ly-wipe')) R.wipes++;
		return animate.apply(this, args);
	};
}

for (const rate of TV_RATES)
	test(`TV-58: theo at ${rate}× CPU for 60 s after the first line: rects read in at most one batch per lyric-stack change`, async ({
		world,
		browser
	}) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: { reactions: '0' },
			motion: 'no-preference',
			init: countRects
		});
		try {
			await expect(tv.page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
			await resumeStageAudio(tv.page);
			await (await tv.ctx.newCDPSession(tv.page)).send('Emulation.setCPUThrottlingRate', { rate });
			await tv.page.evaluate(() => document.fonts.ready);
			const R = await tv.page.evaluate(async () => {
				const R = (window as unknown as { __rects: Rects }).__rects;
				new MutationObserver(() => void R.rows.push(performance.now())).observe(
					document.querySelector('[data-screen="T-04"] .lyrics')!,
					{ childList: true, subtree: true, attributeFilter: ['data-role'] }
				);
				R.on = true;
				await new Promise((r) => setTimeout(r, 60_000));
				R.on = false;
				return R;
			});
			const calls = R.batches.reduce((n, b) => n + b.calls, 0);
			console.log(
				`TV-58: ${R.wipes} wipes, ${R.rows.length} lyric-stack changes, ${R.batches.length} rect batches (${calls} calls; largest ${Math.max(0, ...R.batches.map((b) => b.calls))})`
			);
			// theo lights rows and changes the stack through the minute (3-4 wipes, 2-3 changes): the song ran.
			expect(R.wipes, 'lit-row wipes over the 60 s').toBeGreaterThanOrEqual(2);
			expect(R.rows.length, 'lyric-stack changes over the 60 s').toBeGreaterThanOrEqual(1);
			// Per frame would be some 3,600 batches; at most one per change to the stack is the rule. A row's measure and
			// the fit's own pass land in the same frame's observer callbacks, so in the same batch.
			expect(R.batches.length, 'rect batches, against lyric-stack changes').toBeLessThanOrEqual(R.rows.length);
			// Every batch follows a change to the stack, inside the frame or two its layout takes.
			const late = R.batches
				.filter((b) => !R.rows.some((t) => t <= b.at && b.at - t < 250))
				.map((b) => Math.round(b.at));
			expect(late, 'rect batches with no lyric-stack change in the 250 ms before').toEqual([]);
		} finally {
			await tv.close();
		}
	});
