// ENC-ROOM-407 (C-07): Night phases at /room/phases on a real build, previewed (DL-BLD-58), in a real room.
// shortcut: AT-02's quality sweep, AT-04's parity, AT-07 (a pick held until the song ends, which needs a song on
// stage) and AT-10's transition count land with the fixture-backed probes.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const PAGE = '[data-screen="C-07"]';
const phaseBtn = (page: Page, name: string) =>
	page.locator(`${PAGE} [data-region="phase-pick"]`).getByRole('button', { name: new RegExp(`^${name}`) });
const mode = (page: Page, name: string) =>
	page.locator(PAGE).getByRole('group', { name: 'Switch phases' }).getByRole('radio', { name });
/** A time row's stepper (C13 `mstep`, named by its row), which shows the time. */
const stepper = (page: Page, name: string) => page.locator(PAGE).getByRole('group', { name, exact: true });
const plate = (page: Page) => page.locator(`${PAGE} [data-region="auto-paused"]`);
const htmlPhase = (page: Page) => page.evaluate(() => document.documentElement.dataset.phase);
const settingsOf = async (page: Page) =>
	((await (await page.request.get('/api/room/settings')).json()) as { data: Record<string, number> }).data;

async function openPhases(page: Page): Promise<void> {
	await page.goto('/room/phases');
	await expect(page.getByRole('heading', { level: 1, name: 'Night phases' })).toBeVisible();
	await expect(phaseBtn(page, 'Warm-up')).toBeVisible();
}
/** The room at peak with the automatic switch on, as `?at=theo`. */
async function atPeak(page: Page): Promise<void> {
	expect((await page.request.put('/api/room/phase', { data: { phase: 'peak' } })).ok()).toBe(true);
	expect((await page.request.put('/api/room/phase', { data: { mode: 'auto' } })).ok()).toBe(true);
}

test.describe('previewed', () => {
	test('#3024: a fresh room with no phase picked reads a clock time, never NaN', async ({ world }) => {
		// The room's own start is its phase's start here; a room with none sends no "Since" (take-host.test.ts).
		const sam = await world.openPhone('Sam');
		// The clock back on: the world turns it off at Start (PIN_PHASE), and a fresh room's own default is auto.
		expect((await sam.request.put('/api/room/phase', { data: { mode: 'auto' } })).ok()).toBe(true);
		await openPhases(sam);
		const now = sam.locator(`${PAGE} [data-region="phase-now"]`);
		// A DotLine: the dot is CSS, so the items are read one by one.
		await expect(now.locator('.line .it')).toHaveText([/^Since \d\d:\d\d$/, /^next: /]);
		await expect(now).not.toContainText('NaN');
	});

	test('C-07-AT-05: at peak, Warm-up PUTs { warmup, manual }, toasts with Undo and the TV line, the page turns warm-up, Auto paused shows; Undo puts peak and auto back', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await atPeak(sam);
		await openPhases(sam);
		await expect(sam.locator(`${PAGE} [data-region="phase-now"]`)).toContainText('Peak');
		await expect(sam.locator(`${PAGE} [data-region="phase-now"]`)).toContainText('next: Late night around 00:30');
		await expect(phaseBtn(sam, 'Peak')).toHaveAttribute('aria-pressed', 'true');
		// The pressed card names the phase: Right now and the neon word are read, not shown (#4788).
		await expect(sam.locator(`${PAGE} [data-region="phase-now"] [data-now]`)).toHaveAttribute('data-now', 'read');
		await expect(sam.getByRole('region', { name: 'Right now' })).toBeVisible();
		await expect(plate(sam)).toHaveCount(0);

		const put = sam.waitForRequest((r) => r.url().endsWith('/api/room/phase') && r.method() === 'PUT');
		await phaseBtn(sam, 'Warm-up').click();
		expect((await put).postDataJSON()).toEqual({ phase: 'warmup', mode: 'manual' });
		await expect(phaseBtn(sam, 'Warm-up')).toHaveAttribute('aria-pressed', 'true');
		const toast = sam.locator('[data-sonner-toast]').filter({ hasText: 'The lights change: Come on in' });
		await expect(toast).toBeVisible();
		await expect(toast).toContainText('On the TV: Sam switched to Warm-up');
		await expect.poll(() => htmlPhase(sam), { timeout: 1_000 }).toBe('warmup');
		await expect(plate(sam)).toContainText('Auto paused. The night stays in Warm-up until you pick another.');
		await expect(sam.locator(`${PAGE} [data-region="phase-now"]`)).toContainText('stays until you pick another');

		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => htmlPhase(sam)).toBe('peak');
		await expect(plate(sam)).toHaveCount(0);
		await expect(phaseBtn(sam, 'Peak')).toHaveAttribute('aria-pressed', 'true');
		await expect(mode(sam, 'On their own')).toHaveAttribute('aria-checked', 'true');
	});

	test('C-07-AT-11 (#5148): the Last call switch PUTs { lastCall }, toasts with Undo, and Discover says it; Undo turns it off', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const priya = await world.openPhone('Priya');
		await openPhases(sam);
		const lastCall = sam.locator(PAGE).getByRole('switch', { name: 'Last call' });
		await expect(lastCall).toHaveAttribute('aria-checked', 'false');
		const put = sam.waitForRequest((r) => r.url().endsWith('/api/room/phase') && r.method() === 'PUT');
		await lastCall.click();
		expect((await put).postDataJSON()).toEqual({ lastCall: true });
		const toast = sam.locator('[data-sonner-toast]').filter({ hasText: 'Last call is on' });
		await expect(toast).toBeVisible();
		await expect(lastCall).toHaveAttribute('aria-checked', 'true');
		await priya.goto('/');
		await expect(priya.getByText(/Last call:/)).toBeVisible();
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(lastCall).toHaveAttribute('aria-checked', 'false');
		await expect(priya.getByText(/Last call:/)).toHaveCount(0);
	});

	test('C-07 §6: When I choose pauses auto with its toast and plate; Turn auto back on brings it back', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await atPeak(sam);
		await openPhases(sam);
		await mode(sam, 'When I choose').click();
		await expect(sam.locator('[data-sonner-toast]')).toContainText(
			'Auto paused. The night stays in Peak until you pick.'
		);
		await expect(plate(sam)).toBeVisible();
		await plate(sam).getByRole('button', { name: 'Turn auto back on' }).click();
		await expect(sam.locator('[data-sonner-toast]').first()).toBeVisible();
		await expect(plate(sam)).toHaveCount(0);
		await expect(mode(sam, 'On their own')).toHaveAttribute('aria-checked', 'true');
	});

	test('C-07-AT-06: + on Peak from stops at 02:00 and pushes late night to 03:00, whose − stops an hour after peak', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openPhases(sam);
		const peakLater = sam.getByRole('button', { name: 'Peak from 30 minutes later' });
		const lateEarlier = sam.getByRole('button', { name: 'Late night from 30 minutes earlier' });
		// One step at a time, each to its time: the stepper builds on the room's value, so a tap before the last one's
		// echo lands repeats it (the shared settings row's lost-tap pattern, which SaveHold #2718 fixes).
		for (const time of ['22:30', '23:00', '23:30', '00:00', '00:30', '01:00', '01:30', '02:00']) {
			await peakLater.click();
			await expect(stepper(sam, 'Peak from')).toContainText(time);
		}
		await expect(peakLater).toBeDisabled();
		await expect.poll(async () => (await settingsOf(sam)).phasePeakAt).toBe(1560);
		await expect.poll(async () => (await settingsOf(sam)).phaseLateAt).toBe(1620);
		await expect(stepper(sam, 'Peak from')).toContainText('02:00');
		await expect(stepper(sam, 'Late night from')).toContainText('03:00');
		// Late night can't be less than an hour after peak: at 02:00 that's 03:00, its own ceiling, so − is off.
		await expect(lateEarlier).toBeDisabled();
		await expect(sam.getByRole('button', { name: 'Late night from 30 minutes later' })).toBeDisabled();
		await expect.poll(async () => (await settingsOf(sam)).phaseLateAt).toBe(1620);
	});

	test('C-07-AT-03, AT-09: Tab reaches the phases in order; Enter on Late night picks it; Back from the page is /room', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await openPhases(sam);
		await phaseBtn(sam, 'Warm-up').focus();
		await sam.keyboard.press('Tab');
		await expect(phaseBtn(sam, 'Peak')).toBeFocused();
		await sam.keyboard.press('Tab');
		await expect(phaseBtn(sam, 'Late night')).toBeFocused();
		await sam.keyboard.press('Enter');
		await expect(phaseBtn(sam, 'Late night')).toHaveAttribute('aria-pressed', 'true');
		await expect(phaseBtn(sam, 'Late night')).toBeFocused();
		await expect.poll(() => htmlPhase(sam)).toBe('late');
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
	});

	test('C-07-AT-08: with everything locked the plate shows and every control is off; offline, the same', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: true } })).ok()).toBe(true);
		const sam = await world.openPhone('Sam');
		await openPhases(sam);
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toContainText('Alex is the host');
		for (const n of ['Warm-up', 'Peak', 'Late night']) await expect(phaseBtn(sam, n)).toBeDisabled();
		await expect(mode(sam, 'When I choose')).toBeDisabled();
		await expect(sam.locator(PAGE).getByRole('switch', { name: 'Last call' })).toBeDisabled();
		await expect(sam.getByRole('button', { name: 'Peak from 30 minutes later' })).toBeDisabled();
		const forced = await sam.request.put('/api/room/phase', { data: { phase: 'late' } });
		expect(forced.status()).toBe(403);
		await openPhases(alex);
		await expect(phaseBtn(alex, 'Late night')).toBeEnabled();
		await alex.context().setOffline(true);
		await expect(phaseBtn(alex, 'Late night')).toBeDisabled();
		await expect(mode(alex, 'When I choose')).toBeDisabled();
		await alex.context().setOffline(false);
	});

	test('C-07-AT-01: at 320 with 130 % text, Right now and Switch phases are in view', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 640 });
		await openPhases(sam);
		await sam.evaluate(() => (document.documentElement.style.fontSize = '130%'));
		await expect(sam.locator(`${PAGE} [data-region="phase-now"]`)).toBeInViewport();
		await expect(mode(sam, 'On their own')).toBeInViewport();
		expect(await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	});

	// The PR's frames: PHASE_SHOTS=<dir> writes them; any other run skips this.
	test('frames: C-07 at 390 and 320', async ({ world }) => {
		const dir = process.env.PHASE_SHOTS;
		test.skip(!dir, 'PHASE_SHOTS unset');
		const sam = await world.openPhone('Sam');
		await atPeak(sam);
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openPhases(sam);
			await sam.waitForTimeout(400);
			await sam.screenshot({ path: `${dir}/c07-${width}.png` });
		}
		await phaseBtn(sam, 'Late night').click();
		await expect(plate(sam)).toBeVisible();
		await sam.waitForTimeout(600);
		await sam.screenshot({ path: `${dir}/c07-late-320.png` });
	});
});
