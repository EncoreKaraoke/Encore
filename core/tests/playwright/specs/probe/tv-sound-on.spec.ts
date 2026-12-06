// `soundOn` must resume a REALLY suspended context, not make it read `running`: the new TV's clock resumes only a
// context it sees suspended, so a faked state froze the song at 0:00 with no T-07 (#3164). This forces the suspended
// context Chromium sometimes builds and asserts the default `openTv()` song moves and plays out.
import { test, expect, type World } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { serverPlayback } from './audio-probe-support';
import type { Page } from '@playwright/test';

test.setTimeout(180_000);
// The new TV runs on the context clock; without preview `/tv?ui=next` lands on the old TV and proves nothing.
test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

async function ready(world: World, phone: Page, query: string): Promise<void> {
	const track = await world.awaitDemoTrack(query);
	expect((await phone.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
	await expect
		.poll(
			async () => {
				const body = (await phone.request.get('/api/library').then((r) => r.json())) as {
					library: { id: string; instrumentalRef?: string | null }[];
				};
				return body.library.some((m) => m.id === track.id && !!m.instrumentalRef);
			},
			{ timeout: 60_000 }
		)
		.toBe(true);
}

/** Every context the page builds starts suspended, as Chromium's sometimes does. */
function forceSuspended() {
	const C = window.AudioContext;
	window.AudioContext = class extends C {
		constructor(o?: AudioContextOptions) {
			super(o);
			void this.suspend();
		}
	} as typeof AudioContext;
}

const current = async (world: World) => (await serverPlayback(world.baseURL)).state.currentEntryId;

test('a suspended context still plays the song out under the default openTv()', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		await ready(world, theo, 'caroline');
		const tv = await world.openTv();
		await tv.addInitScript(forceSuspended);
		await tv.reload();
		await queueReady(theo, 'caroline');
		await expect.poll(() => current(world), { timeout: 30_000 }).not.toBeNull();
		// The song clock on screen is the context's time, so it reads past 0:01 only if the real context runs.
		await expect(tv.locator('[data-ui="enc-tv"]'), 'the song clock never moved off 0:00').toContainText(
			/0:0[2-9] \/ 0:08/,
			{ timeout: 20_000 }
		);
		await expect.poll(() => current(world), { timeout: 30_000, message: 'the song never played out' }).toBeNull();
	} finally {
		await worker.stop();
	}
});
