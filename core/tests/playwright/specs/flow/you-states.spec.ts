// G-29 You on an ENCORE_FIXTURES=1 build: the `?at=` states probe/you.spec.ts reaches through the real APIs, here the
// two it can't: no maker (`&maker=off`), and a login set (`&state=login`).
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const h = en.you.home;
const YOU = '[data-screen="G-29"]';

test('G-29-AT-05, AT-SET-13: at duet with maker=off, You has no Room settings row, host or not; login says Login set', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	// From 64em, where About you keeps its Account row (under it Account is Profile's, ENC-NGYOU-001).
	await page.setViewportSize({ width: 1280, height: 800 });
	// ENC-NGSET-003: the Room tab's ⚙ is Room settings' one door, so no host line or "to fix" tag here for anyone.
	for (const q of ['', '&host=me', '&state=me-admin']) {
		await page.goto(`/you?at=duet&maker=off${q}`);
		await expect(page.locator(`${YOU} [data-region="group-about"]`)).toBeVisible();
		await expect(page.locator(`${YOU} [data-region="group-room"]`)).toHaveCount(0);
		await expect(page.locator(`${YOU} a[href="/room"]`)).toHaveCount(0);
	}
	await page.goto('/you?at=theo&state=login');
	const about = page.locator(`${YOU} [data-region="group-about"]`);
	await expect(about).toContainText(h.accountLogin);
	await expect(about).not.toContainText(h.accountKept);
});
