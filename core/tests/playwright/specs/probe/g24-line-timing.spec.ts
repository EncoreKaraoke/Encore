// G-24's lyric card changes line when the line starts, not at the next read of a 250 ms clock. The singer's phone is at
// 390 and 4x CPU, on the fake worker's nine 0.8 s lines. Each time the card's line changes, the page notes the time,
// and when the line started comes from the room's own anchor (the last `positionSec` at `positionAt` the page's socket
// heard, and when). Through a run from the top, a seek while playing and a pause and resume, every change lands within
// 100 ms of its line's start (0-25 ms on the fix; main's 250 ms tick came 2-257 ms late), and nothing changes while
// the song is held.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from '../../world/playback';

const LINE = '[data-turn-screen="singing"] [data-region="turn-lyrics"] .line[data-mask="lyric"]';
type Anchor = { rx: number; state: string; positionSec: number; positionAt: string };
type Change = { t: number; text: string };

/** Installed before the page loads: every anchor the page's sockets hear, with when the page heard it. */
function anchors() {
	const w = window as unknown as { __anchors: Anchor[] };
	w.__anchors = [];
	const Base = window.WebSocket;
	window.WebSocket = class extends Base {
		constructor(url: string | URL, protocols?: string | string[]) {
			super(url, protocols);
			this.addEventListener('message', (ev) => {
				const f = JSON.parse(String(ev.data)) as {
					t: string;
					room?: { now?: Omit<Anchor, 'rx'> | null };
					d?: { type: string; now?: Omit<Anchor, 'rx'> | null }[];
				};
				const nows =
					f.t === 'snapshot' ? [f.room?.now] : (f.d ?? []).filter((d) => d.type === 'playback').map((d) => d.now);
				for (const n of nows)
					if (n?.positionAt)
						w.__anchors.push({ rx: Date.now(), state: n.state, positionSec: n.positionSec, positionAt: n.positionAt });
			});
		}
	};
}

/** The card's line each time it changes, and when: noted as the DOM changes, not at the next frame. */
const watch = (page: Page) =>
	page.evaluate((sel) => {
		const w = window as unknown as { __changes: Change[] };
		w.__changes = [];
		const label = () => {
			const line = document.querySelector<HTMLElement>(sel);
			const words = line ? [...line.querySelectorAll<HTMLElement>('.w')] : [];
			return words.map((x) => x.firstChild?.textContent).join(' ');
		};
		let last = label();
		new MutationObserver(() => {
			const now = label();
			if (now && now !== last) w.__changes.push({ t: Date.now(), text: (last = now) });
		}).observe(document.querySelector('[data-region="turn-lyrics"]')!, {
			subtree: true,
			childList: true,
			characterData: true
		});
	}, LINE);

const taken = (page: Page) => page.evaluate(() => (window as unknown as { __changes: Change[] }).__changes.splice(0));

test("G-24: the lyric card changes line on the line's start, through a seek and a pause, at 4x CPU", async ({
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 120, longLyricLines: true });
	try {
		const zed = await world.openPhone('Zed');
		await readySong(world, zed, 'caroline');
		await world.openTv();
		await queueReady(zed, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(true);
		await sendPlayerCommand(zed, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
		await sendPlayerCommand(zed, { cmd: 'seek', positionSec: 0.3 });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec).toBe(0.3);

		await zed.addInitScript(anchors);
		const lyrics = zed.waitForResponse((r) => /\/api\/tv\/turns\/[^/]+\/lyrics/.test(r.url()));
		await zed.setViewportSize({ width: 390, height: 844 });
		await zed.goto('/turn');
		const lines = ((await (await lyrics).json()) as { lines: { text: string; startMs: number }[] }).lines;
		expect(lines.length, "the fake worker's nine lines").toBe(9);
		await expect(zed.locator(LINE)).toHaveText(/\S/);
		const cdp = await zed.context().newCDPSession(zed);
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
		await watch(zed);

		/** How late each change came: from its line's start by the last anchor heard (the nine texts differ), or from that
		 *  anchor's arrival when the anchor itself moved the playhead past the start (the TV's first report after a resume
		 *  re-anchors it, #4226). Negative is early. */
		const late = (changes: Change[]) =>
			changes.map(({ t, text }) => {
				const a = heard.filter((x) => x.rx <= t).at(-1)!;
				const start = Date.parse(a.positionAt) + lines.find((l) => l.text === text)!.startMs - a.positionSec * 1000;
				return Math.round(t - Math.max(start, a.rx));
			});

		/** Collects the changes until there are `n`. */
		const until = async (n: number) => {
			const got: Change[] = [];
			await expect.poll(async () => got.push(...(await taken(zed))), { timeout: 15_000 }).toBeGreaterThanOrEqual(n);
			return got;
		};

		// From the top: lines 1 to 4.
		await sendPlayerCommand(zed, { cmd: 'play' });
		const run = await until(4);
		// A seek while it plays, back into line 0 and on through line 3.
		await sendPlayerCommand(zed, { cmd: 'seek', positionSec: 0.5 });
		const seek = await until(4);
		// Held mid-line, nothing changes; resumed, the next lines land on their starts.
		await sendPlayerCommand(zed, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
		await taken(zed);
		await zed.waitForTimeout(2_000);
		const held = await taken(zed);
		await sendPlayerCommand(zed, { cmd: 'play' });
		const resumed = await until(2);

		const heard = await zed.evaluate(() => (window as unknown as { __anchors: Anchor[] }).__anchors);
		// The seek's own change is the line the seek lands in: timed from the anchor that told the page, not a start.
		const seekAnchor = heard.find((a) => a.rx > run.at(-1)!.t && Math.abs(a.positionSec - 0.5) < 0.05)!;
		const result = {
			run: late(run),
			seekShown: seek[0]!.t - seekAnchor.rx,
			seek: late(seek.slice(1)),
			held: held.map((c) => c.text),
			resumed: late(resumed)
		};
		console.log(`G24-LINE-TIMING ${JSON.stringify(result)}`);
		expect(result.held, 'a line change while held').toEqual([]);
		expect(result.seekShown, "ms from the seek's anchor to its line on the card").toBeLessThan(100);
		for (const ms of [...result.run, ...result.seek, ...result.resumed]) {
			expect(ms, 'a change before its line starts').toBeGreaterThanOrEqual(-20);
			expect(ms, 'ms after its line started').toBeLessThan(100);
		}
	} finally {
		await worker.stop();
	}
});
