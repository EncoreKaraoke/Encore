// T-14's copy clock on the real relay (#2124, D-21): a new TV playing a real song holds the room's seat, the server
// relays its `tv:telemetry` as `tv:clock` to a second screen the host set to Words only, and that copy shows Catching
// up while the clock it hears is 600 ms off, then drops it once back in sync (world/copy-relay.ts).
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { copyOnRelay, RELAY_SONG } from '../../world/copy-relay';

test.use({
	coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' },
	demoLibrary: [[...DEMO_LIBRARY, RELAY_SONG], { scope: 'test' }]
});

test('the real relay: the copy hears the main TV; 600 ms off shows Catching up, back in sync it goes', async ({
	browser,
	world
}) => {
	const relay = await copyOnRelay(browser, world, 'words');
	try {
		const { page } = relay;
		const sync = page.locator('[data-ui="enc-tv"] [data-sync]');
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
		await relay.close();
	}
});
