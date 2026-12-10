// ENC-TVF-009 on the gallery (SHARED §6.1, TVS-16..18): room-action notices in a screen's bottom row at 960 × 540. The
// actor's chip inside the sentence, `{b}` as a plain name, the host lead and second line, one notice at a time with
// "+n more", skip as a band and never a notice, each leaving at its own expiresAt, and the base tier's budget.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { paintGuards, tvBudget } from '../playwright/world/tv';
import { t } from '$lib/copy/en-tv';

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(
		await context.newPage(),
		'/components/enc/frame?frame=tv&section=TV-notices',
		'[data-case="queue"]'
	);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page): Promise<void> {
	await page.setViewportSize({ width: 960, height: 540 });
	const q = frameQuery({ frame: 'tv', text: 100, phase: 'peak', reduceMotion: true, section: 'TV-notices' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('[data-case="queue"]').waitFor();
}
const row = (page: Page, id: string) => page.locator(`[data-case="${id}"] [data-region="notice"]`);

test('TVS-18: the actor is a chip inside the sentence; {b} is a plain name; release leads with the host icon and names them below', async ({
	page
}) => {
	await open(page);
	const join = row(page, 'join');
	await expect(join.locator('.chip .name')).toHaveText('Alex');
	await expect(join).toContainText(t.tv.notice.join({ by: '' }));

	const line = row(page, 'line');
	await expect(line.locator('.chip .name')).toHaveText('Alex');
	await expect(line.locator('bdi:not(.name)')).toHaveText('Jo');
	await expect(line).toContainText(`took Jo's song out`);

	const release = row(page, 'release');
	await expect(release.locator('.line')).toHaveText(t.tv.notice.release());
	await expect(release.locator('.line .chip')).toHaveCount(0);
	await expect(release.locator('svg.lead')).toHaveCount(1);
	await expect(release.locator('.sub .chip .name')).toHaveText('Theo');
	await expect(release.locator('.sub')).toContainText(' stopped being host');
});

test('TVS-17: one notice at a time with "+n more"; skip is a band, so its row shows its own content', async ({
	page
}) => {
	await open(page);
	const two = row(page, 'two');
	await expect(two.locator('[data-notice]')).toHaveCount(1);
	await expect(two.locator('[data-notice]')).toHaveAttribute('data-notice', 'a');
	await expect(two.locator('.more')).toHaveText(t.tv.t02.more(1));
	await expect(row(page, 'band-only')).toHaveCount(0);
	await expect(page.locator('[data-case="band-only"] .own')).toHaveText(t.tv.here.label(3));
});

test('TVS-16: each notice leaves at its own expiresAt; the older then shows alone; then the row is its own again', async ({
	page
}) => {
	await page.clock.install();
	await open(page);
	const queue = row(page, 'queue');
	await expect(queue.locator('[data-notice]')).toHaveAttribute('data-notice', 'q2');
	await expect(queue.locator('.more')).toHaveText(t.tv.t02.more(1));
	await page.clock.fastForward(2 * 60_000 - 1_000);
	await expect(queue.locator('[data-notice]'), 'still up a second before it ends').toHaveAttribute('data-notice', 'q2');
	await page.clock.fastForward(1_000);
	await expect(queue.locator('[data-notice]')).toHaveAttribute('data-notice', 'q1');
	await expect(queue.locator('.more')).toHaveCount(0);
	await page.clock.fastForward(2 * 60_000);
	await expect(queue).toHaveCount(0);
	await expect(page.locator('[data-case="queue"] .own')).toHaveText(t.tv.here.label(3));
});

test("T-06 (#5110): the band's four kinds, each by a person's chip or name and by no one", async ({ page }) => {
	await open(page);
	const band = (id: string) => page.locator(`[data-case="${id}"] [data-region="band"]`);
	await expect(band('band-paused')).toHaveAttribute('data-band', 'paused');
	await expect(band('band-paused')).toContainText('Paused by');
	await expect(band('band-paused').locator('.chip .name')).toHaveText('Theo');
	await expect(band('band-paused-anon').locator('.say')).toHaveText(t.tv.band.paused().join(''));
	await expect(band('band-failed').locator('.say')).toHaveText(t.tv.band.failed('Theo'));
	await expect(band('band-failed').locator('bdi.nm')).toHaveText('Theo');
	await expect(band('band-failed-anon').locator('.say')).toHaveText(t.tv.band.failed());
	await expect(band('band-skipped').locator('.chip .name')).toHaveText('Alex');
	await expect(band('band-skipped')).toContainText(' skipped the song');
	await expect(band('band-back').locator('.say')).toHaveText(t.tv.band.back);
});

test('the base tier: paint guards and budget (DOM < 800, ≤ 4 promoted layers)', async ({ page }) => {
	await open(page);
	expect(await paintGuards(page)).toEqual([]);
	expect(await tvBudget(page)).toEqual([]);
});
// The throttled traces at both CPU rates are `specs/tv-perf/notices.perf.ts`: that project runs one worker, since they
// time things.
