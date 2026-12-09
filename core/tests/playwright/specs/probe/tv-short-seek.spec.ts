// #4419: a seek of under 1.5 s moves the TV's audio. The TV went to the room's place only past SEEK_JUMP_SEC, so a seek
// to 0.3 s while paused at about 0.85 s left the audio there; the resume played from 0.85, and the TV's first report
// re-anchored the room 0.55 s ahead of where the phones had been told it was. Here a phone notes every anchor its socket
// hears after the resume: each is within 0.25 s of where the resume's anchor puts the playhead by then.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from '../../world/playback';

type Anchor = { rx: number; state: string; positionSec: number; positionAt: string };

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

test('#4419: after a seek of under 1.5 s while paused, the resume plays from the seek', async ({ world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const zed = await world.openPhone('Zed');
		await zed.addInitScript(anchors);
		await zed.reload();
		await readySong(world, zed, 'caroline');
		await world.openTv();
		await queueReady(zed, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec).toBeGreaterThan(1.2);
		await sendPlayerCommand(zed, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
		const from = (await serverPlayback(world.baseURL)).state.positionSec;
		// Back by under SEEK_JUMP_SEC, the case that was dropped.
		const to = Math.round((from - 0.7) * 10) / 10;
		expect(from - to, `a seek back under 1.5 s from ${from}`).toBeLessThan(1.5);
		await sendPlayerCommand(zed, { cmd: 'seek', positionSec: to });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec).toBe(to);
		await zed.waitForTimeout(1_000);
		await sendPlayerCommand(zed, { cmd: 'play' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(true);
		const heardSoFar = () => zed.evaluate(() => (window as unknown as { __anchors: Anchor[] }).__anchors);
		const resumeOf = (list: Anchor[]) => list.findIndex((a) => a.state === 'playing' && a.positionSec === to);
		await expect
			.poll(async () => resumeOf(await heardSoFar()), `the resume's anchor at ${to} s`)
			.toBeGreaterThanOrEqual(0);
		// Then 3 s of later anchors to check against the resume.
		await zed.waitForTimeout(3_000);

		const heard = await heardSoFar();
		const resume = resumeOf(heard);
		const r = heard[resume]!;
		const off = heard
			.slice(resume + 1)
			.filter((a) => a.state === 'playing')
			.map((a) => {
				const projected = r.positionSec + (Date.parse(a.positionAt) - Date.parse(r.positionAt)) / 1000;
				return Math.round((a.positionSec - projected) * 1000);
			});
		console.log(`TV-SHORT-SEEK from ${from} to ${to}: later anchors off the resume's by ${JSON.stringify(off)} ms`);
		for (const ms of off) expect(Math.abs(ms), 'ms a later anchor sits off the resume').toBeLessThan(250);
	} finally {
		await worker.stop();
	}
});
