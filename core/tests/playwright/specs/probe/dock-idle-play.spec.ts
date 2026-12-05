// The old Queue sheet's head on the old /queue, which stays until Room settings' switch deletes it with the old dock
// (#2821). The old dock's idle Play left with the old home (#2007).
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openQueue, openSheet, queueReady, readySong } from '../../world/actors';

test("the Queue sheet's head names its keys as one group", async ({ world }) => {
	const worker = await startFakeWorker(world);
	const maya = await world.openPhone('Maya');
	try {
		await readySong(world, maya, 'caroline');
	} finally {
		await worker.stop();
	}
	await queueReady(maya, 'caroline');
	await openQueue(maya);
	await openSheet(maya);
	// Pause and Skip, for everyone (#1558): Restart is the singer's, in their card on the Queue.
	const group = maya.locator(SEL.queueSheet).getByRole('group', { name: 'Playback' });
	await expect(group.getByRole('button')).toHaveCount(2);
});
