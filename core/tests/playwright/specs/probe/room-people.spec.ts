// ENC-ROOM-410 (C-10) and ENC-NGSET-007 Everyone (settings-people): /room/people on a real build, in a real room of
// real phones. One list: the host, you, then by when each joined, anyone away last; each row's second line is Host,
// Away N min or N in line. `ENCORE_AWAY_AFTER_MS` shortens D-20's away delay so a closed phone reads away within the
// test. shortcut: AT-02's quality sweep and AT-04's parity land with the fixture-backed probes. AT-03's removal and
// Forward are C-11's (room-person.spec.ts).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';

const PAGE = '[data-screen="C-10"]';
const rows = (p: Page) => p.locator(`${PAGE} [data-person]`);
const rowOf = (p: Page, name: string) => rows(p).filter({ hasText: name });

async function openPeople(p: Page, n: number): Promise<void> {
	await p.goto('/room/people');
	await expect(p.getByRole('heading', { level: 1, name: en.line.everyone, exact: true })).toBeVisible();
	await expect(rows(p)).toHaveCount(n, { timeout: 10_000 });
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_AWAY_AFTER_MS: '1500' } });

	test('C-10-AT-05, AT-08: the host first, then you, then by join; songs in line; a quiet phone moves last, only its row moving', async ({
		world
	}) => {
		const worker = await startFakeWorker(world);
		const sam = await world.openPhone('Sam');
		const ana = await world.openPhone('Ana');
		const jo = await world.openPhone('Jo');
		expect((await ana.request.post('/api/room/host')).status()).toBe(200);
		// The first goes on stage; the second waits in the line.
		for (const q of ['caroline', 'bohemian']) await readySong(world, sam, q);
		for (const q of ['caroline', 'bohemian']) await queueReady(sam, q);
		await worker.stop();
		await openPeople(sam, 3);
		await expect(rows(sam).first()).toContainText('Ana');
		await expect(rows(sam).first()).toContainText(en.singer.host);
		await expect(rows(sam).nth(1)).toContainText('Sam (you)');
		await expect(rows(sam).nth(1)).toContainText(en.room.people.inLine(1));
		await expect(rows(sam).nth(2)).toContainText('Jo');
		// No songs in line, not the host: no second line.
		await expect(rows(sam).nth(2).locator('small')).toHaveCount(0);

		// Mark Ana's row node: it must be the same node after Jo moves (keyed rows, AR-13).
		await rowOf(sam, 'Ana').evaluate((el) => ((el as HTMLElement & { mark?: number }).mark = 1));
		await jo.context().close();
		await expect(rows(sam).last()).toContainText(en.room.person.awayMin(0), { timeout: 10_000 });
		await expect(rows(sam).last()).toContainText('Jo');
		await expect(rows(sam).last().locator('.chip')).not.toHaveClass(/\baway\b/); // the line says it; no second "Away" (#2839)
		expect(await rowOf(sam, 'Ana').evaluate((el) => (el as HTMLElement & { mark?: number }).mark)).toBe(1);
	});

	test('C-10-AT-06: alone, "Only you so far" with Show the join code', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openPeople(sam, 1);
		const empty = sam.locator(`${PAGE} [data-region="people-empty"]`);
		await expect(empty).toContainText('Only you so far');
		await expect(empty.locator('p')).toHaveCount(0);
		// ENC-NGSET-090: Screens pushed with Add a screen open in its row; Back is People. A tap before hydration opens
		// nothing, so it taps again only while People is still up.
		const code = empty.getByRole('button', { name: 'Show the join code' });
		const add = sam.locator('[data-region="screen-add"]');
		await expect(async () => {
			if (/\/room\/people$/.test(sam.url())) await code.click();
			await expect(add).toBeVisible({ timeout: 1_000 });
		}).toPass({ timeout: 15_000 });
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await expect(empty).toBeVisible();
	});

	test('C-10-AT-07: as host your row says Host; locked, the plate and the rows stay links', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		const alex = await world.openPhone('Alex');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		await openPeople(sam, 2);
		await expect(rowOf(sam, 'Sam (you)')).toContainText(en.singer.host);

		expect((await sam.request.put('/api/room/host/locks', { data: { locks: ['people'], all: false } })).ok()).toBe(
			true
		);
		await openPeople(alex, 2);
		await expect(alex.locator(`${PAGE} [data-region="lock-plate"]`)).toContainText('Sam is the host');
		await expect(rowOf(alex, 'Sam')).toContainText(en.singer.host);
		await expect(alex.locator(`${PAGE} [data-person] a`)).toHaveCount(2);
		await expect(alex.locator(`${PAGE} [data-person] a`).first()).toHaveAttribute('href', /\/room\/people\/.+/);
	});

	test('C-10-AT-03, AT-09: Tab visits the rows in order; Enter opens /room/people/{id}; Back returns to its row', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Ana');
		await world.openPhone('Priya');
		await openPeople(sam, 3);
		const links = sam.locator(`${PAGE} [data-person] a`);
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
		await expect(rowOf(sam, 'Priya').locator('a')).toBeFocused();
	});

	test('C-10-AT-01, AT-10: at 320 you are in view; a long name wraps with no sideways scroll', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Anne-Marie Kowalczyk');
		await sam.setViewportSize({ width: 320, height: 640 });
		await openPeople(sam, 2);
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
		const worker = await startFakeWorker(world);
		const sam = await world.openPhone('Sam');
		const maya = await world.openPhone('Maya');
		expect((await maya.request.post('/api/room/host')).status()).toBe(200);
		for (const q of ['caroline', 'bohemian']) await readySong(world, sam, q);
		for (const q of ['caroline', 'bohemian']) await queueReady(sam, q);
		await worker.stop();
		for (const n of ['Priya', 'Jo']) await world.openPhone(n);
		const ruth = await world.openPhone('Ruth');
		await ruth.context().close();
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openPeople(sam, 5);
			await expect(rowOf(sam, 'Ruth')).toContainText(en.room.person.awayMin(0), { timeout: 10_000 });
			await sam.waitForTimeout(400);
			await sam.screenshot({ path: `${dir}/c10-${width}.png` });
		}
	});
});
