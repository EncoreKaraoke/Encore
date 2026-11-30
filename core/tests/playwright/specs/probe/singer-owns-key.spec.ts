// While Maya sings, only her phone tunes her song, on her own card (redesign step 5), and the server refuses Theo's,
// the TV's and a cookieless socket's key and guide. Theo's phone shows no key line since #1475: his own card does.
import { mkdirSync } from 'node:fs';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

const OUT = process.env.P22_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });
// The keycap's name carries the song: "Raise <title> by one semitone".
const RAISE = '[aria-label^="Raise "][aria-label$=" by one semitone"]';

/** A key or guide frame from a socket that carries no session cookie: what any device on the LAN can open. */
async function cookieless(baseURL: string, command: Record<string, unknown>): Promise<void> {
	const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=phone`);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error('the cookieless socket would not open'));
	});
	ws.send(JSON.stringify({ type: 'player:command', command }));
	await new Promise((r) => setTimeout(r, 500));
	ws.close();
}

test('only the singer changes the playing song key and guide', async ({ world }) => {
	test.setTimeout(240_000);
	// A guide mix, so the song HAS a guide to change: a refused guide frame is then a real refusal, not a no-op.
	const worker = await startFakeWorker(world, { seconds: 60, guideMix: true });
	try {
		const tv = await world.openTv();
		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');
		const theo = await world.openPhone('Theo');
		// Theo's OWN app socket, passed through, so a frame sent on it is what an old tab would send, and the server's
		// answer reaches Theo's app (and its toast) rather than a probe socket.
		let theoToServer: ((m: string) => void) | null = null;
		const theoHeard: string[] = [];
		await theo.routeWebSocket(/\/ws/, (ws) => {
			const server = ws.connectToServer();
			theoToServer = (m) => server.send(m);
			server.onMessage((m) => {
				if (String(m).includes('"player:stale"')) theoHeard.push(String(m));
				ws.send(m);
			});
			ws.onMessage((m) => server.send(m));
		});
		await maya.goto('/queue');
		await theo.goto('/queue');
		await expect(theo.locator(SEL.npStripTitle)).toContainText(/caroline/i, { timeout: 30_000 });
		const entryId = (await serverPlayback(world.baseURL)).state.currentEntryId as string;
		expect(entryId).toBeTruthy();
		const fromTheo = (command: Record<string, unknown>) =>
			theoToServer!(JSON.stringify({ type: 'player:command', command }));

		// The transport is still everyone's: Theo pauses Maya's song, which also keeps it from ending mid-probe.
		fromTheo({ cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);

		// Theo's phone: no keycaps and no guide control anywhere. Maya's card keeps them.
		await expect(theo.locator(RAISE)).toHaveCount(0);
		await expect(theo.locator(SEL.guideSegments)).toHaveCount(0);
		await expect(maya.locator(`${SEL.queueMyCard} ${RAISE}`)).toBeVisible();
		await expect(maya.locator(`${SEL.queueMyCard} ${SEL.guideSegments}`)).toBeVisible();
		await expect(maya.locator(`${SEL.queueMyCard} ${SEL.guideSegments} button:disabled`)).toHaveCount(0);

		// Maya raises twice from her own phone: it lands.
		const raise = maya.locator(`${SEL.queueMyCard} ${RAISE}`);
		await raise.click();
		await raise.click();
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift).toBe(2);

		// Theo's app socket, by hand (an old tab that still shows the keycaps): refused, and only Theo is told whose it is.
		fromTheo({ cmd: 'key', semitones: 5, entryId });
		await expect
			.poll(() => theoHeard.map((m) => JSON.parse(m)))
			.toEqual([{ type: 'player:stale', cmd: 'key', singerOnly: true }]);
		await expect(theo.locator('[data-sonner-toast]', { hasText: 'Only Maya can change their key.' })).toBeVisible();
		fromTheo({ cmd: 'guide', level: 0.9, entryId });
		await expect(theo.locator('[data-sonner-toast]', { hasText: 'Only Maya can change their guide.' })).toBeVisible();
		// The TV's socket and a socket with no cookie: refused too.
		await sendPlayerCommand(tv, { cmd: 'key', semitones: -4, entryId });
		await sendPlayerCommand(tv, { cmd: 'guide', level: 0.9, entryId });
		await cookieless(world.baseURL, { cmd: 'key', semitones: 7, entryId });
		await cookieless(world.baseURL, { cmd: 'guide', level: 0.9, entryId });
		await theo.waitForTimeout(1_000);
		const after = (await serverPlayback(world.baseURL)).state;
		expect({ keyShift: after.keyShift, guideLevel: after.guideLevel }).toEqual({ keyShift: 2, guideLevel: null });
		await expect(maya.locator('[data-sonner-toast]', { hasText: 'Only' })).toHaveCount(0);

		if (OUT) {
			// Shots of the cards at rest, not of the notice over them.
			await expect(theo.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 10_000 });
			for (const [who, page] of [
				['fan', theo],
				['singer', maya]
			] as const) {
				for (const vp of [
					{ width: 390, height: 844 },
					{ width: 320, height: 568 }
				]) {
					await page.setViewportSize(vp);
					await page.waitForTimeout(400);
					await page.screenshot({ path: `${OUT}/phone-now-${who}-${vp.width}.png` });
				}
			}
			await tv.screenshot({ path: `${OUT}/tv-1920.png` });
		}
	} finally {
		await worker.stop();
	}
});

test('the singer’s first key tap moves nothing on a fan’s phone', async ({ world }) => {
	test.setTimeout(240_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		await world.openTv();
		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');
		const theo = await world.openPhone('Theo');
		await maya.goto('/queue');
		await theo.goto('/queue');
		await expect(theo.locator(SEL.npStripTitle)).toContainText(/caroline/i, { timeout: 30_000 });
		await sendPlayerCommand(maya, { cmd: 'pause' });
		await theo.evaluate(() => {
			const w = window as unknown as { __cls: number };
			w.__cls = 0;
			new PerformanceObserver((l) => {
				for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
					if (!e.hadRecentInput) w.__cls += e.value;
			}).observe({ type: 'layout-shift', buffered: false });
		});
		await maya.locator(`${SEL.queueMyCard} ${RAISE}`).click();
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift).toBe(1);
		await theo.waitForTimeout(800);
		expect(await theo.evaluate(() => (window as unknown as { __cls: number }).__cls), 'CLS on the fan’s phone').toBe(0);
	} finally {
		await worker.stop();
	}
});
