// ENC-NGNOW-006 and ENC-NGBE-009 (NEW-01) on the real core: Now's cheers row and the Cheers picker. A fan's tap sends
// one `react` that reaches the TV (AT-NOW-13), and an emoji from the picker comes back to Now with "Sent" and leads the
// fan's row (AT-BE-10), from the server's own `me.recentCheers`. ENC-NGBE-012 (NEW-08): a press held streams them.
import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { stage } from '../../world/reactions';
import { toastSaying } from '../../world/toast';
import { TAP } from '../gate/measured-design-register';
import { en } from '$lib/copy/en';

const ROW = '[data-region="cheers-row"]';

test('AT-NOW-13 and AT-BE-10: Love from the row reaches the TV; 🎉 from the picker returns to Now and leads the row', async ({
	world
}) => {
	// Fan 2 has no turn: Fan 1's is next, and your next turn leads Now (ENC-NGNOW-004), with no cheers row.
	const { worker, fans, told } = await stage(world, 2);
	try {
		const fan = fans[1];
		await fan.setViewportSize({ width: 390, height: 844 });
		await fan.goto('/now');
		const row = fan.locator(ROW);
		await expect(row).toBeVisible({ timeout: 15_000 });
		// Before a first cheer: the built-ins, then ⋯.
		await expect(row.getByRole('button')).toHaveText(['Clap', 'Love', 'On fire', 'Star', '']);
		for (const width of [390, 320]) {
			await fan.setViewportSize({ width, height: 844 });
			for (const key of await row.getByRole('button').all()) {
				const side = await key.evaluate((e) =>
					Math.min((e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight)
				);
				expect(side, `${width}px: a cheer key under the tap floor`).toBeGreaterThanOrEqual(TAP);
			}
		}

		// AT-NOW-13: one tap, and the TV hears it. NEW-08 (cheers.md §9): a built-in cheer no longer toasts "Sent".
		await row.getByRole('button', { name: /^Love for / }).click();
		await expect.poll(() => told.size, { message: 'Love never reached the TV' }).toBe(1);
		await expect(toastSaying(fan, 'Sent: Love')).toHaveCount(0);

		// AT-BE-10: ⋯, then 🎉: back on Now with "Sent", and 🎉 first in the row.
		await row.getByRole('button', { name: 'More cheers' }).click();
		const picker = fan.locator('[data-region="cheers-picker"]');
		await expect(picker.getByRole('heading', { name: 'Cheers' })).toBeVisible();
		await expect(picker.getByText('Stickers · coming later')).toBeVisible();
		await picker.getByRole('button', { name: 'Send 🎉' }).click();
		await expect(fan.locator('[data-region="now-page"]')).toBeVisible();
		await expect(toastSaying(fan, 'Sent: 🎉')).toBeVisible();
		await expect(row.getByRole('button').first()).toHaveAttribute('data-cheer', '🎉');
		await expect(row.getByRole('button').nth(1)).toHaveAttribute('data-cheer', 'love');
		await expect.poll(() => told.size, { message: '🎉 never reached the TV' }).toBe(2);
	} finally {
		await worker.stop();
	}
});

/** Every `react` op this page's party socket sends, as it leaves. */
function reactsOf(page: Page): { n?: number }[] {
	const sent: { n?: number }[] = [];
	page.on('websocket', (ws) => {
		if (!ws.url().includes('role=phone')) return;
		ws.on('framesent', (f) => {
			const m = JSON.parse(String(f.payload)) as { t?: string; op?: { op?: string; n?: number } };
			if (m.t === 'cmd' && m.op?.op === 'react') sent.push(m.op);
		});
	});
	return sent;
}

/** Holds the pointer on `button` for `ms`. */
async function hold(page: Page, button: Locator, ms: number): Promise<void> {
	const box = (await button.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.waitForTimeout(ms);
	await page.mouse.up();
}

test('AT-CH-04, AT-CH-06: Clap held 3 s on Now streams about 24 cheers in at most 12 ops, "×24", lit from ×10', async ({
	world
}) => {
	// Fans 2 and 3 have no turn: Fan 1's next turn leads Now (ENC-NGNOW-004), with no cheers row.
	const { worker, fans } = await stage(world, 3);
	try {
		const fan = fans[1];
		const sent = reactsOf(fan);
		await fan.setViewportSize({ width: 390, height: 844 });
		await fan.goto('/now');
		const clap = fan.locator(ROW).getByRole('button', { name: /^Clap for / });
		await expect(clap).toBeVisible({ timeout: 15_000 });
		await hold(fan, clap, 3_000);
		const total = () => sent.reduce((a, o) => a + (o.n ?? 1), 0);
		await expect.poll(total).toBeGreaterThanOrEqual(23);
		expect(total()).toBeLessThanOrEqual(25);
		expect(sent.length).toBeLessThanOrEqual(12);
		await expect(clap).toHaveAttribute('data-combo', /hot|max/);
		await expect(clap.locator('[data-combo-badge]')).toHaveText(`×${total()}`);
		// #6285: the name holds still through the combo; the count is said politely at ×10 and ×25 only.
		await expect(clap).toHaveAccessibleName(/^Clap for [^,]+$/);
		await expect(clap.locator('[data-combo-said]')).toHaveText(en.cheer.combo(total() >= 25 ? 25 : 10));
		await expect(toastSaying(fan, 'Sent: Clap')).toHaveCount(0);
		// AT-CH-06: 1.5 s on, the badge clears.
		await expect(clap.locator('[data-combo-badge]')).toHaveCount(0, { timeout: 3_000 });

		// The wide band's Clap streams the same, on a second fan's canvas (the first one's Now stays open).
		const wide = fans[2];
		const wideSent = reactsOf(wide);
		await wide.setViewportSize({ width: 1180, height: 820 });
		await wide.goto('/');
		const band = wide.locator('[data-region="band"]').getByRole('button', { name: /^Clap for / });
		await expect(band).toBeVisible({ timeout: 15_000 });
		await hold(wide, band, 1_500);
		await expect(band.locator('[data-combo-badge]')).toHaveText(/^×1[1-3]$/);
		await expect(band).toHaveAttribute('data-combo', 'hot');
		// #6285: the pressed Clap says ×10 (that no second Clap says it too is C1c's, in the component suite).
		await expect(band.locator('[data-combo-said]')).toHaveText(en.cheer.combo(10));
		await expect.poll(() => wideSent.length).toBeGreaterThan(0);
		expect(wideSent.length).toBeLessThanOrEqual(6);
	} finally {
		await worker.stop();
	}
});
