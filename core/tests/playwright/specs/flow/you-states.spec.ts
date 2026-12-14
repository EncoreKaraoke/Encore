// G-29 You on an ENCORE_FIXTURES=1 build: the `?at=` states probe/you.spec.ts reaches through the real APIs, here the
// two it can't: no maker (`&maker=off`), and a login set (`&state=login`).
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const h = en.you.home;
const YOU = '[data-screen="G-29"]';

test('G-29-AT-05: at duet with maker=off, Room settings says Alex is the host · 1 locked and tags 1 to fix for the host only; login says Login set', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.goto('/you?at=duet&maker=off');
	const room = page.locator(`${YOU} [data-region="group-room"]`);
	await expect(room).toContainText(h.roomOtherHost('Alex', 1));
	// #5195: a guest isn't who sets the room up, so no "to fix" tag on their phone.
	await expect(room).not.toContainText(h.toFix(1));
	await page.goto('/you?at=duet&maker=off&host=me');
	await expect(room).toContainText(en.host.take.youTitle);
	await expect(room).toContainText(h.toFix(1));
	// The admin can fix the room too, host or not (the pair canHideForRoom uses).
	await page.goto('/you?at=duet&maker=off&state=me-admin');
	await expect(room).toContainText(h.roomOtherHost('Alex', 1));
	await expect(room).toContainText(h.toFix(1));
	await page.goto('/you?at=theo&state=login');
	const about = page.locator(`${YOU} [data-region="group-about"]`);
	await expect(about).toContainText(h.accountLogin);
	await expect(about).not.toContainText(h.accountKept);
});
