// The admin Accounts page on a real core (proposal 30 v2, PR 5b; #1653): This machine links to Server admin for the
// host only; deleting an account offers Undo and Undo brings it back; merging one into another leaves one. Frames at
// 390 and 320.
import { test, expect } from '../../world/fixtures';
import { readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';

async function frames(page: Page, name: string, shot: (file: string) => string): Promise<void> {
	await page.waitForTimeout(500);
	await page.screenshot({ path: shot(`${name}-390.png`) });
	await page.setViewportSize({ width: 320, height: 568 });
	await page.screenshot({ path: shot(`${name}-320.png`) });
	await page.setViewportSize({ width: 390, height: 844 });
}

async function keep(page: Page): Promise<void> {
	await page.goto('/settings/you');
	await page.getByRole('button', { name: 'Keep me', exact: true }).click();
	await expect(page.getByRole('heading', { name: /is kept on this phone/ })).toBeVisible();
}

test('the host deletes an account with Undo and merges two into one', async ({ world }, info) => {
	test.setTimeout(240_000);
	const shot = (f: string) => info.outputPath(f);
	const worker = await startFakeWorker(world);
	try {
		await world.openTv();
		const theo = await world.openPhone('Theo');
		await readySong(world, theo, 'caroline');
		await readySong(world, theo, 'believin');
		const dana = await world.openPhone('Dana');
		await theo.goto('/');
		await singOnce(theo, 'caroline');
		await keep(theo);
		await dana.goto('/');
		await singOnce(dana, 'believin');
		await keep(dana);

		// A guest's This machine has no door to Server admin; the host's does.
		await theo.goto('/settings/server');
		await expect(theo.getByRole('link', { name: 'Server admin' })).toHaveCount(0);
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		await host.goto('/settings/server');
		await host.getByRole('link', { name: 'Server admin' }).click();
		await host.waitForURL((u) => u.pathname === '/admin');
		await expect(host.getByRole('button', { name: 'Delete Theo' })).toBeVisible();
		await frames(host, 'admin-accounts', shot);

		// Delete, then Undo: the row comes back and the person is still kept.
		await host.getByRole('button', { name: 'Delete Theo' }).click();
		await host.locator('[role="alertdialog"]').getByRole('button', { name: 'Delete', exact: true }).click();
		await expect(host.getByRole('button', { name: 'Delete Theo' })).toHaveCount(0);
		await expect(host.getByText('Deleted Theo.')).toBeVisible();
		await frames(host, 'admin-undo', shot);
		await host.getByRole('button', { name: 'Undo' }).click();
		await expect(host.getByRole('button', { name: 'Delete Theo' })).toBeVisible();

		// Merge Dana into Theo: one account is left.
		await host.getByRole('button', { name: 'Merge Dana into someone' }).click();
		await frames(host, 'admin-merge', shot);
		await host.locator('[role="alertdialog"]').getByRole('button', { name: 'Merge', exact: true }).click();
		await expect(host.getByText('Merged Dana into Theo.')).toBeVisible();
		await expect(host.getByRole('button', { name: 'Delete Dana' })).toHaveCount(0);
		await host.reload();
		await expect(host.getByRole('button', { name: 'Delete Theo' })).toBeVisible();
		await expect(host.getByRole('button', { name: 'Delete Dana' })).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});
