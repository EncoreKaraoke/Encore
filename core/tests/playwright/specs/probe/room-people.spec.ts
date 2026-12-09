// ENC-ROOM-410 (C-10): People at /room/people on a real build, previewed (DL-BLD-58), in a real room of real phones.
// `ENCORE_AWAY_AFTER_MS` shortens D-20's away delay so a closed phone reads away within the test.
// shortcut: AT-02's quality sweep and AT-04's parity land with the fixture-backed probes. AT-03's removal and Forward
// are C-11's (room-person.spec.ts).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const PAGE = '[data-screen="C-10"]';
const here = (p: Page) => p.locator(`${PAGE} [data-region="people-here"]`);
const away = (p: Page) => p.locator(`${PAGE} [data-region="people-away"]`);
const rowOf = (p: Page, name: string) => p.locator(`${PAGE} [data-person]`).filter({ hasText: name });

async function openPeople(p: Page, n: number): Promise<void> {
	await p.goto('/room/people');
	await expect(p.getByRole('heading', { level: 1, name: 'People', exact: true })).toBeVisible();
	await expect(here(p).getByRole('heading', { name: `Here (${n})` })).toBeVisible({ timeout: 10_000 });
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_AWAY_AFTER_MS: '1500' } });

	test('C-10-AT-05, AT-08: you first as "Sam (you)"; a phone that goes quiet moves to Away, and only its row moves', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Ana');
		const jo = await world.openPhone('Jo');
		await openPeople(sam, 3);
		const rows = here(sam).locator('[data-person]');
		await expect(rows.first()).toContainText('Sam (you)');
		await expect(rows.first()).toContainText('You · 0 songs');
		await expect(rows.nth(1)).toContainText('Ana');
		await expect(rows.nth(1)).toContainText(/Since \d\d:\d\d\s· 0 songs/);
		await expect(away(sam)).toHaveCount(0);

		// Mark Ana's row node: it must be the same node after Jo moves (keyed rows, AR-13).
		await rowOf(sam, 'Ana').evaluate((el) => ((el as HTMLElement & { mark?: number }).mark = 1));
		await jo.context().close();
		await expect(away(sam).getByRole('heading', { name: 'Away (1)' })).toBeVisible({ timeout: 10_000 });
		await expect(away(sam)).toContainText('Phone quiet 0 min · 0 songs');
		await expect(away(sam).locator('.chip')).not.toHaveClass(/\baway\b/); // the group says it; no second "Away" (#2839)
		await expect(away(sam).locator('.away-word')).toHaveCount(0);
		await expect(away(sam).locator('.fn')).toHaveCount(0);
		await expect(here(sam).getByRole('heading', { name: 'Here (2)' })).toBeVisible();
		expect(await rowOf(sam, 'Ana').evaluate((el) => (el as HTMLElement & { mark?: number }).mark)).toBe(1);
	});

	test('C-10-AT-06: alone, "Only you so far" with Show the join code', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openPeople(sam, 1);
		const empty = sam.locator(`${PAGE} [data-region="people-empty"]`);
		await expect(empty).toContainText('Only you so far');
		await expect(empty.locator('p')).toHaveCount(0);
		// C-09's sheet over this page; Done is Back to it.
		const code = empty.getByRole('button', { name: 'Show the join code' });
		const sheet = sam.locator('[data-screen="C-09"]');
		await expect(async () => {
			await code.click();
			await expect(sheet).toBeVisible({ timeout: 1_000 });
		}).toPass({ timeout: 15_000 });
		await expect(sam).toHaveURL(/\/room\/screens\/add$/);
		await sheet.getByRole('button', { name: 'Done' }).click();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await expect(sheet).toBeHidden();
	});

	test('C-10-AT-07: as host your chip says HOST and there is no intro (less text); locked, the plate and rows stay links', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const alex = await world.openPhone('Alex');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		await openPeople(sam, 2);
		await expect(sam.locator(PAGE)).not.toContainText('Everyone in the room tonight');
		await expect(rowOf(sam, 'Sam (you)')).toContainText('Host');

		expect((await sam.request.put('/api/room/host/locks', { data: { locks: ['people'], all: false } })).ok()).toBe(
			true
		);
		await openPeople(alex, 2);
		await expect(alex.locator(`${PAGE} [data-region="lock-plate"]`)).toContainText('Sam is the host');
		await expect(rowOf(alex, 'Sam')).toContainText('Host');
		await expect(alex.locator(`${PAGE} [data-person] a`)).toHaveCount(2);
		await expect(alex.locator(`${PAGE} [data-person] a`).first()).toHaveAttribute('href', /\/room\/people\/.+/);
	});

	test('C-10-AT-03, AT-09: Tab visits the rows in order; Enter opens /room/people/{id}; Back returns', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Ana');
		await world.openPhone('Priya');
		await openPeople(sam, 3);
		const links = here(sam).locator('[data-person] a');
		await links.first().focus();
		await sam.keyboard.press('Tab');
		await expect(links.nth(1)).toBeFocused();
		await sam.keyboard.press('Tab');
		await expect(links.nth(2)).toBeFocused();
		const id = await rowOf(sam, 'Priya').getAttribute('data-person');
		await expect(links.nth(2)).toContainText('Priya');
		await sam.keyboard.press('Enter');
		await expect(sam).toHaveURL(new RegExp(`/room/people/${id}$`));
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await expect(here(sam).getByRole('heading', { name: 'Here (3)' })).toBeVisible();
		await expect(rowOf(sam, 'Priya').locator('a')).toBeFocused();
	});

	test('C-10-AT-01, AT-10: at 320 with 130 % text you are in view; a long name wraps with no sideways scroll', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Anne-Marie Kowalczyk');
		await sam.setViewportSize({ width: 320, height: 640 });
		await openPeople(sam, 2);
		await sam.evaluate(() => (document.documentElement.style.fontSize = '130%'));
		await expect(rowOf(sam, 'Sam (you)')).toBeInViewport();
		await expect(rowOf(sam, 'Anne-Marie')).toBeVisible();
		expect(await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		// #4235: the chip wraps the whole name and stays clear of the chevron (it ran under it), never cut to "…".
		const row = rowOf(sam, 'Anne-Marie');
		const chip = (await row.locator('.chip').boundingBox())!;
		const chev = (await row.locator('.end').boundingBox())!;
		expect(chip.x + chip.width).toBeLessThanOrEqual(chev.x);
		expect(await row.locator('.chip .name').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
	});

	// The PR's frames: PEOPLE_SHOTS=<dir> writes them; any other run skips this.
	test('frames: C-10 at 390 and 320', async ({ world }) => {
		const dir = process.env.PEOPLE_SHOTS;
		test.skip(!dir, 'PEOPLE_SHOTS unset');
		const sam = await world.openPhone('Sam');
		for (const n of ['Ana', 'Priya', 'Jo']) await world.openPhone(n);
		const ruth = await world.openPhone('Ruth');
		await ruth.context().close();
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openPeople(sam, 4);
			await expect(away(sam)).toBeVisible({ timeout: 10_000 });
			await sam.waitForTimeout(400);
			await sam.screenshot({ path: `${dir}/c10-${width}.png` });
		}
	});
});
