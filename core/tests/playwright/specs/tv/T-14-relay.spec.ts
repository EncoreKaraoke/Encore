// T-14's copy clock on the real relay (#2124, D-21): a new TV playing a real song holds the room's seat, the server
// relays its `tv:telemetry` as `tv:clock` to a second screen the host set to Words only, and that copy shows Catching
// up while the clock it hears is 600 ms off, then drops it once back in sync. A live room and the fake worker, since
// a fixture turn is not the room's current entry and so is never relayed.
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { resumeStageAudio } from '../../world/audio';
import { TV_VIEWPORT } from '../../world/tv';

const LONG = { file: 'long-take.wav', seconds: 60, hz: [196, 246.94] };
test.use({
	coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' },
	demoLibrary: [[...DEMO_LIBRARY, LONG], { scope: 'test' }]
});

const ROOT = '[data-ui="enc-tv"]';

/** Shifts each `tv:clock` the copy hears by `window.__shift` seconds, and counts them in `window.__clocks`. */
function shiftClock() {
	const w = window as unknown as { __shift: number; __clocks: number };
	w.__shift = 0;
	w.__clocks = 0;
	const Real = window.WebSocket;
	window.WebSocket = class extends Real {
		constructor(url: string | URL, p?: string | string[]) {
			super(url, p);
			this.addEventListener(
				'message',
				(e) => {
					if (typeof e.data !== 'string' || !e.data.includes('"tv:clock"') || e.isTrusted === false) return;
					w.__clocks++;
					if (!w.__shift) return;
					const f = JSON.parse(e.data);
					f.positionSec += w.__shift;
					e.stopImmediatePropagation();
					this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(f) }));
				},
				{ capture: true }
			);
		}
	};
}

test('the real relay: the copy hears the main TV; 600 ms off shows Catching up, back in sync it goes', async ({
	browser,
	world
}) => {
	const worker = await startFakeWorker(world, { seconds: 60 });
	const main = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	const copy = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	try {
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await readySong(world, ana, 'long');

		// The room's TV (the world's cookie holds the seat), then a second screen the host sets to Words only.
		await main.addCookies([world.tvCookie]);
		const tv = await main.newPage();
		await tv.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
		// Headless Chromium may build the context suspended: T-07 comes up after its 1 s check, and OK runs it.
		await expect(tv.locator(ROOT)).toBeVisible();
		await tv.waitForTimeout(1_300);
		if ((await tv.locator(ROOT).getAttribute('data-screen')) === 'T-07') {
			await tv.keyboard.press('Enter');
			await expect(tv.locator(ROOT)).not.toHaveAttribute('data-screen', 'T-07');
		}
		await copy.addInitScript(shiftClock);
		const page = await copy.newPage();
		await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
		// Both screens listed, then the one that isn't the main TV.
		const listed = async () =>
			((await (await ana.request.get('/api/room/screens')).json()) as { data?: { id: string; main: boolean }[] })
				.data ?? [];
		await expect.poll(async () => (await listed()).length, { timeout: 10_000 }).toBe(2);
		const other = (await listed()).find((s) => !s.main)!;
		expect((await ana.request.patch(`/api/room/screens/${other.id}`, { data: { shows: 'words' } })).status()).toBe(200);
		await expect(page.locator(ROOT)).toHaveAttribute('data-screen', 'T-14');

		await queueReady(ana, 'long');
		await expect(tv.locator(`${ROOT}[data-screen="T-04"]`)).toBeVisible({ timeout: 20_000 });
		await resumeStageAudio(tv);
		const clocks = () => page.evaluate(() => (window as unknown as { __clocks: number }).__clocks);
		await expect.poll(clocks, { timeout: 15_000 }).toBeGreaterThan(2);
		const sync = page.locator(`${ROOT} [data-sync]`);
		await expect(sync).toHaveCount(0);
		// T-14 §11: 600 ms off shows the chip within 1.2 s; back in sync it goes within 1 s. Each is its hold (800 / 600
		// ms), the next relayed frame (the TV reports on `timeupdate`, about 4 Hz) and one 10 fps check. Timed in the page
		// (a 100 ms poll, so up to 100 ms of slack), since `expect`'s own retries back off to a second apart.
		const timed = (shift: number, shown: boolean) =>
			page.evaluate(
				({ shift, shown }) =>
					new Promise<number>((done) => {
						const t = performance.now();
						(window as unknown as { __shift: number }).__shift = shift;
						const poll = setInterval(() => {
							if (!!document.querySelector('[data-sync]') !== shown) return;
							clearInterval(poll);
							done(performance.now() - t);
						}, 100);
					}),
				{ shift, shown }
			);
		const on = await timed(-0.6, true);
		await expect(sync).toHaveText('Catching up with the song...');
		const off = await timed(0, false);
		console.log(`sync chip: on ${Math.round(on)} ms, off ${Math.round(off)} ms`);
		expect(on).toBeLessThanOrEqual(1_300);
		expect(off).toBeLessThanOrEqual(1_100);
	} finally {
		await main.close();
		await copy.close();
		await worker.stop();
	}
});
