// ENC-NGW-009 (wide.md Room view, r6 `spot-room`): on the canvas the top band's Room opens Room in the centre column:
// the code, "<room> · N here", the join QR and Share link, who's here (People merges in, a row opens the person), then
// Room settings (AT-W-26). There is no People rail, and the phone's Room sheet does not open.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const VIEW = '[data-region="room-view"]';

async function room(world: World, w: number, h: number): Promise<Page> {
	const sam = await world.openPhone('Sam');
	await world.openPhone('Zed');
	await sam.emulateMedia({ reducedMotion: 'reduce' });
	await sam.setViewportSize({ width: w, height: h });
	await sam.goto('/');
	await sam.locator('[data-region="top-band"] .room').click();
	await expect(sam).toHaveURL(/\/room\/here$/);
	await expect(sam.locator(VIEW)).toBeVisible();
	return sam;
}

test('AT-W-26: Room in the centre: the code, who is here, the QR, Share link, the people and Room settings', async ({
	world
}) => {
	test.setTimeout(120_000);
	const sam = await room(world, 1180, 820);
	const v = sam.locator(VIEW);
	// A centre page: its Back and "Room" lead the column, the top band gives way.
	await expect(sam.locator('[data-centre-page]')).toBeVisible();
	await expect(sam.locator('[data-region="push-page"] h1')).toHaveText(en.room.sheet.title);
	await expect(sam.locator('[data-region="top-band"]')).toHaveCount(0);
	await expect(v.locator('[data-room-code]')).not.toBeEmpty();
	// No name set, so the room is "Room": "Room · 2 here".
	await expect(v.locator('.here')).toHaveText(en.wide.room.here(en.room.sheet.title, 2));
	await expect(v.getByRole('img', { name: /^QR code/ })).toBeVisible();
	await expect(v.getByRole('button', { name: en.wide.room.share })).toBeVisible();
	const people = v.locator('[data-region="room-people"] [data-person]');
	await expect(people).toHaveCount(2);
	await expect(people.first()).toContainText(en.room.people.you('Sam'));
	await expect(sam.locator('[data-room-sheet]')).toHaveCount(0);
	// A person opens their page; Back is Room; Room settings is the hub.
	await people.filter({ hasText: 'Zed' }).getByRole('link').click();
	await expect(sam).toHaveURL(/\/room\/people\/[^/]+$/);
	await sam.goBack();
	await expect(sam.locator(VIEW)).toBeVisible();
	await v.getByRole('link', { name: new RegExp(`^${en.room.hub.title}`) }).click();
	await expect(sam).toHaveURL(/\/room$/);
});

// Committed baselines, checked against r6's `spot-room` shots (1180 × 820 and 820 × 1180) in the PR that adds them.
for (const [w, h] of [
	[1180, 820],
	[820, 1180]
] as const)
	test(`AT-W-26: Room in the centre at ${w} × ${h}`, async ({ world }) => {
		test.setTimeout(120_000);
		const sam = await room(world, w, h);
		const v = sam.locator(VIEW);
		await expect(v.locator('[data-region="room-people"] [data-person]')).toHaveCount(2);
		// The code and its QR are the room's own, new each run: the code is shot as r6's, the QR masked.
		await v.locator('[data-room-code]').evaluate((el) => (el.textContent = 'KTV 4821'));
		await expect(sam).toHaveScreenshot(`wide-room-${w}.png`, {
			animations: 'disabled',
			mask: [v.locator('.plate')]
		});
	});
