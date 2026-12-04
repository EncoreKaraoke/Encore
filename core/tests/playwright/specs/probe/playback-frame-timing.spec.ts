// THE TV HEARS A TRANSPORT COMMAND AT ONCE (#2357). Frames are coalesced per socket for up to 250 ms, and only some
// deltas send at once. A seek moves only the position, which the room diff does not compare, so its `playback:state`
// once waited out the window and shared a frame with the next command. Each command here must reach the TV's own
// socket in under 250 ms, measured from before the phone sends it, and two seeks sent together arrive as two frames.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { legacyEvents } from '../../world/frames';
import { queueReady, readySong } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

const WINDOW_MS = 250;
type State = { isPlaying: boolean; positionSec: number };

test('a pause and each seek reach the TV in under 250 ms, and two seeks sent together get a frame each', async ({
	world,
	browser
}) => {
	test.setTimeout(180_000);
	await startFakeWorker(world, { seconds: 60 });
	const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, baseURL: world.baseURL });
	await tvCtx.addCookies([world.tvCookie]);
	const tv = await tvCtx.newPage();
	const heard: { at: number; frame: number; state: State }[] = [];
	let frames = 0;
	tv.on('websocket', (ws) => {
		if (!ws.url().includes('role=tv')) return;
		ws.on('framereceived', ({ payload }) => {
			const at = Date.now();
			const frame = ++frames;
			for (const e of legacyEvents(payload)) if (e.type === 'playback:state') heard.push({ at, frame, state: e.state });
		});
	});
	await tv.goto(`/tv?room=${encodeURIComponent(world.code)}`);

	const phone = await world.openPhone('Theo');
	await readySong(world, phone, 'caroline');
	await queueReady(phone, 'caroline');
	await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying, { timeout: 30_000 }).toBe(true);
	// The first seek takes the host session and redials the phone's socket; it is not timed.
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: 10 });
	await expect.poll(() => heard.some((h) => h.state.positionSec === 10)).toBe(true);

	/** Milliseconds from before the phone sends `command` to the TV's first frame whose state matches. */
	const lag = async (command: Record<string, unknown>, match: (s: State) => boolean) => {
		const t0 = Date.now();
		await sendPlayerCommand(phone, command);
		await expect.poll(() => heard.some((h) => h.at >= t0 && match(h.state)), { timeout: 5_000 }).toBe(true);
		return heard.find((h) => h.at >= t0 && match(h.state))!.at - t0;
	};

	const seekA = await lag({ cmd: 'seek', positionSec: 30 }, (s) => s.positionSec === 30);
	const seekB = await lag({ cmd: 'seek', positionSec: 20 }, (s) => s.positionSec === 20);

	// Timing-independent: two seeks sent together each get a frame of their own. Sharing one is what the TV misread.
	await phone.evaluate(() => {
		const w = window as unknown as { probeWs: WebSocket; probeCurrent: string };
		for (const positionSec of [40, 45])
			w.probeWs.send(
				JSON.stringify({
					t: 'cmd',
					opId: crypto.randomUUID(),
					op: { op: 'play.seek', turnId: w.probeCurrent, toSec: positionSec }
				})
			);
	});
	const frameOf = (sec: number) => heard.find((h) => h.state.positionSec === sec)?.frame;
	await expect.poll(() => [frameOf(40) !== undefined, frameOf(45) !== undefined]).toEqual([true, true]);
	expect(frameOf(40), 'the two seeks shared one frame').not.toBe(frameOf(45));

	const pause = await lag({ cmd: 'pause' }, (s) => !s.isPlaying);
	const lags = `seek ${seekA} ms, seek ${seekB} ms, pause ${pause} ms`;
	for (const ms of [seekA, seekB, pause]) expect(ms, lags).toBeLessThan(WINDOW_MS);
	await tvCtx.close();
});
