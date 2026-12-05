// 00-shell AdminPage's back link on a previewed box: a nav row's own page drops it from 60em, where the nav already
// holds the row (the prototype's `.back.up`); a page under a row keeps it; the phone keeps both.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { t } from '$lib/copy/en-admin';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

test("a nav row's own page drops its back link on the laptop; a page under a row and the phone keep theirs", async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'back-w' });
	try {
		const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 1280, height: 800 } });
		const page = await context.newPage();
		await world.becomeHost(page);
		await page.goto('/admin/library');
		await expect(page.getByRole('heading', { level: 1, name: t.admin.library.title })).toBeVisible();
		await expect(page.getByRole('main').getByRole('link', { name: t.admin.library.back })).toBeHidden();
		await page.goto('/admin/workers/back-w');
		await expect(page.getByRole('main').getByRole('link', { name: t.admin.worker.back, exact: true })).toBeVisible();
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/admin/library');
		await expect(page.getByRole('main').getByRole('link', { name: t.admin.library.back })).toBeVisible();
	} finally {
		await up.stop();
	}
});
