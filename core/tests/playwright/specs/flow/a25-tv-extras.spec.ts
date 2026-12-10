// #4472: A-25 TV extras as a flow step, so the coverage report (scripts/screen-coverage.mjs) counts its behaviour. The
// admin signs in, goes Admin › More › TV extras, turns one extra on through its confirm, finds it still on after a
// reload (the box kept it), and turns it off again, which saves at once with no confirm. The probe
// (specs/probe/a25-tv-extras.spec.ts) holds the rest: every row, the auto-off plate, the toasts' Undo.
import { test, expect, expectScreen } from '../../world/flow-room';
import { t } from '$lib/copy/en-admin';
import { en } from '$lib/copy/en';

const k = t.admin.tvExtras;
const LISTED = ['beat-visualizer', 'glow-flicker', 'dense-cheers', 'hype-meter', 'phase-crossfade'];

test('A-25: the admin reaches TV extras from More and turns one on and off', async ({ world, browser }) => {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	await world.becomeHost(page);
	// Every extra off by name, whatever the catalogue's defaults (TV-67).
	for (const key of LISTED)
		expect((await page.request.put(`/api/admin/tv-extras/${key}`, { data: { enabled: false } })).status()).toBe(200);

	await page.goto('/admin/more');
	await page.getByRole('link', { name: new RegExp(`^${k.title}`) }).click();
	await expect(page).toHaveURL(/\/admin\/tv-extras$/);
	await expectScreen(page, 'A-25');
	await expect(page.getByRole('switch')).toHaveCount(LISTED.length);

	const beat = page.getByRole('switch', { name: /^Beat visualizer/ });
	const confirm = page.getByRole('alertdialog', { name: k.confirm.title('Beat visualizer') });
	await expect(beat).toHaveAttribute('aria-checked', 'false');
	await beat.click();
	await confirm.getByRole('button', { name: k.confirm.yes }).click();
	await expect(confirm).toBeHidden();
	await expect(beat).toHaveAttribute('aria-checked', 'true');

	await page.reload();
	await expectScreen(page, 'A-25');
	await expect(beat).toHaveAttribute('aria-checked', 'true');

	await beat.click();
	await expect(confirm).toBeHidden();
	await expect(beat).toHaveAttribute('aria-checked', 'false');
	await page.reload();
	await expect(beat).toHaveAttribute('aria-checked', 'false');
	await context.close();
});

test('A-25 (#5030): a refused turn-on keeps the confirm open with the refusal as the server named it', async ({
	world,
	browser
}) => {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	await world.becomeHost(page);
	expect((await page.request.put('/api/admin/tv-extras/beat-visualizer', { data: { enabled: false } })).status()).toBe(
		200
	);
	await page.route('**/api/admin/tv-extras/beat-visualizer', (route) =>
		route.request().method() === 'PUT'
			? route.fulfill({
					status: 429,
					contentType: 'application/json',
					body: JSON.stringify({ ok: false, code: 'rate_limited', retryable: true })
				})
			: route.continue()
	);
	await page.goto('/admin/tv-extras');
	await expectScreen(page, 'A-25');
	const beat = page.getByRole('switch', { name: /^Beat visualizer/ });
	const confirm = page.getByRole('alertdialog', { name: k.confirm.title('Beat visualizer') });
	await beat.click();
	await confirm.getByRole('button', { name: k.confirm.yes }).click();
	// Before, the code rode in an Error's message, which Confirm never read: always Couldn't save.
	await expect(confirm).toContainText(en.errors.rate_limited);
	await expect(beat).toHaveAttribute('aria-checked', 'false');
	await context.close();
});
