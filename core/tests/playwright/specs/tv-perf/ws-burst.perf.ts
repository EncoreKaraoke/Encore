// TV-60 (04 §11): WS updates are applied batched, at most 4 a second, and never two batches in one frame. The page's
// socket is wrapped before its own code: once the fixture door's first cheers delta arrives, the door's own frames are
// held back and that delta is replayed 30 times a second for 10 s, each with the next rev and new burst times, during
// `theo`. Each batch the client applies is stamped through the fixture build's `encOnApply` hook (`party/client.ts`),
// not the DOM: the cheer lane flies one chip at a time, so it changes about once a landing whether or not deltas are
// batched (the #3638 review). The §8 trace is recorded for the run (budgets block nothing until the UI is done).
import { test, expect } from '../../world/fixtures';
import { resumeStageAudio } from '../../world/audio';
import { tvPerf, TV_RATES } from '../../world/tv';
import { TV_BUDGETS } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';
const BURST_HZ = 30;
const SECONDS = 10;

interface Burst {
	/** The door's last cheers delta, parsed: the burst's template. */
	last: { rev: number; d: { recent?: { at: string }[] }[] } | null;
	/** The socket the client reads. */
	ws: WebSocket | null;
	/** While set, the door's own frames are dropped before the client sees them. */
	hold: boolean;
	sent: number;
	/** Each batch the client applies once the burst starts, ms. */
	applied: number[];
}

function wrapSocket() {
	const B: Burst = { last: null, ws: null, hold: false, sent: 0, applied: [] };
	(window as unknown as { __burst: Burst }).__burst = B;
	const Native = window.WebSocket;
	const ours = new WeakSet<Event>();
	window.WebSocket = class extends Native {
		constructor(...args: ConstructorParameters<typeof WebSocket>) {
			super(...args);
			B.ws = this;
			// Added before the client's `onmessage`, so it runs first and can stop the door's frame reaching it.
			this.addEventListener('message', (ev) => {
				if (ours.has(ev) || typeof ev.data !== 'string') return;
				if (ev.data.startsWith('{"t":"delta"') && ev.data.includes('"type":"cheers"')) B.last = JSON.parse(ev.data);
				if (B.hold && !ev.data.startsWith('{"t":"hb"')) ev.stopImmediatePropagation();
			});
		}
	};
	(window as unknown as { __send: (data: string) => void }).__send = (data) => {
		const ev = new MessageEvent('message', { data });
		ours.add(ev);
		B.ws!.dispatchEvent(ev);
		B.sent++;
	};
}

for (const rate of TV_RATES)
	test(`TV-60: theo with a ${BURST_HZ}/s cheers burst for ${SECONDS} s at ${rate}× CPU: ≤ 4 applications a second, one per frame at most`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: { reactions: '30' },
			motion: 'no-preference',
			init: wrapSocket
		});
		try {
			const { page } = tv;
			await expect(page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
			await resumeStageAudio(page);
			await expect
				.poll(() => page.evaluate(() => (window as unknown as { __burst: Burst }).__burst.last !== null), {
					message: "the door's first cheers delta"
				})
				.toBe(true);
			await page.evaluate(
				({ hz, seconds }) => {
					const w = window as unknown as { __burst: Burst; __send: (data: string) => void };
					const B = w.__burst;
					B.hold = true;
					(window as unknown as { encOnApply: () => void }).encOnApply = () => B.applied.push(performance.now());
					const base = B.last!;
					let rev = base.rev;
					const timer = setInterval(() => {
						if (B.sent >= hz * seconds) return clearInterval(timer);
						const now = Date.now();
						// Each delta carries new bursts, so each would change the cheer layer if it were applied on its own.
						const d = base.d.map((c) => ({
							...c,
							recent: (c.recent ?? []).map((r, i) => ({ ...r, at: new Date(now - i * 10).toISOString() }))
						}));
						w.__send(JSON.stringify({ ...base, rev: ++rev, d }));
					}, 1000 / hz);
				},
				{ hz: BURST_HZ, seconds: SECONDS }
			);
			const f = await tvPerf(page, { seconds: SECONDS, rate, state: 'T-04 theo + 30/s burst', testInfo });
			const { applied, sent, frames } = await page.evaluate(() => {
				const w = window as unknown as { __burst: Burst; __tvFrames: number[] };
				return { applied: w.__burst.applied, sent: w.__burst.sent, frames: w.__tvFrames };
			});
			const perSecond = Math.max(0, ...applied.map((t) => applied.filter((u) => u >= t && u < t + 1000).length));
			// The frame each batch lands in: the count of frames begun by then. Two in one frame are two batches in it.
			const frameOf = (t: number) => frames.filter((s) => s <= t).length;
			const inFrame = applied.filter((t) => t >= (frames[0] ?? Infinity)).map(frameOf);
			const doubled = inFrame.filter((n, i) => inFrame.indexOf(n) !== i);
			console.log(
				`TV-60 at ${rate}×: ${sent} deltas sent, ${applied.length} batches applied (${perSecond}/s at most), §8: ${f.length ? f.join('; ') : 'clean'}`
			);
			testInfo.annotations.push({ type: 'TV-60 §8', description: f.join('; ') || 'clean' });
			expect(sent, 'deltas replayed').toBeGreaterThanOrEqual(BURST_HZ * (SECONDS - 1));
			// About 4 a second batched; at least one a second shows the hook saw the burst.
			expect(applied.length, 'batches applied over the burst').toBeGreaterThanOrEqual(SECONDS);
			expect(perSecond, 'batches applied in any second').toBeLessThanOrEqual(TV_BUDGETS.live.updatesPerSec);
			expect(doubled, 'frames that applied two batches').toEqual([]);
		} finally {
			await tv.close();
		}
	});
