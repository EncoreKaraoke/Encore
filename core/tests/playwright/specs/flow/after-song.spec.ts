// G-24 slice 3 (after-song) on an ENCORE_FIXTURES=1 build. Sam's phone watches Sam's song leave the stage (the fixture
// loads another state over Singing), and `/turn` shows the after-song: page memory only, so Back, Forward and a reload
// never reopen it (AR-31). `?state=after-song` and `-none` open it on a cold load (the parity pair). Back from Singing
// and Forward again, and reduced motion on Singing.
// The fixture room reaches open sockets only (D-32), and a real-room frame that lands after a load resyncs the phone to
// the real room, so each check runs as one block that loads the state again and starts over when that happens.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const SINGING = '[data-turn-screen="singing"]';
const AFTER = '[data-turn-screen="after"]';
const QUICK = { timeout: 3_000 };

/** A client-side move to `href`, as a tap on a link would make it (a push, the socket kept). */
async function follow(page: Page, href: string): Promise<void> {
	await page.evaluate((to) => {
		const a = Object.assign(document.createElement('a'), { href: to, textContent: 'go' });
		document.querySelector('main')?.append(a);
		a.click();
	}, href);
	await page.waitForURL((u) => `${u.pathname}${u.search}` === href);
}

/** Sam's phone on G-29 You, then on `/turn` by a link, holding the `theo` moment. */
async function samFromYou(room: FlowRoom): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/you', host: '/search', tv: '/tv' });
	await follow(guest.page, '/turn?at=theo');
	return guest.page;
}

/** Sam's song plays, then `end` takes it off the stage: the after-song shows, and `check` runs on it. */
async function afterSinging(room: FlowRoom, page: Page, end: string, check: () => Promise<void>): Promise<void> {
	await expect(async () => {
		await room.load('theo', 'singing');
		await expect(page.locator(SINGING)).toBeVisible(QUICK);
		await room.load('theo', end || undefined);
		await expect(page.locator(AFTER)).toBeVisible(QUICK);
		await check();
	}).toPass({ timeout: 60_000 });
}

test('G-24 §7.4: the song leaving the stage shows the after-song, focus on its sign; Pick your next song goes home', async ({
	room
}) => {
	const page = await samFromYou(room);
	const after = page.locator(AFTER);
	await afterSinging(room, page, 'after-song-none', async () => {
		await expect(after.getByRole('heading', { level: 1, name: 'Thanks for singing, Sam' })).toBeFocused(QUICK);
		await expect(after.getByText('Valerie is done')).toBeVisible(QUICK);
		await expect(after.getByRole('button', { name: 'See the line' })).toHaveCount(0, QUICK);
	});
	const length = await page.evaluate(() => history.length);
	await after.getByRole('button', { name: 'Pick your next song' }).click();
	await page.waitForURL((u) => u.pathname === '/');
	expect(await page.evaluate(() => history.length)).toBe(length);
});

test('G-24 §3.4: with a turn still in the line, the next song card and See the line; the cheers in people', async ({
	room
}) => {
	const page = await samFromYou(room);
	const after = page.locator(AFTER);
	// Back to the moment as it was: Theo on stage, Sam's Valerie 3rd in the line.
	await afterSinging(room, page, '', async () => {
		await expect(after.getByRole('heading', { level: 1, name: 'Nice one, Sam' })).toBeVisible(QUICK);
		await expect(after.getByText('5 people cheered Valerie')).toBeVisible(QUICK);
		await expect(after.getByText("Your next song · you're 3rd")).toBeVisible(QUICK);
		await expect(after.getByRole('button', { name: 'Find another song' })).toBeVisible(QUICK);
	});
	await after.getByRole('button', { name: 'See the line' }).click();
	await page.waitForURL((u) => u.pathname === '/line');
});

test('G-24-AT-05: Back then Forward never shows the after-song or You’re up again; /turn with no turn goes home', async ({
	room
}) => {
	const page = await samFromYou(room);
	await afterSinging(room, page, 'after-song-none', async () => {});
	await page.goBack();
	await page.waitForURL((u) => u.pathname === '/you');
	await expect(page.locator('[data-turn-screen]')).toHaveCount(0);
	await page.goForward();
	await page.waitForURL((u) => u.pathname === '/turn');
	await expect(page.locator('[data-region="turn"], [data-stand-in="turn"]').first()).toBeVisible();
	await expect(page.locator(`${AFTER}, [data-turn-screen="up"]`)).toHaveCount(0);
	// The real room: no turn of Sam's, so `/turn` is home (AR-31).
	await page.goto('/turn');
	expect(new URL(page.url()).pathname).toBe('/');
});

test('G-24-AT-06: Back from Singing shows the Now bar "You’re singing · m:ss left"; Forward is Singing, no ignition', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/you?state=singing', host: '/search', tv: '/tv' });
	const page = guest.page;
	// Warm the route first: on a cold build the first /turn fetches its chunks, which can outlast a 3 s step.
	await follow(page, '/turn?at=theo&state=singing');
	await expect(page.locator('[data-turn-screen]')).toBeVisible({ timeout: 30_000 });
	// Each move reloads the fixture through its page's data request, so it gets a navigation's wait, not a 3 s step's.
	const NAV = { timeout: 15_000 };
	await expect(async () => {
		// A real-room frame can take Sam's song off Singing, and the after-song then holds in page memory (AR-31), so
		// each try starts from a fresh load of You.
		await page.goto('/you?state=singing&at=theo');
		await follow(page, '/turn?at=theo&state=singing');
		await expect(page.locator(SINGING)).toBeVisible(NAV);
		await page.goBack();
		await page.waitForURL((u) => u.pathname === '/you', NAV);
		await expect(page.getByText(/You're singing · \d+:\d\d left/).first()).toBeVisible(NAV);
		await page.goForward();
		await expect(page.locator(SINGING)).toBeVisible(NAV);
		await expect(page.locator('[data-motion-exception="youre-up"]')).toHaveCount(0, QUICK);
	}).toPass({ timeout: 150_000 });
});

for (const how of ['the OS setting', 'html[data-motion=reduce]'] as const) {
	test(`G-24-AT-11: with reduced motion (${how}) nothing on Singing or the after-song is running`, async ({ room }) => {
		const page = await samFromYou(room);
		if (how === 'the OS setting') await page.emulateMedia({ reducedMotion: 'reduce' });
		else await page.evaluate(() => (document.documentElement.dataset.motion = 'reduce'));
		const running = () =>
			page.evaluate(() => {
				const finite = (a: Animation) => a.effect?.getTiming().iterations !== Infinity;
				return document.getAnimations().filter((a) => a.playState === 'running' && finite(a)).length;
			});
		// The sign's hum is a loop, so it is read off the sign: steady.
		const hum = () =>
			page.evaluate(() => {
				const sign = document.querySelector('[data-turn-screen="after"] h1');
				return sign ? getComputedStyle(sign, '::before').animationName : null;
			});
		await expect(async () => {
			await room.load('theo', 'singing');
			await expect(page.locator(SINGING)).toBeVisible(QUICK);
			// The playhead moves four times a second: with motion its fill and bar would be mid-transition.
			await page.waitForTimeout(600);
			expect(await running()).toBe(0);
			await room.load('theo', 'after-song-none');
			await expect(page.locator(AFTER)).toBeVisible(QUICK);
			expect(await running()).toBe(0);
			expect(await hum()).toBe('none');
		}).toPass({ timeout: 60_000 });
	});
}

test('G-24-AT-08: the cold loads open the after-song: cheered at finale, nobody at theo with no digit in the hero', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/you', host: '/search', tv: '/tv' });
	const page = guest.page;
	const after = page.locator(AFTER);
	// The page's own socket opens after its GET loaded the room, so the room is loaded once more for it (D-32).
	await expect(async () => {
		await page.goto('/turn?at=finale&state=after-song');
		await room.load('finale', 'after-song');
		await expect(after.getByRole('heading', { level: 1, name: 'Nice one, Sam' })).toBeVisible(QUICK);
		await expect(after.getByText('7 people cheered Valerie')).toBeVisible(QUICK);
		await expect(after.getByRole('button', { name: 'Pick your next song' })).toBeVisible(QUICK);
	}).toPass({ timeout: 60_000 });
	await expect(async () => {
		await page.goto('/turn?at=theo&state=after-song-none');
		await room.load('theo', 'after-song-none');
		await expect(after.getByRole('heading', { level: 1, name: 'Thanks for singing, Sam' })).toBeVisible(QUICK);
		await expect(after.locator('[data-region="turn-hero"]')).not.toHaveText(/\d/, QUICK);
	}).toPass({ timeout: 60_000 });
});
