// ENC-NGSET-003 Room settings on a real build (settings.md §1 room-settings, -first, -end, -guest, -asked): the host's
// page and its order (AT-SET-08), the first night's fix dots and no Ready for tonight card (AT-SET-09), End the night
// confirmed in its row (AT-SET-10), a guest's page (AT-SET-11), Take host asked in the host row (AT-SET-12, self-ruled:
// no count, no takeover, #6162), and Profile with no door to it (AT-SET-13). The Room tab's ⚙ is the door.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const PAGE = '[data-region="room-settings"]';
const GROUP = '[data-region="room-group"]';
const h = en.room.hub;

/** The room group's row labels, in order. */
const groupRows = (page: Page) =>
	page.locator(`${GROUP} a`).evaluateAll((as) => as.map((a) => a.querySelector('b')?.textContent?.trim() ?? ''));

async function lock(alex: Page, locks: string[]): Promise<void> {
	expect((await alex.request.post('/api/room/host')).status()).toBe(200);
	expect((await alex.request.put('/api/room/host/locks', { data: { locks, all: false } })).ok()).toBe(true);
}

async function viaGear(page: Page): Promise<void> {
	await page.goto('/');
	// The phone's ⚙ is in the Room tab's hero (ENC-NGRM-001), the canvas's in the pin.
	await page
		.locator('[data-region="room-hero"], [data-region="discover-pin"]')
		.getByRole('link', { name: h.title })
		.click();
	await expect(page).toHaveURL(/\/room$/);
	await expect(page.locator(PAGE)).toBeVisible();
}

test('AT-SET-08: the host’s ⚙ Room opens the code row, Tonight, then the room group, and no This box row', async ({
	world
}) => {
	const maya = await world.openPhone('Maya');
	await maya.setViewportSize({ width: 390, height: 844 });
	await lock(maya, ['skip', 'line']);
	await viaGear(maya);
	const page = maya.locator(PAGE);
	await expect(page.locator('[data-region="room-code"]')).toContainText(/\S/);
	await expect(page.getByRole('button', { name: h.share })).toBeVisible();
	await expect(page.getByRole('switch', { name: en.room.phases.lastCall })).toBeVisible();
	await expect(page.getByRole('switch', { name: en.host.ctl.allLabel })).toBeVisible();
	const songs = page.getByRole('group', { name: en.room.turns.limit.label });
	await expect(songs).toContainText('10');
	await expect(page.getByText(en.room.turns.limit.hint)).toBeVisible();
	await expect(page.getByRole('button', { name: en.host.control.night.label })).toBeVisible();
	expect(await groupRows(maya)).toEqual([
		h.tvSound,
		en.host.control.screens.label,
		en.host.control.crates.label,
		en.line.everyone,
		h.who,
		en.room.turns.title
	]);
	await expect(maya.locator(GROUP).getByRole('link', { name: new RegExp(`^${h.who}`) })).toContainText('2 locked');
	await expect(page.getByText(en.you.help.adminLabel)).toHaveCount(0);
	// Nothing listed twice: Songs in queue left Turns.
	await maya.goto('/room/turns');
	await expect(maya.getByRole('group', { name: en.room.turns.limit.label })).toHaveCount(0);
});

test('AT-SET-09: a first night reads None yet and Pick some with fix dots, a crate clears its dot, no Ready card', async ({
	world
}) => {
	const maya = await world.openPhone('Maya');
	await maya.goto('/room');
	const crates = maya.locator(GROUP).getByRole('link', { name: new RegExp(`^${en.host.control.crates.label}`) });
	const screens = maya.locator(GROUP).getByRole('link', { name: new RegExp(`^${en.host.control.screens.label}`) });
	await expect(screens).toContainText(en.confirm.inRow.noneYet);
	await expect(screens.locator('[data-fix]')).toHaveCount(1);
	await expect(crates).toContainText(h.pickSome);
	await expect(crates.locator('[data-fix]')).toHaveCount(1);
	await expect(maya.getByText(en.room.checks.heading)).toHaveCount(0);

	expect((await maya.request.post('/api/room/crates', { data: { name: 'Belters' } })).ok()).toBe(true);
	await expect(crates).toContainText('1');
	await expect(crates.locator('[data-fix]')).toHaveCount(0);
});

test('AT-SET-10: End the night asks in its row; Keep going leaves it running, End ends it for the room', async ({
	world
}) => {
	const maya = await world.openPhone('Maya');
	const sam = await world.openPhone('Sam');
	await maya.goto('/room');
	const endRow = maya.locator(PAGE).getByRole('button', { name: en.host.control.night.label });
	await endRow.click();
	const ask = maya.locator('[data-confirm-row="open"]');
	await expect(ask).toContainText(en.confirm.endNight.title);
	await expect(ask.getByRole('button', { name: en.turn.singing.keepGoing })).toBeFocused();
	await expect(maya.getByRole('dialog')).toHaveCount(0);
	await ask.getByRole('button', { name: en.turn.singing.keepGoing }).click();
	await expect(ask).toHaveCount(0);
	await expect(maya).toHaveURL(/\/room$/);

	await endRow.click();
	await maya.locator('[data-confirm-row="open"]').getByRole('button', { name: en.confirm.inRow.endAct }).click();
	await expect(maya).toHaveURL(/\/ended/);
	await expect(sam).toHaveURL(/\/ended/);
});

test('AT-SET-11, AT-SET-12: a guest sees the host row on top and no host rows; Take host asks in the row, Cancel', async ({
	world
}) => {
	const maya = await world.openPhone('Maya');
	const jo = await world.openPhone('Jo');
	await lock(maya, ['skip', 'line']);
	await viaGear(jo);
	const page = jo.locator(PAGE);
	const hostRow = page.locator('[data-pending-row]').first();
	await expect(hostRow).toContainText(en.room.sheet.otherHost('Maya'));
	await expect(hostRow).toContainText('2 locked');
	for (const gone of [en.room.phases.lastCall, en.host.ctl.allLabel])
		await expect(page.getByRole('switch', { name: gone })).toHaveCount(0);
	await expect(page.getByRole('group', { name: en.room.turns.limit.label })).toHaveCount(0);
	await expect(page.getByRole('button', { name: en.host.control.night.label })).toHaveCount(0);
	expect(await groupRows(jo)).not.toContain(h.who);

	const asked = jo.waitForRequest((r) => r.url().endsWith('/api/room/host/ask') && r.method() === 'POST');
	await hostRow.getByRole('button', { name: en.host.take.yes }).click();
	await asked;
	await expect(hostRow).toContainText(en.confirm.inRow.asked('Maya'));
	await hostRow.getByRole('button', { name: en.state.cancel }).click();
	await expect(hostRow).toContainText(en.room.sheet.otherHost('Maya'));
});

test('AT-SET-13: Profile has no host tools and no door to Room settings', async ({ world }) => {
	const maya = await world.openPhone('Maya');
	await lock(maya, []);
	await maya.goto('/profile');
	await expect(maya.getByRole('link', { name: new RegExp(`^${h.title}`) })).toHaveCount(0);
	await expect(maya.locator('a[href="/room"]')).toHaveCount(0);
	await expect(maya.getByRole('switch', { name: en.room.phases.lastCall })).toHaveCount(0);
	await expect(maya.getByRole('switch', { name: en.host.ctl.allLabel })).toHaveCount(0);
});
