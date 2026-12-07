// ENC-TVX-005 (D-48, AR-47, AR-49, TV-64, TV-65), previewed: the box's TV extras reach the new TV on its feed. In a
// real room the admin's switch is one `tv.extras` delta: the extra's render path loads without a reload and leaves the
// moment it goes off, back to its base fallback, and with every extra off its chunk is never fetched. On a fixture
// build from loopback, `?extras=` sets the map the fixture TV gets.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';

/** The built chunk of the `beat-visualizer` render path, off the client manifest. */
function vizChunk(): string {
	const manifest = JSON.parse(
		readFileSync(join(process.cwd(), '.svelte-kit/output/client/.vite/manifest.json'), 'utf8')
	);
	return (manifest['src/lib/tv/extras/beat-visualizer/VizCanvas.svelte'] as { file: string }).file;
}

async function setExtra(admin: Page, enabled: boolean, key = 'beat-visualizer') {
	const res = await admin.request.put(`/api/admin/tv-extras/${key}`, { data: { enabled } });
	expect(res.status(), `PUT /api/admin/tv-extras/${key} ${enabled}`).toBe(200);
}
/** Plays the paused song on. The canvas only runs while nothing covers it, and the Paused band does (#3578). */
async function play(phone: Page, baseURL: string) {
	await sendPlayerCommand(phone, { cmd: 'play' });
	await expect.poll(async () => (await serverPlayback(baseURL)).state.isPlaying).toBe(true);
}
/** The other built extras off by name, whatever the catalogue's defaults (TV-67): TV-66 turns off one at a time. */
const OTHERS = ['dense-cheers', 'hype-meter', 'phase-crossfade'];

test.describe('a real room', () => {
	test("the admin's switch loads the extra within one delta, no reload; off takes it away; off is never fetched", async ({
		browser,
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world, { seconds: 60 });
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
		try {
			const theo = await world.openPhone('Theo');
			// The admin's switch off to start, whatever the catalogue's default (a graduated extra is on, TV-67).
			await world.becomeHost(theo);
			await setExtra(theo, false);
			await ctx.addInitScript(soundOn);
			const tv = await ctx.newPage();
			const fetched: string[] = [];
			tv.on('request', (r) => fetched.push(new URL(r.url()).pathname));
			let loads = 0;
			tv.on('load', () => loads++);
			await tv.goto('/tv?ui=next');
			const put = await theo.request.put('/api/room/settings', { data: { patch: { tvBehind: 'viz' } } });
			expect(put.status()).toBe(200);
			await readySong(world, theo, 'caroline');
			await queueReady(theo, 'caroline');
			await expect(tv.locator(STAGE)).toBeVisible({ timeout: 60_000 });
			await sendPlayerCommand(theo, { cmd: 'pause' });
			await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);

			// The extra off: the base fallback, and the extra's chunk never fetched.
			const chunk = `/${vizChunk()}`;
			await expect(tv.locator(`${STAGE} [data-viz="still"]`)).toBeVisible();
			expect(fetched).not.toContain(chunk);

			// On, and played on: the Paused band covers the band, so the canvas waits for the play (TVS-34a, #3578).
			await setExtra(theo, true);
			await play(theo, world.baseURL);
			await expect(tv.locator(`${STAGE} canvas[data-viz="live"]`)).toBeVisible();
			await expect(tv.locator(`${STAGE} [data-viz="still"]`)).toHaveCount(0);
			expect(fetched).toContain(chunk);

			await setExtra(theo, false);
			await expect(tv.locator(`${STAGE} canvas`)).toHaveCount(0);
			await expect(tv.locator(`${STAGE} [data-viz="still"]`)).toBeVisible();
			// One page load all along: the extra came and went on the feed.
			expect(loads).toBe(1);
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});

	test('ENC-TVX-002: a slow frame turns the extra off on that screen, the admin gets one auto-off row, a reload tries it again', async ({
		browser,
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world, { seconds: 60 });
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
		try {
			const theo = await world.openPhone('Theo');
			await world.becomeHost(theo);
			for (const key of OTHERS) await setExtra(theo, false, key);
			// Off until the song is on stage and paused. While any extra is on the guard samples every frame, on any
			// screen (#3062), so with it on from the start a busy runner's own long frame while the song readied turned
			// it off before T-04 drew it, and the canvas never came (main's probe shards, Dec 7). Turning it on
			// re-arms the guard's settle, so only the frame below is the slow one.
			await setExtra(theo, false);
			await ctx.addInitScript(soundOn);
			const tv = await ctx.newPage();
			await tv.goto('/tv?ui=next');
			const viz = await theo.request.put('/api/room/settings', { data: { patch: { tvBehind: 'viz' } } });
			expect(viz.status()).toBe(200);
			await readySong(world, theo, 'caroline');
			await queueReady(theo, 'caroline');
			await expect(tv.locator(STAGE)).toBeVisible({ timeout: 60_000 });
			await sendPlayerCommand(theo, { cmd: 'pause' });
			await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
			await setExtra(theo, true);
			await play(theo, world.baseURL);
			await expect(tv.locator(`${STAGE} canvas[data-viz="live"]`)).toBeVisible();

			// Past the guard's settle (SETTLE_MS), then one 60 ms frame on the TV's main thread, as a decode or a GC
			// would block it.
			await tv.waitForTimeout(2_500);
			await tv.evaluate(
				() =>
					new Promise<void>((done) =>
						requestAnimationFrame(() => {
							const t = performance.now();
							while (performance.now() - t < 60);
							done();
						})
					)
			);
			await expect(tv.locator(`${STAGE} canvas`)).toHaveCount(0);
			await expect(tv.locator(`${STAGE} [data-viz="still"]`)).toBeVisible();
			const row = async () =>
				(
					(await (await theo.request.get('/api/admin/snapshot')).json()) as {
						data: { needsYou: { kind: string; params: Record<string, string> }[] };
					}
				).data.needsYou.filter((n) => n.kind === 'tv-extra-off');
			await expect.poll(async () => (await row()).length).toBe(1);
			expect((await row())[0]!.params.key).toBe('beat-visualizer');

			// The admin's switch is still on: a reload tries the extra again.
			await tv.reload();
			await expect(tv.locator(`${STAGE} canvas[data-viz="live"]`)).toBeVisible({ timeout: 30_000 });
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});

	// #3555: the usual night, the extra on before the song. The stage change mounts its canvas and starts the media, and
	// the guard's settle restarts with it, so those frames don't turn it off before it draws. No injected frame: the
	// screen's own mount is the cost under test. The TV opens once the song is ready, so the wait for the fake worker
	// isn't spent on a lobby whose frames the guard also counts (#3062).
	test('#3555: an extra on from the start draws on T-04', async ({ browser, world }) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world, { seconds: 60 });
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
		try {
			const theo = await world.openPhone('Theo');
			await world.becomeHost(theo);
			for (const key of OTHERS) await setExtra(theo, false, key);
			await setExtra(theo, true);
			const viz = await theo.request.put('/api/room/settings', { data: { patch: { tvBehind: 'viz' } } });
			expect(viz.status()).toBe(200);
			await readySong(world, theo, 'caroline');
			await ctx.addInitScript(soundOn);
			const tv = await ctx.newPage();
			await tv.goto('/tv?ui=next');
			await queueReady(theo, 'caroline');
			await expect(tv.locator(STAGE)).toBeVisible({ timeout: 60_000 });
			await expect(tv.locator(`${STAGE} canvas[data-viz="live"]`)).toBeVisible();
			// It drew, and nothing on the way turned it off. Not held past the settle: a slow frame while it plays may
			// rightly turn it off on a busy runner, and that is ENC-TVX-002's test above.
			const snap = (await (await theo.request.get('/api/admin/snapshot')).json()) as {
				data: { needsYou: { kind: string }[] };
			};
			expect(snap.data.needsYou.filter((n) => n.kind === 'tv-extra-off')).toEqual([]);
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});
});

test.describe('a fixture build', () => {
	test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

	test("?extras= sets the fixture TV's map from loopback, never the box's switches", async ({ browser, world }) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
		try {
			const tv = await ctx.newPage();
			const maps: unknown[] = [];
			tv.on('websocket', (ws) =>
				ws.on('framereceived', ({ payload }) => {
					if (typeof payload === 'string' && payload.startsWith('{"t":"snapshot"'))
						maps.push((JSON.parse(payload) as { room: { extras: unknown } }).room.extras);
				})
			);
			await tv.goto('/tv?ui=next&at=theo&extras=beat-visualizer');
			await expect(tv.locator(STAGE)).toBeVisible();
			await expect
				.poll(() => maps.at(-1), { message: "the fixture TV's snapshot extras" })
				.toMatchObject({ 'beat-visualizer': true, 'dense-cheers': false });
			// The box's own switches never moved.
			const admin = await world.openPhone('Sam');
			await world.becomeHost(admin);
			const state = (await (await admin.request.get('/api/admin/tv-extras')).json()) as {
				data: { defs: { key: string; default: boolean }[]; state: { key: string; enabled: boolean }[] };
			};
			const byDefault = state.data.defs.find((d) => d.key === 'beat-visualizer')!.default;
			expect(state.data.state.find((s) => s.key === 'beat-visualizer')?.enabled).toBe(byDefault);
		} finally {
			await ctx.close();
		}
	});
});
