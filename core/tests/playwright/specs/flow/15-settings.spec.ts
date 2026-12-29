// ENC-QA-013 (#2041), ENC-QA-015 (#2156): flow 15, settings: You, Room settings and Admin (flows/15-settings.md), step
// by step at 390 and 1280, in a real room so every change runs on the server. The map: You (G-29) and each of its
// doors, past them (Set a password G-32, a night's story G-34, Delete history's confirm), the Now bar's way to Room
// settings (the drawer's Room sheet), and each Room settings area (C-02 to C-12), Add a screen (C-09), a person (C-11),
// Take host and Host controls (C-23). Offline and Save failed on a room rule. A guest
// changes something: their name (G-30, taken, then saved), Keep me on this phone (G-31), a room rule (C-02) saved by
// itself or locked by a host (C-24), wrong lyrics reported from a song's sheet (G-10), an Admin page by mistake (A-04's
// guest panel). The admin: sign-in with a wrong key then the right one, Admin home and each of its areas, a worker's
// detail, and Admin access
// › Sign out everywhere.
// Where the flow and the screens differ, the screens win: Help and about's row is "The box's admin"; the lock plate
// reads "Alex is the host"; the admin pages have no data-screen yet, so their headings name them.
import type { Browser, Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import type { MeNights, NightRecap } from '$lib/contract/nights';
import { TEST_HOST_KEY } from '../../world/core';
import { goOffline, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { ask as openAsk } from '../../world/exits';
import { en } from '$lib/copy/en';
import { deviceWords } from '$lib/components/enc/device-words';
import { t as adminEn } from '$lib/copy/en-admin';

const SIZES = [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'laptop', width: 1280, height: 800 }
];
const YOU = '[data-screen="G-29"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const s = adminEn.admin.signIn;
const a = adminEn.admin.access;

/** One past night with one song, as D-35 answers it. */
const SONG = {
	id: 'valerie',
	title: 'Valerie',
	artist: 'Amy Winehouse',
	durationSec: 200,
	state: 'ready' as const,
	duet: false,
	hasGuide: true,
	signColour: 'pink' as const
};
const NIGHT: NightRecap = {
	id: 'n-oct',
	date: 'Sat 17 Oct',
	place: "Priya's flat",
	songs: [SONG],
	cheers: 9,
	cheersUnit: 'people',
	bestSongId: SONG.id,
	top: SONG.title,
	singers: 5
};
const NIGHTS: MeNights = {
	keep: true,
	count: 1,
	nights: [
		{
			id: NIGHT.id,
			date: NIGHT.date,
			place: NIGHT.place,
			songCount: 1,
			cheers: 9,
			cheersUnit: 'people',
			bestSongId: SONG.id,
			bestSong: SONG
		}
	]
};
const json = (data: unknown) => ({ contentType: 'application/json', body: JSON.stringify({ ok: true, data }) });

/** AT-W-29: a string about this device, as the page's shell says it ("this device" on the canvas, from 600 px). */
const said = (page: Page, s: string) => (page.viewportSize()!.width >= 600 ? deviceWords(s) : s);
const door = (page: Page, name: string) =>
	page.locator(`:is(${YOU}, [data-screen="profile"])`).getByRole('link', { name: new RegExp(`^${said(page, name)}`) });
/** ENC-NGSET-011: an exit asked in its row (NG-069): the row, its question, and Cancel puts the row back. */
async function askThenCancel(page: Page, screen: string, row: string, ask: string) {
	await page
		.locator(`[data-screen="${screen}"]`)
		.getByRole('button', { name: new RegExp(`^${said(page, row)}`) })
		.click({ timeout: 10_000 });
	const open = page.locator('[data-confirm-row="open"]');
	await expect(open).toContainText(said(page, ask));
	await expect(page.locator(':is([role="dialog"], [role="alertdialog"])')).toHaveCount(0);
	await open.getByRole('button', { name: /^(Cancel|Stay)$/ }).click();
	await expect(open).toHaveCount(0);
}
const SKIP = 'Who can skip a song';

for (const size of SIZES)
	test.describe(`at ${size.width}`, () => {
		async function phone(world: World, name: string) {
			const page = await world.openPhone(name);
			await page.setViewportSize(size);
			return page;
		}

		test('flow 15: the map → You and its doors: Name and colour, Account, Your nights, and Profile’s Help and about', async ({
			world
		}) => {
			test.setTimeout(120_000);
			const page = await phone(world, 'Sam');
			await page.goto('/');
			// The phone's You is a tab; the canvas has no tabs, and its door is the top band's chip (ENC-NGW-001).
			const you =
				size.width > 600
					? page.locator('[data-region="top-band"] a.you')
					: page.locator('[data-region="nowbar"]').getByRole('link', { name: en.nav.you, exact: true }).first();
			await you.click();
			await expectScreen(page, 'G-29');
			// ENC-NGSET-011: Phone settings' switches are Profile's own rows now, and Help and about is Profile's door.
			// ENC-NGYOU-001: under 64em You holds no settings, so Name and colour (Profile's hero) and Account are Profile's.
			const wide = size.width >= 1024;
			for (const [from, name, path, id] of [
				wide ? ['/you', 'Name and colour', '/you/name', 'G-30'] : ['/profile', en.you.name.edit, '/you/name', 'G-30'],
				[wide ? '/you' : '/profile', 'Account', '/you/account', 'G-31'],
				['/you', 'Your nights', '/you/nights', 'G-33'],
				['/profile', 'Help and about', '/you/help', 'G-36']
			] as const)
				await test.step(`${from} → ${name}`, async () => {
					await page.goto(from);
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
			await test.step("Profile's Leave and Account's Log out: each asked in its row", async () => {
				// Log out is a kept account's row.
				expect((await page.request.post('/api/me/keep')).ok()).toBe(true);
				await page.goto('/profile');
				// "Leave <the room's name>?"
				await askThenCancel(page, 'profile', 'Leave ', 'Leave ');
				await page.goto('/you/account');
				await askThenCancel(page, 'G-31', en.you.home.logout, en.confirm.logout.title);
			});
		});

		test('flow 15: the map → Now bar → the drawer’s Room sheet → Room settings', async ({ world }) => {
			const page = await phone(world, 'Sam');
			await page.goto('/');
			// The phone's pill pushes Now, which has the Room row and its sheet; the canvas's Room is the top band's, which
			// opens the Room view in the centre (ENC-NGW-009; ENC-NGW-003's Now in place has none).
			const canvas = size.width > 600;
			if (canvas) await page.locator('[data-region="top-band"] .room').click();
			else {
				await page.locator('[data-region="nowbar"] .open').click();
				await page.locator('[data-room-row]').click();
			}
			const sheet = page.locator(canvas ? '[data-region="room-view"]' : '[data-room-sheet]');
			await expect(sheet).toBeVisible();
			await sheet.getByRole('link', { name: new RegExp(`^${en.room.hub.title}`) }).click();
			await expect(page).toHaveURL(/\/room$/);
			await expectScreen(page, 'C-01');
		});

		test('flow 15: the map → Account › Set a password, Your nights › a night’s story, Delete history with a confirm', async ({
			world
		}) => {
			const page = await phone(world, 'Sam');
			// A fresh room has no ended night, so Your nights answers with one past night (as you-night.spec.ts).
			await page.route('**/api/me/nights?*', (r) => r.fulfill(json(NIGHTS)));
			await page.route(`**/api/me/nights/${NIGHT.id}`, (r) => r.fulfill(json(NIGHT)));
			expect((await page.request.post('/api/me/keep')).ok()).toBe(true);

			await test.step('Account → Password: its page', async () => {
				await page.goto('/you/account');
				await expectScreen(page, 'G-31');
				await page
					.locator('[data-screen="G-31"]')
					.getByRole('link', { name: new RegExp(`^${en.join.login.password}`) })
					.click();
				await expect(page).toHaveURL(/\/you\/account\/password$/);
				await expectScreen(page, 'G-32');
			});

			await test.step('Your nights → a night’s story', async () => {
				await page.goto('/you/nights');
				await expectScreen(page, 'G-33');
				await page.locator(`[data-night="${NIGHT.id}"]`).click();
				await expect(page).toHaveURL(new RegExp(`/you/nights/${NIGHT.id}$`));
				await expectScreen(page, 'G-34');
			});

			await test.step('Delete history: asked in its row on Account', async () => {
				await page.goto('/you/account');
				await askThenCancel(page, 'G-31', en.you.home.delhist, en.confirm.delhist.title);
			});
		});

		test('flow 15: the map → Room settings: each area, Add a screen, a person, Take host, Host controls', async ({
			world
		}) => {
			test.setTimeout(120_000);
			await world.openPhone('Priya');
			const page = await phone(world, 'Sam');
			// ENC-NGSET-003: the room group, at every width. Phases, Lyrics, On screen and Sound fold into Turns and TV
			// and sound with ENC-NGSET-004 and -009; Who can do what is the host's.
			const area = (label: string) =>
				page
					.locator('[data-region="room-group"]')
					.getByRole('link', { name: new RegExp(`^${label}`) })
					.filter({ visible: true })
					.first();

			await test.step('Room settings: no Ready for tonight card', async () => {
				await page.goto('/room');
				await expectScreen(page, 'C-01');
				await expect(page.locator('[data-region="room-settings"]')).toBeVisible();
				await expect(page.getByText(en.room.checks.heading)).toHaveCount(0);
			});
			for (const [label, path, id] of [
				[en.room.hub.tvSound, '/room/tv', 'C-TV'],
				[en.host.control.screens.label, '/room/screens', 'C-08'],
				[en.host.control.crates.label, '/room/crates', 'C-12'],
				[en.line.everyone, '/room/people', 'C-10'],
				[en.room.turns.title, '/room/turns', 'C-02']
			] as const)
				await test.step(`Room settings → ${label}`, async () => {
					await page.goto('/room');
					await area(label).click();
					await expect(page).toHaveURL(new RegExp(`${path}$`));
					await expectScreen(page, id);
				});

			await test.step('Screens → Add a screen', async () => {
				await page.goto('/room/screens');
				await page
					.locator('[data-screen="C-08"] [data-region="room-actions"]')
					.getByRole('button', { name: en.room.addScreen.title })
					.click();
				// ENC-NGSET-005: Add a screen opens in its row, not the C-09 sheet.
				await expect(page.locator('[data-screen="C-08"] [data-region="screen-add"]')).toBeVisible();
			});

			await test.step('People → a person: Remove from the room', async () => {
				await page.goto('/room/people');
				await expectScreen(page, 'C-10');
				await page.locator('[data-screen="C-10"] [data-person]', { hasText: 'Priya' }).getByRole('link').click();
				await expectScreen(page, 'C-11');
				await expect(
					page.locator('[data-screen="C-11"]').getByText(en.room.person.remove, { exact: true })
				).toBeVisible();
			});
			const personUrl = page.url();

			await test.step('nobody is host → Take host: its sheet', async () => {
				await page.goto('/room');
				// With no host, the page's first row is Take host.
				await page
					.locator('[data-region="room-settings"]')
					.getByRole('button', { name: en.host.take.yes })
					.filter({ visible: true })
					.first()
					.click();
				await expect(page.locator('[data-region="take-host"]')).toBeVisible();
			});

			await test.step('the host → Who can do what: seven Anyone / Host rows (Lock everything is Room settings’)', async () => {
				expect((await page.request.post('/api/room/host')).status()).toBe(200);
				await page.goto('/room/host');
				await expectScreen(page, 'C-23');
				const locks = page.locator('[data-screen="C-23"] [data-region="host-locks"]');
				await expect(locks.getByRole('group')).toHaveCount(7);
				await expect(locks.getByText(en.host.ctl.allLabel, { exact: true })).toHaveCount(0);
			});

			await test.step('the host → a person: Make host', async () => {
				await page.goto(personUrl);
				await expectScreen(page, 'C-11');
				await expect(
					page.locator('[data-screen="C-11"]').getByText(en.room.person.makeHost, { exact: true })
				).toBeVisible();
			});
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

			await test.step('a free name → Saved, back on You (Profile on the canvas) with it', async () => {
				await field.fill('Sammy');
				await field.press('Enter');
				await expect(page.locator(TOAST)).toContainText('Saved. The TV and the line show Sammy now.');
				// ENC-NGSET-015: on the canvas Name and colour is Profile's right side, and Save lands on Profile.
				const canvas = size.width > 600;
				await expect(page).toHaveURL(canvas ? /\/profile$/ : /\/you$/);
				await expect(page.locator(canvas ? '[data-region="profile-hero"]' : YOU)).toContainText('Sammy');
			});
		});

		test('flow 15: a guest: Account → Keep me on this phone → kept', async ({ world }) => {
			const page = await phone(world, 'Sam');
			await page.goto('/you/account');
			await expectScreen(page, 'G-31');
			const keep = page.locator('[data-screen="G-31"]').getByRole('switch', { name: said(page, en.you.account.keep) });
			await keep.click();
			await expect(keep).toHaveAttribute('aria-checked', 'true');
			// Kept, Log out and Delete your history show.
			await expect(page.locator('[data-region="account-exits"] [data-row="logout"]')).toBeVisible();
		});

		test('G-31 §11 (#4973): a second tap on Keep while it saves is ignored, not the Forget confirm', async ({
			world
		}) => {
			const page = await phone(world, 'Sam');
			let release = () => {};
			const held = new Promise<void>((done) => (release = done));
			await page.route('**/api/me/keep', async (route) => {
				await held;
				await route.continue();
			});
			await page.goto('/you/account');
			await expectScreen(page, 'G-31');
			const keep = page.locator('[data-screen="G-31"]').getByRole('switch', { name: said(page, en.you.account.keep) });
			// Hydrated (the page focuses its heading on mount: G-31's, or Profile's on the canvas, ENC-NGSET-015): a click
			// before that sends nothing (#4092).
			await expect(page.locator('h1:focus')).toHaveCount(1, { timeout: 15_000 });
			await keep.click();
			await expect(keep).toHaveAttribute('aria-busy', 'true');
			await keep.click();
			await expect(openAsk(page)).toHaveCount(0);
			release();
			await expect(keep).not.toHaveAttribute('aria-busy', 'true');
			await expect(keep).toHaveAttribute('aria-checked', 'true');
			await expect(openAsk(page)).toHaveCount(0);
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
			await expect(sam.locator('[data-region="conn-banner"] p')).toHaveText(en.state.conn.chip, { timeout: 6_000 });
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
			const sheet = page.locator('[data-region="song-sheet"]');
			await sheet.getByRole('button', { name: /^More for / }).click();
			await sheet.getByRole('menuitem', { name: 'Report lyrics' }).click();
			// ENC-NGW-008: on the canvas Report is a centre page.
			const report = page.locator(size.width > 600 ? '[data-region="report-page"]' : '[data-region="report-sheet"]');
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

			const ad = adminEn.admin;
			for (const [href, title] of [
				['/admin/workers', ad.workers.title],
				['/admin/profile', ad.profile.title],
				['/admin/library', ad.library.title],
				['/admin/metrics', ad.metrics.title],
				['/admin/storage', ad.storage.title],
				['/admin/network', ad.network.title],
				['/admin/sources', ad.sources.title],
				['/admin/rules', ad.rules.title],
				['/admin/accounts', ad.accounts.title],
				['/admin/rooms', ad.rooms.title]
			] as const)
				await test.step(`Admin home → ${title}`, async () => {
					// The laptop's side nav has every area; the phone's tabs have a few, More most of the rest, and Library's
					// songs switch Processing metrics (A-11 §3).
					const link = page.locator(`a[href="${href}"]`).filter({ visible: true }).first();
					for (const from of ['/admin', '/admin/more', '/admin/library']) {
						await page.goto(from);
						await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
						if (await link.count()) break;
					}
					await link.click();
					await expect(page).toHaveURL(new RegExp(`${href}$`));
					await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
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
