// C-01 Room settings on a real build, previewed (DL-BLD-58): the host card's three variants (AT-05), locked area rows
// that still open (AT-07), End the night and Show the night locked (AT-08), the split nav's "Ready for tonight" row, and Take host opening
// C-22 over the hub. The checklist is h04-checklist.spec; shortcut: the pre-party next step (AT-01) lands with H-03.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const CARD = '[data-region="host-card"]';
const HUB = '[data-region="room-hub-areas"]';
const row = (page: Page, name: string) => page.locator(HUB).getByRole('link', { name: new RegExp(`^${name}`) });

async function lock(alex: Page, locks: string[], all = false): Promise<void> {
	expect((await alex.request.post('/api/room/host')).status()).toBe(200);
	expect((await alex.request.put('/api/room/host/locks', { data: { locks, all } })).ok()).toBe(true);
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('C-01-AT-05: no host, then Alex the host with skip locked, then everything locked; the host sees a link', async ({
		world
	}) => {
		const ana = await world.openPhone('Ana');
		const alex = await world.openPhone('Alex');
		await ana.setViewportSize({ width: 390, height: 844 });
		await ana.goto('/room');
		await expect(ana.locator(CARD)).toContainText(en.room.hostCard.noneTitle);
		await expect(ana.locator(CARD).getByRole('button', { name: en.room.hostCard.take })).toBeVisible();

		await lock(alex, ['skip']);
		await expect(ana.locator(CARD)).toContainText('Alex is the host');
		await expect(ana.locator(CARD)).toContainText('Locked: skip. Everything else is open.');
		await expect(ana.locator(CARD).getByRole('button', { name: 'Ask Alex' })).toBeVisible();
		await ana.locator(CARD).getByRole('button', { name: 'Ask Alex' }).click();
		await expect(ana.getByText(/^Asked Alex\./)).toBeVisible();

		await lock(alex, [], true);
		await expect(ana.locator(CARD)).toContainText('Ready for tonight stays open');

		await alex.goto('/room');
		const me = alex.locator(CARD);
		await expect(me).toHaveAttribute('href', '/room/host');
		await expect(me).toHaveAccessibleName(/^You're the host/);
	});

	test('C-01-AT-07, AT-08: locked rows say Locked and still open; End the night locked opens C-24 with no entry', async ({
		world
	}) => {
		const ana = await world.openPhone('Bo');
		const alex = await world.openPhone('Alex');
		await lock(alex, ['skip', 'settings', 'night']);
		await ana.setViewportSize({ width: 390, height: 844 });
		await ana.goto('/room');
		const a = en.room.areas;
		for (const name of [a.turns, a.lyrics, a.behind, a.onScreen, a.sound]) {
			await expect(row(ana, name)).toContainText(en.room.shell.areaLocked);
		}
		await expect(row(ana, a.turns)).toHaveAttribute('href', '/room/turns');
		await expect(row(ana, a.people)).toContainText('here');
		await expect(row(ana, a.people)).not.toContainText(en.room.shell.areaLocked);

		const length = await ana.evaluate(() => history.length);
		await ana
			.locator(HUB)
			.getByRole('button', { name: new RegExp(`^${a.endNight}`) })
			.click();
		await expect(ana.locator('[data-region="locked"]')).toContainText('End the night is locked');
		expect(await ana.evaluate(() => history.length)).toBe(length);
	});

	// D-17 in Tonight's moments: before any song it waits and says why; behind the host's `night` lock it is C-24.
	// Its tap and T-11 are tv-tonight.spec.
	test('C-01: Show the night waits for the first song, and the night lock shows C-24', async ({ world }) => {
		const ana = await world.openPhone('Flo');
		const alex = await world.openPhone('Alex');
		await ana.setViewportSize({ width: 390, height: 844 });
		await ana.goto('/room');
		const a = en.room.areas;
		const show = ana.locator(HUB).getByRole('button', { name: new RegExp(`^${a.showNight}`) });
		await expect(show).toBeDisabled();
		await expect(show).toContainText(a.showNightEmpty);

		await lock(alex, ['night']);
		await ana
			.locator(HUB)
			.getByRole('button', { name: new RegExp(`^${a.showNight}`) })
			.click();
		await expect(ana.locator('[data-region="locked"]')).toContainText('Show the night is locked');
	});

	// The shell's offline fieldset (C-04 §3.1; the #2595 review): room actions wait, the area rows still open.
	test('C-01 offline: Take host and End the night are disabled; the area rows still navigate', async ({ world }) => {
		const page = await world.openPhone('Ed');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/room');
		const take = page.locator(CARD).getByRole('button', { name: en.room.hostCard.take });
		await expect(take).toBeEnabled();
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		await expect(take).toBeDisabled({ timeout: 6_000 });
		await expect(
			page.locator(HUB).getByRole('button', { name: new RegExp(`^${en.room.areas.endNight}`) })
		).toBeDisabled();
		await expect(row(page, en.room.areas.turns)).toHaveAttribute('href', '/room/turns');
		await page.context().setOffline(false);
		await expect(take).toBeEnabled({ timeout: 10_000 });
	});

	test('C-01: Take host opens C-22 over the hub, and Not now comes back to it', async ({ world }) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/you');
		await page.goto('/room');
		await page.locator(CARD).getByRole('button', { name: en.room.hostCard.take }).click();
		const sheet = page.getByRole('dialog', { name: en.host.take.title });
		await expect(sheet).toBeVisible();
		await page.goBack();
		await expect(sheet).toBeHidden();
		await expect(page).toHaveURL(/\/room$/);
		await expect(page.locator(CARD)).toBeVisible();
	});

	test('C-01 split: the nav’s Ready for tonight row is current and says Ready; the hub’s own list hides', async ({
		world
	}) => {
		const page = await world.openPhone('Di');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/room');
		const ready = page.getByRole('navigation', { name: en.room.shell.areasNav }).getByRole('link', {
			name: new RegExp(`^${en.room.areas.ready}`)
		});
		await expect(ready).toHaveAttribute('aria-current', 'page');
		await expect(ready).toContainText(/Ready$|to fix$/);
		// The hub's own area rows hide; Tonight's moments stay, the nav has no row for them (#2156).
		await expect(row(page, en.room.areas.turns)).toBeHidden();
		await expect(row(page, en.room.areas.featureCrate)).toBeVisible();
		await expect(page.locator(CARD)).toBeVisible();

		// The nav's Host row, after Tonight: with nobody the host it is Take host, opens C-22 over the page, and the
		// page stays.
		const hostRow = page.getByRole('navigation', { name: en.room.shell.areasNav }).getByRole('link', {
			name: new RegExp(`^${en.room.sheet.takeHost}`)
		});
		await expect(hostRow).not.toHaveAttribute('aria-current', 'page');
		await hostRow.click();
		await expect(page.getByRole('dialog', { name: en.host.take.title })).toBeVisible();
		await expect(page).toHaveURL(/\/room$/);
	});

	// The PR's frames: ROOM_SHOTS=<dir> writes them; any other run skips this.
	test('frames: no host, Alex with locks, you the host', async ({ world }) => {
		const dir = process.env.ROOM_SHOTS;
		test.skip(!dir, 'ROOM_SHOTS not set');
		const ana = await world.openPhone('Ana');
		const alex = await world.openPhone('Alex');
		const shoot = async (page: Page, name: string, sizes: [number, number][]) => {
			for (const [width, height] of sizes) {
				await page.setViewportSize({ width, height });
				await page.goto('/room');
				await expect(page.locator(CARD)).toBeVisible();
				await page.evaluate(() => scrollTo(0, 0));
				await page.waitForTimeout(300);
				await page.screenshot({ path: `${dir}/${name}-${width}.png` });
				if (width >= 1000) continue;
				await page
					.locator(HUB)
					.getByRole('button', { name: new RegExp(`^${en.room.areas.endNight}`) })
					.scrollIntoViewIfNeeded();
				await page.waitForTimeout(300);
				await page.screenshot({ path: `${dir}/${name}-${width}-end.png` });
			}
		};
		await shoot(ana, 'none', [
			[390, 844],
			[320, 640]
		]);
		await lock(alex, ['skip', 'settings']);
		await shoot(ana, 'other', [
			[390, 844],
			[1280, 800]
		]);
		await shoot(alex, 'me', [[390, 844]]);
	});

	test("The box: The box's admin opens the admin door over the hub, and over a Room settings page from the split list", async ({
		world
	}) => {
		const ana = await world.openPhone('Ana');
		const door = ana.locator('[data-region="admin-door"]');
		await ana.setViewportSize({ width: 390, height: 844 });
		await ana.goto('/room');
		await row(ana, en.you.help.adminLabel).click();
		await expect(door.getByRole('link', { name: en.you.help.openAdmin })).toBeVisible();
		await expect(ana).toHaveURL(/\/room$/);
		await ana.goBack();
		await expect(door).toHaveCount(0);

		await ana.setViewportSize({ width: 1280, height: 800 });
		await ana.goto('/room/turns');
		await ana.locator('[data-region="areas-box"]').getByRole('link', { name: en.you.help.adminLabel }).click();
		await expect(door.getByRole('link', { name: en.you.help.openAdmin })).toBeVisible();
		await expect(ana).toHaveURL(/\/room\/turns$/);
	});
});
