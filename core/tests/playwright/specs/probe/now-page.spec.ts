// ENC-NGNOW-001 and -002 (next-gen now.md; #5903, #5904, #5674) on a real build, in a real room: Maya's song on
// stage, Fay a guest with no turn, Alex the host. The mini-player's row pushes Now: the song's block with no card
// around it and its transport (AT-NOW-01); a host-locked Skip shows its lock and opens Locked by the host
// (AT-NOW-02); Key + reads +1 on Fay's phone and the room's TV in one tap from Now (AT-NOW-03); ⋯ opens the exact
// guide level inline, no sheet, and Low snaps it to 50 % (AT-NOW-04). ⌄ takes Fay back to where she was.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

const BAR = '[data-region="nowbar"]';
const NOW = '[data-region="now-page"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const pb = (page: Page, name: string | RegExp) =>
	page.locator(NOW).getByRole('group', { name: 'Playback' }).getByRole('button', { name });

/** Maya's song on stage and paused, so the short fixture song stays put; the TV up (it says whether the key can
 *  change); Fay on Discover with the bar. `guideMix` gives the song a guide voice, so the guide row is live. */
async function room(world: World) {
	const worker = await startFakeWorker(world, { guideMix: true, seconds: 60 });
	await world.openTv();
	const maya = await world.openPhone('Maya');
	await readySong(world, maya, 'caroline');
	await queueReady(maya, 'caroline');
	const fay = await world.openPhone('Fay');
	await fay.setViewportSize({ width: 390, height: 844 });
	await fay.goto('/');
	await expect(fay.locator(`${BAR} .open`)).toContainText(/caroline/i, { timeout: 30_000 });
	await sendPlayerCommand(maya, { cmd: 'pause' });
	return { worker, maya, fay };
}

test('AT-NOW-01, AT-NOW-03, AT-NOW-04: the pill pushes Now; Key + is +1 on the TV; ⋯ opens the guide level inline', async ({
	world
}) => {
	test.setTimeout(150_000);
	const { worker, fay } = await room(world);
	try {
		await fay.locator(`${BAR} .open`).click();
		await expect(fay).toHaveURL(/\/now$/);
		const now = fay.locator(NOW);
		// AT-NOW-01: art, title, singer, progress and the transport, with no card or sheet around them.
		await expect(now.getByRole('heading', { level: 2 })).toContainText(/caroline/i);
		await expect(now.locator('[data-now-card]')).toContainText('Maya');
		await expect(now.getByRole('progressbar')).toBeVisible();
		for (const name of ['Restart', 'Resume', 'Skip']) await expect(pb(fay, name)).toBeVisible();
		await expect(fay.getByRole('dialog')).toHaveCount(0);
		await expect(fay.locator(BAR)).toHaveCount(0);

		// AT-NOW-03: one tap from Now, on this phone and in the room's playback the TV plays (it shows no key band,
		// DL-OWN-25); someone else's song toasts who it was for.
		const sound = now.locator('[data-region="now-sound"]');
		await sound.getByRole('button', { name: 'Key up' }).click();
		await expect(sound.getByRole('group', { name: 'Key' })).toContainText('+1');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift).toBe(1);
		await expect(fay.locator(TOAST)).toContainText('Key +1 for Maya');

		// AT-NOW-04: ⋯ opens the slider in the row (no sheet); 35 reads "35%"; Low snaps to 50 %.
		await sound.getByRole('button', { name: 'More guide levels' }).click();
		const slider = sound.getByRole('slider', { name: 'Guide level' });
		await expect(slider).toBeVisible();
		await expect(fay.getByRole('dialog')).toHaveCount(0);
		await slider.focus();
		await fay.keyboard.press('Home');
		for (let i = 0; i < 35; i++) await fay.keyboard.press('ArrowRight');
		await expect(sound).toContainText('35%');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.guideLevel).toBeCloseTo(0.35);
		await sound.getByRole('radio', { name: 'Low' }).click();
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.guideLevel).toBe(0.5);
		await expect(sound).toContainText('50%');

		// ⌄ goes back to Discover, with the bar.
		await now.getByRole('button', { name: 'Close' }).click();
		await expect(fay).toHaveURL(/\/$/);
		await expect(fay.locator(`${BAR} .open`)).toBeVisible();
	} finally {
		await worker.stop();
	}
});

test('AT-NOW-02, AT-SET-23: a host-locked Skip shows its lock on Now and toasts "Alex locked this"', async ({
	world
}) => {
	test.setTimeout(150_000);
	const { worker, fay } = await room(world);
	try {
		const alex = await world.openPhone('Alex');
		await alex.goto('/');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		const locks = { locks: ['skip', 'sound'], all: false };
		expect((await alex.request.put('/api/room/host/locks', { data: locks })).ok()).toBe(true);
		await fay.locator(`${BAR} .open`).click();
		const skip = pb(fay, 'Skip: locked by Alex. Ask Alex');
		await expect(skip).toBeVisible({ timeout: 10_000 });
		// The sound lock is one row naming whose controls they are.
		await expect(fay.locator('[data-region="now-sound"]')).toContainText("Alex's controls");
		await skip.click();
		await expect(fay.locator(TOAST)).toContainText('Alex locked this');
		await expect(fay.getByRole('dialog', { name: 'Skip is locked' })).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});
