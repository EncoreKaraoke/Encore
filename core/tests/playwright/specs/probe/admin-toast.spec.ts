// Admin's toasts are the design's toast (02 C9, C-TST-02): the shell's EncToaster mounts sonner unstyled, so a page
// that calls sonner's own `toast()` gets bare text and a browser button. Every admin page goes through the enc toast
// API, and on the laptop the toast sits past the left nav; this checks both on a real build, laptop and phone.
import { test, expect } from '../../world/fixtures';
import { t } from '$lib/copy/en-admin';
import { t as shared } from '$lib/copy';
import { splitDots } from '$lib/copy/sep';

const r = t.admin.rules;

for (const [name, viewport] of [
	['w1280', { width: 1280, height: 800 }],
	['p390', { width: 390, height: 844 }]
] as const)
	test(`admin's toast is the enc toast @${name}`, async ({ world, browser }) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL, viewport })).newPage();
		await world.becomeHost(page);
		await page.goto('/admin/rules');
		// A plain save toasts nothing: the row's own Saved says it.
		const per = page.getByRole('group', { name: r.picking.label });
		await per.getByRole('button', { name: r.fewer }).click();
		await expect(
			page.locator('.setr', { has: per }).getByRole('status').filter({ hasText: shared.state.saved })
		).toBeVisible();
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
		// A save that adds to it, the phone cap's number, is the enc toast.
		await page.getByRole('group', { name: r.rooms.label }).getByRole('button', { name: r.more }).click();
		// The toast's line is a DotLine (DL-BLD-78, #4111): each item its own box and each dot a `::before` with empty
		// alt text, so the text has no dot between the items: match them one by one.
		const items = splitDots(r.toast.cap(21));
		const shown = page.locator('[data-sonner-toast]').filter({ hasText: items.at(-1)! });
		await expect(shown).toBeVisible();
		await expect(shown.locator('.enc-toast')).toHaveCount(1);
		await expect(shown.locator('.dl .it')).toHaveText(items);
		if (name !== 'w1280') return;
		// The laptop's toast sits in the page column, clear of the left nav (S-05 §3's "past the rail").
		const nav = await page.locator('[data-region="admin-shell"] .side').boundingBox();
		const box = await shown.locator('.enc-toast').boundingBox();
		expect(box!.x).toBeGreaterThanOrEqual(nav!.x + nav!.width);
	});
