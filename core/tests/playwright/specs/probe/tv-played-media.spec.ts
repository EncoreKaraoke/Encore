// The premise of `world/media.ts`: the new TV plays its song through an element that is not in the DOM, and
// `playedMedia` still reads it. If this goes red, every spec that reads the TV's audio through it reads nothing.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { playedMedia } from '../../world/media';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

test("the new TV's song plays through a detached element, and playedMedia reads it", async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		const tv = await world.openTv();
		await expect(tv.locator('[data-tv-code]')).toHaveCount(1);
		expect(await tv.locator('audio,video').count(), 'the new TV keeps no media element in the DOM').toBe(0);
		await queueReady(maya, 'caroline');
		await expect
			.poll(async () => (await playedMedia(tv)).find((m) => !m.paused && m.currentTime > 0.5), { timeout: 30_000 })
			.toMatchObject({ inDom: false, src: expect.stringMatching(/\S/) });
	} finally {
		await worker.stop();
	}
});
