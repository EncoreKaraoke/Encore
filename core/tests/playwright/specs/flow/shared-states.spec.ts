// Shared states (05 §4.6, #4471): each one reached the way a guest meets it and asserted with `expectScreen`, so
// screen coverage counts its behaviour path. S-05 (Toast with Undo) is #4466's; S-07, S-08 and S-10 are 01-join's
// and failure-paths'. The fixture `state`s are the parity pairs' own (generate-pairs.ts STATE_ROUTES).
import { test, expect, expectScreen, screenOf } from '../../world/flow-room';
import { goOffline } from '../../world/actors';
import { en } from '$lib/copy/en';
import { enError } from '$lib/copy/en-error';

test('S-01: offline, the connection banner shows; back online, it goes', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.goto('/');
	await page.waitForLoadState('networkidle');
	await goOffline(page);
	await expectScreen(page, 'S-01');
	await expect(screenOf(page, 'S-01')).toContainText(en.state.conn.chip, { timeout: 6_000 });
	await page.context().setOffline(false);
	await expect(screenOf(page, 'S-01')).toBeHidden({ timeout: 10_000 });
});

test('S-02: a page whose load fails shows the error page, and Back to the room leaves it', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.goto('/?at=theo&state=error');
	await expectScreen(page, 'S-02');
	await page.getByRole('link', { name: enError.backToRoom }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect(screenOf(page, 'S-02')).toBeHidden();
});

test('S-03: an unknown address shows Not found, and Back to the room leaves it', async ({ world }) => {
	const page = await world.openPhone('Sam');
	const res = await page.goto('/no-such-page');
	expect(res?.status()).toBe(404);
	await expectScreen(page, 'S-03');
	await page.getByRole('link', { name: enError.backToRoom }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect(screenOf(page, 'S-03')).toBeHidden();
});

test("S-04: Discover's lists on the way show their skeletons", async ({ world }) => {
	const page = await world.openPhone('Sam');
	// The lists stay on the way, so the page never fires `load`.
	await page.goto('/?at=theo&state=loading', { waitUntil: 'commit' });
	await expectScreen(page, 'S-04');
	await expect(page.locator('[data-skeleton="shelf"]').first()).toBeVisible();
});

// ENC-NGSET-011: Leave asks in its row now (NG-069), so S-06 is read on Account's Keep me off.
test('S-06: Keep me off asks first; Escape keeps you kept', async ({ world }) => {
	const page = await world.openPhone('Sam');
	expect((await page.request.post('/api/me/keep')).ok()).toBe(true);
	await page.goto('/you/account');
	const keep = page.locator('[data-screen="G-31"]').getByRole('switch', { name: en.you.account.keep });
	await expect(page.locator('[data-screen="G-31"] h1')).toBeFocused({ timeout: 15_000 });
	await keep.click();
	await expectScreen(page, 'S-06');
	await expect(screenOf(page, 'S-06')).toHaveAttribute('role', 'alertdialog');
	await page.keyboard.press('Escape');
	await expect(screenOf(page, 'S-06')).toBeHidden();
	await expect(keep).toBeChecked();
	await expect(page).toHaveURL(/\/you\/account$/);
});

test('S-09: while the box is starting, the room shows it is waking up', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.goto('/?at=theo&state=waking');
	await expectScreen(page, 'S-09');
	await expect(screenOf(page, 'S-09')).toContainText(en.state.waking.title);
	// The title the route announcer reads is S-09's, not the route's ("Discover").
	await expect(page).toHaveTitle(en.state.waking.title);
});

test('#4791: every Room settings page is one main landmark, headed by its h1', async ({ world }) => {
	const page = await world.openPhone('Sam');
	for (const path of ['/room', '/room/turns', '/room/people']) {
		await page.goto(path);
		await expect(page.getByRole('main')).toHaveCount(1);
		await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
	}
});
