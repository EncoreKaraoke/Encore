// ENC-QA-013 (#2041), ENC-QA-015 (#2156): flow 15, settings: You, Room settings and Admin (flows/15-settings.md), step
// by step at 390 and 1280, in a real room so every change runs on the server. The map: You (G-29) and each of its
// doors, and the Now bar's way to Room settings (the drawer's Room sheet). Offline and Save failed on a room rule. A guest
// changes something: their name (G-30, taken, then saved), Keep me on this phone (G-31), a room rule (C-02) saved by
// itself or locked by a host (C-24), wrong lyrics reported from a song's sheet (G-10), an Admin page by mistake (A-04's
// guest panel). The admin: sign-in with a wrong key then the right one, Admin home, a worker's detail, and Admin access
// › Sign out everywhere.
// Where the flow and the screens differ, the screens win: Help and about's row is "The box's admin"; the lock plate
// reads "Alex is the host"; the admin pages have no data-screen yet, so their headings name them.
import type { Browser, Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { goOffline, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';
import { t as adminEn } from '$lib/copy/en-admin';

const SIZES = [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'laptop', width: 1280, height: 800 }
];
const YOU = '[data-screen="G-29"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const s = adminEn.admin.signIn;
const a = adminEn.admin.access;

const door = (page: Page, name: string) => page.locator(YOU).getByRole('link', { name: new RegExp(`^${name}`) });
const SKIP = 'Who can skip a song';

for (const size of SIZES)
	test.describe(`at ${size.width}`, () => {
		async function phone(world: World, name: string) {
			const page = await world.openPhone(name);
			await page.setViewportSize(size);
			return page;
		}

		test('flow 15: the map → You and its doors: Name and colour, Account, Your nights, Phone settings, Help and about, Room settings', async ({
			world
		}) => {
			test.setTimeout(120_000);
			const page = await phone(world, 'Sam');
			await page.goto('/');
			await page.locator('[data-region="nowbar"]').getByRole('link', { name: en.nav.you, exact: true }).first().click();
			await expectScreen(page, 'G-29');
			for (const [name, path, id] of [
				['Name and colour', '/you/name', 'G-30'],
				['Account', '/you/account', 'G-31'],
				['Your nights', '/you/nights', 'G-33'],
				['Phone settings', '/you/phone', 'G-35'],
				['Help and about', '/you/help', 'G-36'],
				['Room settings', '/room', 'C-01']
			] as const)
				await test.step(`You → ${name}`, async () => {
					await page.goto('/you');
					await door(page, name).click();
					await expect(page).toHaveURL(new RegExp(`${path}$`));
					await expectScreen(page, id);
				});
			await test.step('Help and about → the box’s admin row', async () => {
				await page.goto('/you/help');
				await page.locator('[data-screen="G-36"] [data-row="admin"] a').click();
				const adminDoor = page.locator('[data-region="admin-door"]');
				await expect(adminDoor).toBeVisible();
				await expect(adminDoor).toContainText("The box's admin");
			});
			await test.step('Leave, Log out: each with a confirm', async () => {
				// Log out is a kept account's row.
				expect((await page.request.post('/api/me/keep')).ok()).toBe(true);
				for (const [row, c] of [
					['Leave the room', en.confirm.leave],
					['Log out on this phone', en.confirm.logout]
				] as const) {
					await page.goto('/you');
					await page
						.locator(YOU)
						.getByRole('button', { name: new RegExp(`^${row}`) })
						.click({ timeout: 10_000 });
					const sheet = page.locator('[data-region="confirm"]');
					await expect(sheet.getByRole('heading', { name: c.title })).toBeVisible();
					await expect(sheet.getByRole('button', { name: c.yes })).toBeVisible();
					await sheet.getByRole('button', { name: en.state.cancel }).click();
					await expect(sheet).toHaveCount(0);
				}
			});
		});

		test('flow 15: the map → Now bar → the drawer’s Room sheet → Room settings', async ({ world }) => {
			const page = await phone(world, 'Sam');
			await page.goto('/');
			await page.locator('[data-region="nowbar"] .open').click();
			await page.locator('[data-room-row]').click();
			const sheet = page.locator('[data-room-sheet]');
			await expect(sheet).toBeVisible();
			await sheet.getByRole('link', { name: new RegExp(`^${en.room.sheet.settings}`) }).click();
			await expect(page).toHaveURL(/\/room$/);
			await expectScreen(page, 'C-01');
		});

		test('flow 15: a guest: new name → taken → try another → Saved, the TV and line update', async ({ world }) => {
			await world.openPhone('Priya');
			const page = await phone(world, 'Sam');
			await page.goto('/you/name');
			await expectScreen(page, 'G-30');
			const field = page.getByLabel('Your name', { exact: true });

			await test.step('name taken → Priya’s taken, try another', async () => {
				await field.fill('Priya');
				await page.locator('[data-region="actions"] button').click();
				const plate = page.getByRole('alert');
				await expect(plate).toContainText("Priya's taken");
				await expect(plate).toContainText('Try another, like Priya B.');
			});

			await test.step('a free name → Saved, back on You with it', async () => {
				await field.fill('Sammy');
				await field.press('Enter');
				await expect(page.locator(TOAST)).toContainText('Saved. The TV and the line show Sammy now.');
				await expect(page).toHaveURL(/\/you$/);
				await expect(page.locator(YOU)).toContainText('Sammy');
			});
		});

		test('flow 15: a guest: Account → Keep me on this phone → kept', async ({ world }) => {
			const page = await phone(world, 'Sam');
			await page.goto('/you/account');
			await expectScreen(page, 'G-31');
			const keep = page.locator('[data-screen="G-31"]').getByRole('switch', { name: en.you.account.keep });
			await keep.click();
			await expect(keep).toHaveAttribute('aria-checked', 'true');
			await expect(page.locator('[data-screen="G-31"] [data-region="account-state"]')).toHaveText(
				en.you.account.stateKept
			);
		});

		test('flow 15: a guest: a room rule, not locked → saved by itself, a quiet tick; locked by a host → Alex is the host', async ({
			world
		}) => {
			const sam = await phone(world, 'Sam');
			const turns = sam.locator('[data-screen="C-02"]');
			const skip = turns.getByRole('group', { name: 'Who can skip a song' });

			await test.step('not locked → Saved by itself', async () => {
				await sam.goto('/room/turns');
				await expectScreen(sam, 'C-02');
				await skip.getByRole('radio', { name: 'Only the singer' }).click();
				const row = turns.locator('.setr', { has: sam.getByRole('group', { name: 'Who can skip a song' }) });
				await expect(row.getByRole('status')).toHaveText('Saved');
			});

			await test.step('locked by a host → the plate: Alex is the host, the control is off', async () => {
				const alex = await world.openPhone('Alex');
				expect((await alex.request.post('/api/room/host')).status()).toBe(200);
				expect(
					(await alex.request.put('/api/room/host/locks', { data: { locks: ['settings'], all: false } })).ok()
				).toBe(true);
				await sam.reload();
				await expectScreen(sam, 'C-24');
				await expect(sam.locator('[data-region="lock-plate"]')).toContainText('Alex is the host');
				await expect(skip.getByRole('radio', { name: 'Only the singer' })).toBeDisabled();
			});
		});

		test('flow 15: offline → a room rule keeps its last value, greyed, under the connection banner', async ({
			world
		}) => {
			const sam = await phone(world, 'Sam');
			await sam.goto('/room/turns');
			await expectScreen(sam, 'C-02');
			const skip = sam.locator('[data-screen="C-02"]').getByRole('group', { name: SKIP });
			await expect(skip.getByRole('radio', { name: 'Anyone' })).toHaveAttribute('aria-checked', 'true');
			await sam.waitForLoadState('networkidle');
			await goOffline(sam);
			await expect(sam.locator('[data-region="conn-banner"] p')).toHaveText(en.state.offlineLine, { timeout: 6_000 });
			for (const o of await skip.getByRole('radio').all()) await expect(o).toBeDisabled();
			await expect(skip.getByRole('radio', { name: 'Anyone' })).toHaveAttribute('aria-checked', 'true');
			await sam.context().setOffline(false);
			await expect(skip.getByRole('radio', { name: 'Only the singer' })).toBeEnabled({ timeout: 20_000 });
		});

		test('flow 15: save failed → the rule goes back to its old value, with Couldn’t save', async ({ world }) => {
			const sam = await phone(world, 'Sam');
			await sam.goto('/room/turns');
			await expectScreen(sam, 'C-02');
			const turns = sam.locator('[data-screen="C-02"]');
			const skip = turns.getByRole('group', { name: SKIP });
			await sam.route('**/api/room/settings', (route) =>
				route.request().method() === 'PUT'
					? route.fulfill({
							status: 500,
							contentType: 'application/json',
							body: JSON.stringify({ ok: false, code: 'internal', retryable: true })
						})
					: route.continue()
			);
			const put = sam.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/api/room/settings'));
			await skip.getByRole('radio', { name: 'Only the singer' }).click();
			expect((await put).postDataJSON()).toEqual({ patch: { whoCanSkip: 'singer' } });
			const row = turns.locator('.setr', { has: sam.getByRole('group', { name: SKIP }) });
			await expect(row.getByRole('alert')).toContainText(en.state.couldntSaveShort);
			await expect(skip.getByRole('radio', { name: 'Anyone' })).toHaveAttribute('aria-checked', 'true');
			await sam.unroute('**/api/room/settings');
		});

		test('flow 15: a guest: wrong lyrics → Song sheet: Report a lyrics problem → Sent to the admin', async ({
			world
		}) => {
			test.setTimeout(180_000);
			const worker = await startFakeWorker(world);
			const page = await phone(world, 'Ed');
			// Ready tonight needs three songs (SHELF_MIN).
			for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
			await page.goto('/');
			const shelf = page.locator('[data-shelf="ready-tonight"]');
			await expect(shelf).toBeVisible({ timeout: 15_000 });
			await shelf.locator('[data-song-card="tile"] .open').first().click();
			await expectScreen(page, 'G-10');
			await page.locator('[data-region="song-sheet"]').getByRole('button', { name: 'Report a lyrics problem' }).click();
			const report = page.locator('[data-region="report-sheet"]');
			await expect(report).toBeVisible();
			await report
				.getByRole('radiogroup', { name: "What's wrong" })
				.getByRole('radio', { name: 'The words are wrong' })
				.click();
			await report.getByRole('button', { name: 'Send to the admin' }).click();
			await expect(page.getByText(en.song.report.sentTitle)).toBeVisible({ timeout: 10_000 });
			await worker.stop();
		});

		/** A browser with no admin session: its own context. */
		async function fresh(browser: Browser, world: World): Promise<Page> {
			const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: size });
			return ctx.newPage();
		}

		test('flow 15: a guest opens an Admin page by mistake → This is for the box’s admin, Back to the party', async ({
			world,
			browser
		}) => {
			const page = await fresh(browser, world);
			await page.goto('/admin/sign-in?guest');
			await expectScreen(page, 'A-04');
			await expect(page.getByRole('heading', { level: 1, name: s.guest.title })).toBeVisible();
			await expect(
				page.locator('[data-region="admin-sign-in"]').getByRole('link', { name: s.guest.back })
			).toHaveAttribute('href', '/');
		});

		test('flow 15: the admin: /admin → sign-in → wrong key → the right one → Admin home → a worker → Admin access › Sign out everywhere', async ({
			world,
			browser
		}) => {
			test.setTimeout(120_000);
			const worker = await startFakeWorker(world, { workerId: 'flow15' });
			const page = await fresh(browser, world);
			const key = page.getByLabel(s.keyLabel);

			await test.step('not signed in → Admin sign-in: paste the key', async () => {
				await page.goto('/admin');
				await page.waitForURL((u) => u.pathname === '/admin/sign-in');
				await expectScreen(page, 'A-04');
				await expect(key).toHaveAttribute('placeholder', s.keyPlaceholder);
			});

			await test.step('wrong key → That’s not the admin key', async () => {
				await key.fill('wrong');
				await page.getByRole('button', { name: s.submit }).click();
				await expect(page.getByRole('alert')).toHaveText(s.wrongKey);
			});

			await test.step('right key → Admin home', async () => {
				await key.fill(TEST_HOST_KEY);
				await page.getByRole('button', { name: s.submit }).click();
				await page.waitForURL((u) => u.pathname === '/admin');
				await expect(page.getByRole('heading', { level: 1, name: adminEn.admin.home.title })).toBeVisible();
			});

			await test.step('a worker → Worker detail', async () => {
				await page.goto('/admin/workers/flow15');
				await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
				await expect(page).toHaveURL(/\/admin\/workers\/flow15$/);
			});

			await test.step('Admin access › Sign out everywhere, confirm → every admin session ends', async () => {
				// A second admin session, on another phone: everywhere ends it too.
				const other = await browser.newContext({ baseURL: world.baseURL });
				expect((await other.request.post('/api/admin/session', { data: { key: TEST_HOST_KEY } })).status()).toBe(200);
				const signedIn = async (r: Page['request']) =>
					((await (await r.get('/api/admin/session')).json()) as { data: { signedIn: boolean } }).data.signedIn;
				expect(await signedIn(other.request)).toBe(true);
				await page.goto('/admin/access');
				await expect(page.getByRole('heading', { level: 1, name: a.title })).toBeVisible();
				await page.getByRole('button', { name: new RegExp(`^${a.all.everywhere}`) }).click();
				const confirm = page.getByRole('alertdialog');
				await expect(confirm.getByRole('heading', { name: a.everywhere.title })).toBeVisible();
				await confirm.getByRole('button', { name: a.everywhere.yes }).click();
				// Plain sign-in, never `?expired=1`'s "session ran out" (#3291).
				await expectScreen(page, 'A-04');
				await page.waitForLoadState('networkidle');
				await expect(page).toHaveURL(`${world.baseURL}/admin/sign-in`);
				await expect(key).toBeVisible();
				expect(await signedIn(page.request)).toBe(false);
				expect(await signedIn(other.request)).toBe(false);
				await other.close();
			});
			await worker.stop();
		});
	});

// The admin's worker model change, rolled back with the worker's error line, is A-08-AT-07 (a08-worker.spec.ts);
// Library › Lyrics reports › Song fix, Storage › Clear space and Processing metrics are each their own admin screen's
// spec (A-12/A-13, A-14, A-10). This flow walks the doors to them, not their every state.
