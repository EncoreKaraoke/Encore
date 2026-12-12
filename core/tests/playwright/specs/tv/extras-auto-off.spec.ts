// ENC-TVX-002 (D-48, TV-66, AR-48), previewed on a fixture build: with an extra on, one 60 ms frame leaves it on and
// three in one window turn it off (DL-OWN-17), and the screen says so with the numbers it measured (`tv:extra-off`).
// It shows nothing for it: no toast, band or notice. With every extra off, no frame is sent, and T-04 is its base tier
// (T-04-AT-15). The admin's row is tests/playwright/specs/probe/tv-extras.spec.ts.
import { test, expect } from '../../world/fixtures';
import { openTvRoom } from '../../world/tv-room';
import { recordSent, sentOf, slowFrames } from '../../world/tv-extra-off';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

test('DL-OWN-17: one 60 ms frame with an extra on leaves it on; three in one window turn it off, with the numbers, and the TV shows nothing new', async ({
	browser,
	world
}) => {
	// Paused, so the stage's own text holds still while it is read.
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'theo',
		state: 'T-04/paused',
		overrides: { extras: 'beat-visualizer' },
		init: recordSent
	});
	try {
		// Past the guard's settle (SETTLE_MS): the page's own load is not an extra's frame cost.
		await tv.page.waitForTimeout(2_500);
		expect(await sentOf(tv.page)).toEqual([]);
		const before = await tv.page.locator('body').innerText();
		// The paused stage's own band (T-06 "Paused by") is the only one, before and after.
		const band = tv.page.locator('[data-region="band"][data-band]');
		const bands = await band.evaluateAll((els) => els.map((e) => e.getAttribute('data-band')));
		// A lone hitch is common on a healthy TV: it leaves the extra on.
		await slowFrames(tv.page, 1);
		await tv.page.waitForTimeout(500);
		expect(await sentOf(tv.page)).toEqual([]);
		await slowFrames(tv.page);
		await expect.poll(async () => (await sentOf(tv.page)).length).toBe(1);
		const [sent] = await sentOf(tv.page);
		expect(sent).toMatchObject({ type: 'tv:extra-off', key: 'beat-visualizer', reason: 'long-frames' });
		expect(sent!.longFrames).toBeGreaterThanOrEqual(3);
		expect(Number.isFinite(sent!.medianFps)).toBe(true);
		// No toast, band or notice: the screen's words are what they were.
		expect(await tv.page.locator('body').innerText()).toBe(before);
		expect(await band.evaluateAll((els) => els.map((e) => e.getAttribute('data-band')))).toEqual(bands);
		// Once off it is off for the session: more slow frames send nothing more.
		await slowFrames(tv.page);
		await tv.page.waitForTimeout(300);
		expect(await sentOf(tv.page)).toHaveLength(1);
	} finally {
		await tv.close();
	}
});

const STAGE = 'main.scene[data-screen="T-04"]';

// T-04-AT-15 (TVS-51): every extra off is the base tier, faithfully: the still band behind the lyrics, one chip in
// flight at a time and no meter, and the same words on the screen as with every extra on.
test('T-04-AT-15: extras=none is the still band, one chip at a time, no meter, and the text of extras=all', async ({
	browser,
	world
}) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'theo',
		overrides: { extras: 'none', behind: 'viz', reactions: '30' }
	});
	try {
		await expect(tv.page.locator(`${STAGE} [data-viz="still"]`)).toBeVisible();
		await expect(tv.page.locator(`${STAGE} canvas`)).toHaveCount(0);
		const seen = await tv.page.evaluate(
			(stage) =>
				new Promise<{ most: number; meters: number }>((done) => {
					let most = 0;
					let meters = 0;
					const t = setInterval(() => {
						most = Math.max(most, document.querySelectorAll(`${stage} .lane .chip.flight`).length);
						meters = Math.max(meters, document.querySelectorAll(`${stage} [data-hype]`).length);
					}, 50);
					setTimeout(() => (clearInterval(t), done({ most, meters })), 4_000);
				}),
			STAGE
		);
		expect(seen.most, 'chips in flight at once, with the door sending cheers').toBe(1);
		expect(seen.meters).toBe(0);
		// Paused and with no cheers the words hold still, so the two screens' text compares byte for byte.
		const text = async (extras: string) => {
			await tv.load('theo', 'T-04/paused', { extras, behind: 'viz', reactions: '0' });
			await expect(tv.page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
			await tv.page.waitForTimeout(500);
			// The elapsed time is where each load's pause landed, not the extras': it is masked, the length kept.
			return (await tv.page.locator(STAGE).innerText()).replace(/\b\d+:\d{2}(?= \/ )/g, 'm:ss');
		};
		const none = await text('none');
		expect(await text('all')).toBe(none);
	} finally {
		await tv.close();
	}
});

// T-04-AT-15: past the gate with every extra on, the TV turns one off and says so with its numbers, and shows nothing.
test('T-04-AT-15: throttled past the gate with extras=all, one extra goes off with its numbers, and the TV shows nothing', async ({
	browser,
	world
}) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'theo',
		overrides: { extras: 'all', reactions: '0' },
		init: recordSent
	});
	const cdp = await tv.page.context().newCDPSession(tv.page);
	try {
		await tv.page.waitForTimeout(2_500);
		const shown = () =>
			tv.page.evaluate(() => [...document.querySelectorAll('[role="status"], [data-band], header .notice')].length);
		const before = await shown();
		// 40×: at 20× this page makes about 2 long frames and then idles, short of DL-OWN-17's 3 in about half the runs.
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 40 });
		await expect.poll(async () => (await sentOf(tv.page)).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
		await tv.page.waitForTimeout(1_500);
		const sent = await sentOf(tv.page);
		expect(sent, 'the TV ends with one extra off').toHaveLength(1);
		expect(sent[0]).toMatchObject({ type: 'tv:extra-off', reason: 'long-frames' });
		expect(Number.isFinite(sent[0]!.medianFps)).toBe(true);
		expect(sent[0]!.longFrames).toBeGreaterThanOrEqual(3);
		expect(await shown(), 'no band, notice or status for it').toBe(before);
	} finally {
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
		await tv.close();
	}
});

// #3579: the visualizer's canvas leaves under a band or a notice (#3566) and mounts again mid-song. A slow TV's long
// mount frame then is not the extra's frame cost, so the guard settles again and the extra stays on; past that settle
// the guard still judges it.
const LIVE = `${STAGE} canvas[data-viz="live"]`;
for (const [cause, state, resume] of [
	['a resume', 'T-04/paused', true],
	['a top-mode notice going', 'T-04/notice', false]
] as const)
	test(`slow frames as the canvas mounts again after ${cause} leave the extra on`, async ({ browser, world }) => {
		const overrides = { extras: 'beat-visualizer', behind: 'viz' };
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state, overrides, init: recordSent });
		try {
			await expect(tv.page.locator(LIVE)).toHaveCount(0);
			// Past the page's own settle, so only a re-arm keeps the mount's frame out of the window.
			await tv.page.waitForTimeout(2_500);
			if (resume) await tv.load('theo', undefined, overrides);
			// The notice's 5 s (TV_NOTICE_MS) runs out on the TV's own clock, with no new snapshot.
			await expect(tv.page.locator(LIVE)).toHaveCount(1, { timeout: 10_000 });
			// Three, inside the re-arm's settle: enough to trip it past the settle, so the settle alone keeps it on.
			await slowFrames(tv.page);
			await tv.page.waitForTimeout(300);
			expect(await sentOf(tv.page)).toEqual([]);
			await expect(tv.page.locator(LIVE)).toHaveCount(1);
			// Settled again, slow frames are the extra's.
			await tv.page.waitForTimeout(2_500);
			await slowFrames(tv.page);
			await expect.poll(async () => (await sentOf(tv.page)).length).toBe(1);
		} finally {
			await tv.close();
		}
	});

// #3594: a re-arm skips frames but keeps the window, so a TV steadily under 55 fps is judged on its frame rate even
// with a snapshot (each one a re-arm) every 4 s, well inside SETTLE_MS + the 10 s window.
test('a TV steadily under 55 fps loses the extra for its frame rate, with a snapshot every 4 s', async ({
	browser,
	world
}) => {
	const overrides = { extras: 'beat-visualizer' };
	const state = 'T-04/paused';
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state, overrides, init: recordSent });
	try {
		// About 40 fps: each frame blocks 20 ms, well under the 50 ms long frame.
		await tv.page.evaluate(() => {
			const busy = () => {
				const t = performance.now();
				while (performance.now() - t < 20);
				requestAnimationFrame(busy);
			};
			requestAnimationFrame(busy);
		});
		for (let i = 0; i < 5 && !(await sentOf(tv.page)).length; i++) {
			await tv.page.waitForTimeout(4_000);
			await tv.load('theo', state, overrides);
		}
		await expect.poll(async () => (await sentOf(tv.page)).length, { timeout: 4_000 }).toBe(1);
		const [sent] = await sentOf(tv.page);
		// A loaded host can stretch 3 frames past 50 ms: the long-frame rule then speaks first, and says nothing of this one.
		test.skip(sent?.reason === 'long-frames', 'inconclusive: frames went long on this host');
		expect(sent).toMatchObject({ type: 'tv:extra-off', reason: 'fps' });
		expect(sent!.longFrames).toBeLessThan(3);
	} finally {
		await tv.close();
	}
});

test('with every extra off, no window is kept and no frame is sent', async ({ browser, world }) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'theo',
		state: 'T-04/paused',
		overrides: { extras: 'none' },
		init: recordSent
	});
	try {
		await tv.page.waitForTimeout(2_500);
		await slowFrames(tv.page, 3, 80);
		await tv.page.waitForTimeout(500);
		expect(await sentOf(tv.page)).toEqual([]);
	} finally {
		await tv.close();
	}
});
