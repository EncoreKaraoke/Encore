// #4467: the Guest phone screens no other flow asserted, each reached the way its flow reaches it, at 390. G-04 Log in on
// this phone (flow 01: a kept name typed on a new phone, That's me), G-19 the tab bar (flows 02, 13, 15), G-26 Key and
// guide (flow 06: from Singing), G-37 You's three exits, each with its confirm (flow 15).
import type { Browser, Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import type { MeNights } from '$lib/contract/nights';
import { en } from '$lib/copy/en';

const PHONE = { width: 390, height: 844 };
const YOU = '[data-screen="G-29"]';
const PASSWORD = 'moon river 77';
/** One past night with one song, as D-35 answers it. */
const NIGHTS: MeNights = {
	keep: true,
	count: 1,
	nights: [
		{
			id: 'n-oct',
			date: 'Sat 17 Oct',
			place: "Priya's flat",
			songCount: 1,
			cheers: 9,
			cheersUnit: 'people',
			bestSongId: 'valerie',
			bestSong: {
				id: 'valerie',
				title: 'Valerie',
				artist: 'Amy Winehouse',
				durationSec: 200,
				state: 'ready',
				duet: false,
				hasGuide: true,
				signColour: 'pink'
			}
		}
	]
};
const json = (data: unknown) => ({ contentType: 'application/json', body: JSON.stringify({ ok: true, data }) });

/** A phone that has never joined: its own context, no cookies. */
async function newPhone(world: World, browser: Browser): Promise<Page> {
	return (await browser.newContext({ baseURL: world.baseURL, viewport: PHONE })).newPage();
}

test('flow 01, a kept name on a new phone: That’s me → G-04 Log in on this phone → G-05', async ({
	world,
	browser
}) => {
	// Priya kept, with a login (G-31, G-32 set them).
	const priya = await world.openPhone('Priya');
	expect((await priya.request.post('/api/me/keep')).ok()).toBe(true);
	expect((await priya.request.put('/api/me/password', { data: { username: 'priya', password: PASSWORD } })).ok()).toBe(
		true
	);

	const phone = await newPhone(world, browser);
	await phone.goto(`/join/${world.code}`);
	await expectScreen(phone, 'G-01');
	await phone.getByLabel(en.join.name.label).fill('Priya');
	await phone.getByRole('button', { name: en.join.name.clashMe }).click();
	await expectScreen(phone, 'G-04');
	const sheet = phone.locator('[data-screen="G-04"]');
	await expect(sheet.getByRole('heading', { name: en.join.login.title })).toBeVisible();

	await test.step('a wrong password → Wrong name or password', async () => {
		await sheet.getByLabel(en.playlist.name.label, { exact: true }).fill('priya');
		await sheet.getByLabel(en.join.login.password, { exact: true }).fill('not it');
		await sheet.getByRole('button', { name: en.join.login.cta, exact: true }).click();
		await expect(sheet.getByRole('alert')).toContainText(en.errors.bad_login);
	});

	await test.step('the right one → in, as Priya, on Discover', async () => {
		await sheet.getByLabel(en.join.login.password, { exact: true }).fill(PASSWORD);
		await sheet.getByRole('button', { name: en.join.login.cta, exact: true }).click();
		await expect(phone).toHaveURL(/\/$/, { timeout: 15_000 });
		await expectScreen(phone, 'G-05');
		await expect(phone.locator('[data-sonner-toast]')).toContainText(en.join.login.done('Priya'));
	});
	await phone.context().close();
});

test('flows 02, 13, 15: G-19 the tab bar → Discover, Playlists and You, one tap each, the current place lit', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize(PHONE);
	await page.goto('/');
	await expectScreen(page, 'G-19');
	const nav = page.locator('[data-region="nav"]');
	for (const [name, path, id] of [
		// ENC-NGSH-001: Room · Search · You.
		[en.nav.search, '/search', 'G-06'],
		[en.nav.you, '/you', 'G-29'],
		[en.nav.room, '/', 'G-05']
	] as const)
		await test.step(`the tab bar → ${name}`, async () => {
			await nav.getByRole('link', { name, exact: true }).click();
			await expect(page).toHaveURL(new RegExp(`${path === '/' ? '' : path}/?$`));
			await expectScreen(page, id);
			await expectScreen(page, 'G-19');
			await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
			await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1);
		});
});

test('flow 06, singing: Key and guide → G-26 its sheet → Done closes it back on Singing', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	const page = guest.page;
	await page.setViewportSize(PHONE);
	await room.load('theo', 'singing');
	const singing = page.locator('[data-turn-screen="singing"]');
	await expect(singing).toBeVisible();
	// G-19 §5: no tab bar while you sing.
	await expect(page.locator('[data-region="nav"]')).toBeHidden();
	await singing.getByRole('button', { name: 'Key and guide' }).click();
	await expectScreen(page, 'G-26');
	const sheet = page.getByRole('dialog', { name: 'Key and guide' });
	await expect(sheet.getByRole('button', { name: 'Key up' })).toBeVisible();
	await sheet.getByRole('button', { name: 'Done' }).click();
	await expect(page.locator('[data-region="sound-sheet"]')).toHaveCount(0);
	await expect(singing).toBeVisible();
});

test('flow 15: G-37 You’s exits → Leave the room, Log out on this phone, Delete your history, each says what it does first', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize(PHONE);
	// Log out is a kept account's row; Delete your history needs a past night, which a fresh room has none of, so Your
	// nights answers with one (as flow 15 does).
	expect((await page.request.post('/api/me/keep')).ok()).toBe(true);
	await page.route('**/api/me/nights?*', (r) => r.fulfill(json(NIGHTS)));
	for (const [row, c] of [
		[/^Leave the room/, en.confirm.leave],
		[/^Log out on this phone/, en.confirm.logout],
		[new RegExp(`^${en.you.home.delhist}`), en.confirm.delhist]
	] as const)
		await test.step(`You → ${c.title}`, async () => {
			await page.goto('/you');
			await expectScreen(page, 'G-29');
			await page.locator(YOU).getByRole('button', { name: row }).click({ timeout: 10_000 });
			await expectScreen(page, 'G-37');
			const sheet = page.locator('[data-region="confirm"]');
			await expect(sheet.getByRole('heading', { name: c.title })).toBeVisible();
			await expect(sheet.getByRole('button', { name: c.yes })).toBeVisible();
			await sheet.getByRole('button', { name: en.state.cancel }).click();
			await expect(sheet).toHaveCount(0);
			await expect(page).toHaveURL(/\/you$/);
		});

	await test.step('Leave the room, confirmed → out, on the code screen', async () => {
		await page
			.locator(YOU)
			.getByRole('button', { name: /^Leave the room/ })
			.click();
		await page.locator('[data-region="confirm"]').getByRole('button', { name: en.confirm.leave.yes }).click();
		await page.waitForURL((u) => u.pathname === '/join');
		await expectScreen(page, 'G-02');
	});
});
