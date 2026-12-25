// ENC-NGNOW-006 and ENC-NGBE-009 (NEW-01) on the real core: Now's cheers row and the Cheers picker. A fan's tap sends
// one `react` that reaches the TV (AT-NOW-13), and an emoji from the picker comes back to Now with "Sent" and leads the
// fan's row (AT-BE-10), from the server's own `me.recentCheers`.
import { test, expect } from '../../world/fixtures';
import { stage } from '../../world/reactions';
import { toastSaying } from '../../world/toast';
import { TAP } from '../gate/measured-design-register';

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

		// AT-NOW-13: one tap, "Sent", and the TV hears it.
		await row.getByRole('button', { name: /^Love for / }).click();
		await expect(toastSaying(fan, 'Sent: Love')).toBeVisible();
		await expect.poll(() => told.size, { message: 'Love never reached the TV' }).toBe(1);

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
