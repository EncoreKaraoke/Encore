// ENC-ROOM-403 (C-03 Sound and output; D-13, D-43): /room/sound on a real build, previewed (DL-BLD-58), in a real
// room with the room's TV open, so the test sound plays and asks.
// shortcut: no fixtures run in this build, so AT-02's quality matrix and AT-04's parity land with the fixture-backed
// screens, and "mid-song" (G38) is the unit test's; AT-11's keyboard walk is C-02's (the same segmented rows).
import type { Page } from '@playwright/test';
import { en } from '$lib/copy/en';
import { test, expect } from '../../world/fixtures';
import { toast } from '../../world/toast';

const PAGE = '[data-screen="C-03"]';
const TEST = `${PAGE} [data-region="sound-test"]`;
const s = en.room.sound;
const group = (page: Page, name: string) => page.locator(PAGE).getByRole('group', { name });
const option = (page: Page, row: string, name: string) => group(page, row).getByRole('radio', { name });
const settingsOf = async (page: Page) =>
	((await (await page.request.get('/api/room/settings')).json()) as { data: Record<string, unknown> }).data;
const shot = async (page: Page, name: string) => {
	const dir = process.env.SOUND_SHOTS;
	if (!dir) return;
	await page.evaluate(() => document.fonts.ready.then(() => undefined));
	await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

async function openSound(page: Page): Promise<void> {
	await page.goto('/room/sound');
	await expect(page.getByRole('heading', { level: 1, name: 'Sound and output' })).toBeVisible();
	await expect(page.locator(TEST)).toBeVisible();
}

test.describe('previewed', () => {
	test('C-03-AT-01, AT-08: at 320 Play a test sound is in view; a new room reads TV · Low, no quality', async ({
		world
	}) => {
		await world.openTv();
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 568 });
		await openSound(sam);
		await expect(sam.locator(`${TEST} [data-plate="unchecked"]`)).toContainText(s.test.uncheckedTitle);
		await expect(sam.getByRole('button', { name: s.test.play })).toBeInViewport();
		await expect(option(sam, s.out.label, en.room.check.tv.name)).toHaveAttribute('aria-checked', 'true');
		await expect(option(sam, en.turn.sound.guide, en.turn.guide.low)).toHaveAttribute('aria-checked', 'true');
		// No Song intro row: nothing plays it (#3564).
		await expect(sam.locator(PAGE)).not.toContainText(/quality|song intro/i);
		await shot(sam, 'c03-unchecked-320');
	});

	test('C-03-AT-05, AT-06, AT-03: Play, Did you hear it? with focus on Yes, No sound, again, Yes; Back is /room', async ({
		world
	}) => {
		await world.openTv();
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await sam
			.getByRole('link', { name: /^Sound and output/ })
			.first()
			.click();
		await expect(sam).toHaveURL(/\/room\/sound$/);
		const sent = sam.waitForRequest((r) => r.url().endsWith('/api/room/checks/sound/test') && r.method() === 'POST');
		await sam.getByRole('button', { name: s.test.play }).click();
		await sent;
		const ask = sam.locator(TEST).getByRole('group', { name: en.room.check.sound.not });
		await expect(ask).toBeVisible({ timeout: 15_000 });
		await expect(ask).toContainText(s.test.askLine('TV speakers'));
		const yes = ask.getByRole('button', { name: en.room.check.heard });
		await expect(yes).toBeFocused();
		await shot(sam, 'c03-ask-390');
		// AT-06: No sound sends heard:false and says what to check.
		const no = sam.waitForRequest((r) => r.url().endsWith('/api/room/checks/sound/heard'));
		await ask.getByRole('button', { name: s.test.noSound }).click();
		expect((await no).postDataJSON()).toEqual({ heard: false });
		await expect(sam.locator(TEST).getByRole('alert')).toContainText(s.test.noTitle('TV speakers'));
		await expect(sam.getByRole('button', { name: s.test.again })).toBeFocused();
		await shot(sam, 'c03-no-390');
		await sam.getByRole('button', { name: s.test.again }).click();
		await expect(ask).toBeVisible({ timeout: 15_000 });
		const heard = sam.waitForRequest((r) => r.url().endsWith('/api/room/checks/sound/heard'));
		await yes.click();
		expect((await heard).postDataJSON()).toEqual({ heard: true });
		await expect(toast(sam).getByText(en.toast.check.ready(en.room.check.sound.name))).toBeVisible();
		// Works has no plate: the section's tag says Ready and Play stays (#3548).
		await expect(sam.locator(TEST).getByText(en.room.check.pill.ready, { exact: true })).toBeVisible();
		await expect(sam.locator(`${TEST} [data-plate]`)).toHaveCount(0);
		await expect(sam.getByRole('button', { name: s.test.play })).toBeFocused();
		await shot(sam, 'c03-works-390');
		// AT-03: the test added no history entries.
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
	});

	test('C-03-AT-07: Soundbar saves and the test says soundbar; each row writes its own field', async ({ world }) => {
		await world.openTv();
		const sam = await world.openPhone('Sam');
		await openSound(sam);
		await option(sam, s.out.label, en.room.areas.soundValue.soundbar).click();
		await expect.poll(async () => (await settingsOf(sam)).audioOutput).toBe('soundbar');
		await sam.getByRole('button', { name: s.test.play }).click();
		const ask = sam.locator(TEST).getByRole('group', { name: en.room.check.sound.not });
		await expect(ask).toContainText(s.test.askLine('soundbar'), { timeout: 15_000 });
		await expect(sam.locator(PAGE)).not.toContainText(/machine|worker/i);
		// The guide row writes its own field only.
		await option(sam, en.turn.sound.guide, en.turn.guide.full).click();
		await expect.poll(async () => (await settingsOf(sam)).guideLevelDefault).toBe(1);
		expect((await settingsOf(sam)).audioOutput).toBe('soundbar');
	});

	test('C-03-AT-09: locked, the plate shows and Play waits with its reason; the same test on /room still works', async ({
		world
	}) => {
		await world.openTv();
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: true } })).ok()).toBe(true);
		const sam = await world.openPhone('Sam');
		await openSound(sam);
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toBeVisible();
		const play = sam.getByRole('button', { name: s.test.play });
		await expect(play).toBeDisabled();
		await expect(play).toHaveAccessibleDescription(s.lockedReason);
		await expect(option(sam, s.out.label, en.room.areas.soundValue.soundbar)).toBeDisabled();
		await shot(sam, 'c03-locked-390');
		await sam.goto('/room');
		const fromRoom = sam.waitForRequest((r) => r.url().endsWith('/api/room/checks/sound/test'));
		await sam.locator('[data-check="sound"]').getByRole('button', { name: en.room.check.sound.first }).click();
		expect((await fromRoom).method()).toBe('POST');
	});

	test('C-03-AT-10: offline, Play waits with the reason and every option is off', async ({ world }) => {
		await world.openTv();
		const sam = await world.openPhone('Sam');
		await openSound(sam);
		await sam.context().setOffline(true);
		const play = sam.getByRole('button', { name: s.test.play });
		await expect(play).toBeDisabled({ timeout: 15_000 });
		await expect(play).toHaveAccessibleDescription(en.state.conn.chip);
		await expect(option(sam, s.out.label, en.room.areas.group.box)).toBeDisabled();
		await sam.context().setOffline(false);
		await expect(play).toBeEnabled({ timeout: 20_000 });
	});

	test('C-03 §11: with no TV paired, Play waits with the TV check’s line', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openSound(sam);
		const play = sam.getByRole('button', { name: s.test.play });
		await expect(play).toBeDisabled();
		await expect(play).toHaveAccessibleDescription(/TV/);
	});

	// AT-W-27 (ENC-NGW-001): the canvas opens the page in its centre column, one page with Back; no split list.
	test('C-03 §3, AT-W-27: at 1280 Sound and output opens in the centre column, with Back and no area list', async ({
		world
	}) => {
		await world.openTv();
		const sam = await world.openPhone('Sam');
		await openSound(sam);
		await sam.setViewportSize({ width: 1280, height: 800 });
		await expect(sam.locator(`.enc-canvas ${PAGE}`)).toBeVisible();
		await expect(sam.locator(`${PAGE} [data-region="room-areas"]`)).toBeHidden();
		await expect(sam.locator('[data-region="room-head"]').getByRole('button', { name: 'Back' })).toBeVisible();
		await shot(sam, 'c03-canvas-1280');
	});
});
