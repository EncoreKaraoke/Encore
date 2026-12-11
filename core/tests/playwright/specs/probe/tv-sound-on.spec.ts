// `soundOn` must resume a REALLY suspended context, not make it read `running`: the new TV's clock resumes only a
// context it sees suspended, so a faked state froze the song at 0:00 with no T-07 (#3164). This forces the suspended
// context Chromium sometimes builds and asserts the default `openTv()` song's context runs and the song plays out, which
// takes soundOn's retry (with it disabled, the context's time stays at 0).
import { test, expect, type World } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { serverPlayback } from './audio-probe-support';
import type { Page } from '@playwright/test';

test.setTimeout(180_000);
// The new TV runs on the context clock; without preview `/tv?ui=next` lands on the old TV and proves nothing.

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

/** Every context the page builds is suspended by the BROWSER, not the app, the first time it runs, and refuses every
 *  `resume()` for 4 s after, as one with no activation yet would. The app's own resumes (play, sync, stage load) all
 *  land in that window, so only soundOn's retry starts it again. Installed as openTv's `init`, before soundOn patches
 *  `suspend`: a patched one would mark the context as the app's pause, which soundOn leaves alone. */
function forceSuspended() {
	const suspend = AudioContext.prototype.suspend;
	(window as unknown as { __forcedNative: boolean }).__forcedNative = /\[native code\]/.test(
		Function.prototype.toString.call(suspend)
	);
	const C = window.AudioContext;
	window.AudioContext = class extends C {
		refusedUntil = 0;
		constructor(o?: AudioContextOptions) {
			super(o);
			const w = window as unknown as { __contexts?: AudioContext[] };
			(w.__contexts ??= []).push(this);
			const once = () => {
				if (this.state !== 'running') return;
				this.removeEventListener('statechange', once);
				this.refusedUntil = Date.now() + 4000;
				void suspend.call(this);
			};
			this.addEventListener('statechange', once);
		}
		resume(): Promise<void> {
			return Date.now() < this.refusedUntil ? Promise.resolve() : super.resume();
		}
	} as typeof AudioContext;
}

const current = async (world: World) => (await serverPlayback(world.baseURL)).state.currentEntryId;

test('a suspended context still plays the song out under the default openTv()', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		await ready(world, theo, 'caroline');
		const tv = await world.openTv({ init: forceSuspended });
		await queueReady(theo, 'caroline');
		await expect.poll(() => current(world), { timeout: 30_000 }).not.toBeNull();
		// The premise, asserted: a patched suspend would read as the app pausing, and the retry would not be exercised.
		await expect
			.poll(() => tv.evaluate(() => (window as unknown as { __forcedNative?: boolean }).__forcedNative), {
				message: 'the forced suspend was not the native one'
			})
			.toBe(true);
		// The song clock is the context's time, and a suspended context's time stands still: past 2 s only if one really
		// runs. Read off the contexts themselves, as T-04 prints no time (DL-OWN-24).
		await expect
			.poll(
				() =>
					tv.evaluate(() =>
						Math.max(
							0,
							...((window as unknown as { __contexts?: AudioContext[] }).__contexts ?? []).map((c) =>
								c.state === 'running' ? c.currentTime : 0
							)
						)
					),
				{ timeout: 20_000, message: 'the song clock never moved off 0:00' }
			)
			.toBeGreaterThan(2);
		await expect.poll(() => current(world), { timeout: 30_000, message: 'the song never played out' }).toBeNull();
	} finally {
		await worker.stop();
	}
});
