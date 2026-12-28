// ENC-NGNOW-007 (now.md now-b-sing, now-report; #5909) on an ENCORE_FIXTURES=1 build: `?at=theo&state=singing` puts
// Sam's song on stage. While Sam sings, Now has Report a problem, which pushes the report page (not the sheet); Send
// posts the report and Now returns (AT-NOW-14). The post is answered here, as the fixture's song isn't the library's.
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';
import { toastSaying } from '../../world/toast';

const NOW = '[data-region="now-page"]';
const REPORT = '[data-region="report-page"]';

test('AT-NOW-14: singing, Report a problem on Now pushes the report page; Send posts it and Now returns', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	const posted: string[] = [];
	await page.route('**/api/songs/*/lyrics-report', async (route) => {
		posted.push(route.request().method());
		await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
	});
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/now?at=theo&state=singing');
	const report = page.locator(NOW).getByRole('button', { name: en.song.page.report });
	await expect(report).toBeVisible({ timeout: 15_000 });
	await report.click();
	await expect(page).toHaveURL(/\/song\/[^/]+\/report\?from=now$/);
	await expect(page.locator(REPORT)).toBeVisible();
	await expect(page.locator('[data-region="report-sheet"]')).toHaveCount(0);
	await page.locator(REPORT).getByRole('radio').first().click();
	await page.locator(REPORT).getByRole('button', { name: en.song.report.send }).click();
	await expect.poll(() => posted).toEqual(['POST']);
	await expect(page).toHaveURL(/\/now(\?|$)/);
	await expect(page.locator(NOW)).toBeVisible();
	await expect(toastSaying(page, en.song.report.sentLead)).toBeVisible();
});

test('AT-NOW-14: Report a problem is only for your own song on stage', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/now?at=duet');
	await expect(page.locator(NOW)).toBeVisible({ timeout: 15_000 });
	await expect(page.locator(NOW).getByRole('button', { name: en.song.page.report })).toHaveCount(0);
});
