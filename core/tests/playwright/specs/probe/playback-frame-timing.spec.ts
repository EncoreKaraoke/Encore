// THE TV HEARS EACH TRANSPORT COMMAND IN A FRAME OF ITS OWN (#2357), on the new TV (#2154's switch). Frames are
// coalesced per socket, and only some deltas send at once. A seek moves only the position, which the room diff does
// not compare, so its state once waited out the window and shared a frame with the next command, which the TV
// misread. Here each seek and the pause reach the TV's own socket as its `now`, and two seeks sent together arrive as
// two frames.
//
// Dropped: the 250 ms bound per command (no timing budgets in the switch ports).
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

type Now = { state: string; positionSec: number };

/** The `now` a TV frame carries: a snapshot's, or a `tv.now` / `playback` delta's; none for any other frame. */
function nowsOf(raw: unknown): Now[] {
	const f = JSON.parse(String(raw));
	if (f?.t === 'snapshot') return [f.tv?.now ?? f.room?.now].filter(Boolean);
	if (f?.t !== 'delta') return [];
	return ((f.d ?? []) as { type: string; now?: Now | null }[])
		.filter((d) => (d.type === 'tv.now' || d.type === 'playback') && d.now)
		.map((d) => d.now!);
}

test('a pause and each seek reach the new TV, and two seeks sent together get a frame each', async ({ world }) => {
	test.setTimeout(180_000);
	await startFakeWorker(world, { seconds: 60 });
	const heard: { frame: number; now: Now }[] = [];
	let frames = 0;
	const tv = await world.openTv();
	tv.on('websocket', (ws) => {
		if (!ws.url().includes('role=tv')) return;
		ws.on('framereceived', ({ payload }) => {
			const frame = ++frames;
			for (const now of nowsOf(payload)) heard.push({ frame, now });
		});
	});
	// The page opened its socket as it loaded; a reload opens a recorded one.
	await tv.reload();

	const phone = await world.openPhone('Theo');
	await readySong(world, phone, 'caroline');
	await queueReady(phone, 'caroline');
	await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying, { timeout: 30_000 }).toBe(true);
	// The first seek takes the host session and redials the phone's socket. Every seek stays inside the demo track's
	// 8 s (seed.ts), which a seek is capped to (#4664), though the worker's file plays on past it (#5213).
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: 7 });
	await expect.poll(() => heard.some((h) => h.now.positionSec === 7)).toBe(true);

	const reaches = async (command: Record<string, unknown>, match: (n: Now) => boolean, what: string) => {
		const from = frames;
		await sendPlayerCommand(phone, command);
		await expect
			.poll(() => heard.some((h) => h.frame > from && match(h.now)), { timeout: 5_000, message: what })
			.toBe(true);
	};
	await reaches({ cmd: 'seek', positionSec: 2 }, (n) => n.positionSec === 2, 'the seek to 0:02 never reached the TV');
	await reaches({ cmd: 'seek', positionSec: 5 }, (n) => n.positionSec === 5, 'the seek to 0:05 never reached the TV');

	// Timing-independent: two seeks sent together each get a frame of their own. Sharing one is what the TV misread.
	await phone.evaluate(() => {
		const w = window as unknown as { probeWs: WebSocket; probeCurrent: string };
		for (const positionSec of [4, 6])
			w.probeWs.send(
				JSON.stringify({
					t: 'cmd',
					opId: crypto.randomUUID(),
					op: { op: 'play.seek', turnId: w.probeCurrent, toSec: positionSec }
				})
			);
	});
	const frameOf = (sec: number) => heard.find((h) => h.now.positionSec === sec)?.frame;
	await expect.poll(() => [frameOf(4) !== undefined, frameOf(6) !== undefined]).toEqual([true, true]);
	expect(frameOf(4), 'the two seeks shared one frame').not.toBe(frameOf(6));

	await reaches({ cmd: 'pause' }, (n) => n.state === 'paused', 'the pause never reached the TV');
});
