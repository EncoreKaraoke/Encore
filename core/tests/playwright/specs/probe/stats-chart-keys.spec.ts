// #1651: the per-day chart on /stats is ONE tab stop, on today, and the arrow keys, Home and End walk its days.
import { test, expect } from '../../world/fixtures';
import { readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

test('the per-day chart is one tab stop, and the arrows walk its days', async ({ world }) => {
	test.setTimeout(120_000);
	await startFakeWorker(world, { slowMs: 100 });
	const host = await world.openPhone('Ana');
	await world.becomeHost(host);
	await readySong(world, host, 'caroline');
	await singOnce(host, 'caroline');

	await host.setViewportSize({ width: 390, height: 844 });
	await host.goto('/stats');
	const cols = host.locator('.chart .col');
	await expect(cols.first()).toBeVisible();
	const n = await cols.count();
	expect(n).toBeGreaterThan(1);
	// Only today is in the tab order.
	await expect(host.locator('.chart .col[tabindex="0"]')).toHaveCount(1);
	await expect(cols.nth(n - 1)).toHaveAttribute('tabindex', '0');

	const focusedIndex = () =>
		host.evaluate(() => [...document.querySelectorAll('.chart .col')].indexOf(document.activeElement as Element));
	await cols.nth(n - 1).focus();
	await host.keyboard.press('ArrowLeft');
	expect(await focusedIndex()).toBe(n - 2);
	await host.keyboard.press('Home');
	expect(await focusedIndex()).toBe(0);
	await host.keyboard.press('ArrowLeft');
	expect(await focusedIndex()).toBe(0);
	await host.keyboard.press('End');
	expect(await focusedIndex()).toBe(n - 1);

	// The stop follows the day last focused, and one Tab leaves the chart.
	await host.keyboard.press('Home');
	await expect(cols.first()).toHaveAttribute('tabindex', '0');
	await expect(host.locator('.chart .col[tabindex="0"]')).toHaveCount(1);
	await host.keyboard.press('Tab');
	expect(await focusedIndex()).toBe(-1);
});
