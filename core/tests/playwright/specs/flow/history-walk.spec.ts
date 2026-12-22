// QA-11 History walk (05 §4.3; R4A-02; 01 AR-30, AR-31, AR-31a, §6.3) on an ENCORE_FIXTURES=1 build: for join, You're
// up → singing → after-song, End your song, leave, removed and ended, Back and Forward never re-open the finished
// moment, and a stale link to it routes to where it belongs. Each moment is reached as a phone reaches it, by a link
// the app's router takes, so the entry under it is the app's own. The turn's moments ride the fixture room (D-32);
// leave, removed and ended are the real room's, since the fixture door has no op for them.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, type FlowRoom } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const UP = '[data-screen="G-24"]';
const SINGING = '[data-turn-screen="singing"]';
const AFTER = '[data-turn-screen="after"]';
const TURN = '[data-region="turn"], [data-stand-in="turn"]';
const YOU = '[data-screen="G-29"]';
/** Any joined room page: the Now bar sits on every one of them. */
const ROOM_PAGE = '[data-region="nowbar"]';

const length = (page: Page) => page.evaluate(() => history.length);
const path = (page: Page) => new URL(page.url()).pathname;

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

/** Back lands on You with no turn screen; Forward is `/turn` again, re-resolved: none of `gone` shows. */
async function walk(page: Page, gone: string): Promise<void> {
	await page.goBack();
	await page.waitForURL((u) => u.pathname === '/you');
	await expect(page.locator(YOU)).toBeVisible();
	await expect(page.locator('[data-turn-screen]')).toHaveCount(0);
	await page.goForward();
	await page.waitForURL((u) => u.pathname === '/turn');
	await expect(page.locator(TURN).first()).toBeVisible();
	await expect(page.locator(gone)).toHaveCount(0);
}

/** `href` loaded cold, as a stale link or a bookmark opens it, lands on `to`. */
async function stale(page: Page, href: string, to: string): Promise<void> {
	await page.goto(href);
	await page.waitForURL((u) => u.pathname === to);
}

test('QA-11 join (AR-30, AR-31): I’m in replaces the join; Back and Forward never show it; a stale /join/{code} goes home', async ({
	world,
	browser
}) => {
	const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await page.goto('/join');
	await follow(page, `/join/${world.code}`);
	await expectScreen(page, 'G-01');
	const before = await length(page);
	await page.getByLabel('Your name').fill('Sam');
	await page.getByRole('button', { name: "I'm in" }).click();
	await page.waitForURL((u) => u.pathname === '/', { timeout: 15_000 });
	expect(await length(page), 'the join was replaced, not pushed over').toBe(before);
	// Back reaches the code page's entry, and the guard sends a joined phone home from it: Discover, never a join form,
	// and the address bar reads where it landed (AR-31, useLandedUrl).
	const joinForm = page.locator('[data-screen="G-01"]').or(page.getByRole('group', { name: 'Room code' }));
	await page.goBack();
	await expect(page.locator(ROOM_PAGE)).toBeVisible();
	await expect(joinForm).toHaveCount(0);
	await expect(page).toHaveURL((u) => u.pathname === '/');
	await page.goForward();
	await expect(page.locator(ROOM_PAGE)).toBeVisible();
	await expect(joinForm).toHaveCount(0);
	await expect(page).toHaveURL((u) => u.pathname === '/');
	await stale(page, `/join/${world.code}`, '/');
	await page.context().close();
});

test('QA-11 You’re up → singing → after-song (AR-30, §6.3): each is in place, with no entry; Back and Forward reopen none; a stale /turn goes home', async ({
	room
}) => {
	const page = await samFromYou(room);
	const before = await length(page);
	await room.load('theo', 'youre-up');
	await expectScreen(page, 'G-24');
	await room.load('theo', 'singing');
	await expect(page.locator(SINGING)).toBeVisible();
	await room.load('theo', 'after-song-none');
	await expect(page.locator(AFTER)).toBeVisible();
	expect(await length(page), 'the moments moved in place').toBe(before);
	expect(path(page)).toBe('/turn');
	await walk(page, `${UP}, ${SINGING}, ${AFTER}`);
	// The real room: no turn of Sam's and no after-song memo on a fresh page, so `/turn` is home (AR-31).
	await stale(page, '/turn', '/');
});

test('QA-11 End your song (AR-30, AR-34): the confirm and the end add no entry; Back and Forward reopen neither Singing nor the confirm', async ({
	room
}) => {
	const page = await samFromYou(room);
	await room.load('theo', 'singing');
	const singing = page.locator(SINGING);
	await expect(singing).toBeVisible();
	const before = await length(page);
	await singing.getByRole('button', { name: 'End song', exact: true }).click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog).toBeVisible();
	expect(await length(page), 'the confirm is no entry').toBe(before);
	await dialog.getByRole('button', { name: 'End my song' }).click();
	await expect(dialog).toHaveCount(0);
	// The fixture room's stand-in for the server ending it: Sam's song leaves the stage.
	await room.load('theo', 'after-song-none');
	await expect(page.locator(AFTER)).toBeVisible();
	expect(await length(page), 'the end moved in place').toBe(before);
	await walk(page, `${SINGING}, ${AFTER}`);
	await expect(dialog).toHaveCount(0);
	await stale(page, '/turn', '/');
});

test('QA-11 leave (AR-30, AR-31, AR-31a): Leave replaces You with /join; Back and Forward reach no room page; a stale room link goes to /join, You stays', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.goto('/');
	await follow(page, '/you');
	await expectScreen(page, 'G-29');
	const before = await length(page);
	await page.locator(`${YOU} [data-region="group-leave"] [data-row="leave"] button`).click();
	await page.locator('[data-region="confirm"]').getByRole('button', { name: en.confirm.leave.yes }).click();
	await page.waitForURL((u) => u.pathname === '/join');
	expect(await length(page), 'You was replaced, not pushed over').toBe(before);
	await page.goBack();
	await expect(page.getByRole('group', { name: 'Room code' })).toBeVisible();
	await expect(page.locator(`${YOU}, ${ROOM_PAGE}`)).toHaveCount(0);
	await page.goForward();
	await expect(page.getByRole('group', { name: 'Room code' })).toBeVisible();
	await expect(page.locator(`${YOU}, ${ROOM_PAGE}`)).toHaveCount(0);
	await stale(page, '/search', '/join');
	// You is the phone's, not the room's: still there after leaving.
	await page.goto('/you');
	expect(path(page)).toBe('/you');
});

test('QA-11 removed (AR-30, AR-31): /removed replaces the room page; Back and Forward reach no room page; stale links go where they belong', async ({
	world
}) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	// /removed while still in the room is home.
	await stale(sam, '/removed', '/');
	await follow(sam, '/search');
	await expect(sam.locator('[data-region="search"]')).toBeVisible();
	const before = await length(sam);
	const people = (await (await alex.request.get('/api/people')).json()) as {
		here: { id: string; displayName: string }[];
	};
	const id = people.here.find((p) => p.displayName === 'Sam')!.id;
	expect((await alex.request.post(`/api/room/people/${id}/remove`)).status()).toBe(200);
	await sam.waitForURL((u) => u.pathname === '/removed');
	await expectScreen(sam, 'S-08');
	expect(await length(sam), '/search was replaced, not pushed over').toBe(before);
	// Back pops the home entry, which the guard sends to the join; Forward is /removed again. Neither is a room page.
	const outside = sam.locator('[data-screen="S-08"]').or(sam.getByRole('group', { name: 'Room code' }));
	await sam.goBack();
	await expect(outside).toBeVisible();
	await expect(sam.locator(ROOM_PAGE)).toHaveCount(0);
	await sam.goForward();
	await expect(outside).toBeVisible();
	await expect(sam.locator(ROOM_PAGE)).toHaveCount(0);
	await stale(sam, '/search', '/join');
	// AR-31a: You stays reachable after being removed.
	await sam.goto('/you');
	expect(path(sam)).toBe('/you');
});

// The nightly's QA-11 removed red: /search came as its own document, so Back onto home was a cross-document load the
// browser served from its cache, the room page from before the removal.
test('QA-11 removed (AR-31): Back onto a room page of another document reaches no room page', async ({ world }) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/');
	await expect(sam.locator(ROOM_PAGE)).toBeVisible();
	await sam.goto('/search');
	await expect(sam.locator('[data-region="search"]')).toBeVisible();
	// `here` means a live socket, and /search is a new document: wait for its socket, so the removal reaches this page.
	const samHere = async () => {
		const people = (await (await alex.request.get('/api/people')).json()) as {
			here: { id: string; displayName: string }[];
		};
		return people.here.find((p) => p.displayName === 'Sam')?.id;
	};
	await expect.poll(samHere).toBeDefined();
	const id = (await samHere())!;
	expect((await alex.request.post(`/api/room/people/${id}/remove`)).status()).toBe(200);
	await sam.waitForURL((u) => u.pathname === '/removed');
	await sam.goBack();
	await expect(sam.locator('[data-screen="S-08"]').or(sam.getByRole('group', { name: 'Room code' }))).toBeVisible();
	await expect(sam.locator(ROOM_PAGE)).toHaveCount(0);
});

test('QA-11 ended (AR-30, AR-31, AR-31a): /ended replaces the room page; Back and Forward stay on it; a stale room link goes to /ended, You stays', async ({
	world
}) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	// /ended while the night is on is home.
	await stale(sam, '/ended', '/');
	await follow(sam, '/search');
	await expect(sam.locator('[data-region="search"]')).toBeVisible();
	const before = await length(sam);
	expect((await alex.request.post('/api/room/night/end', { data: {} })).status()).toBe(200);
	await sam.waitForURL((u) => u.pathname === '/ended');
	await expectScreen(sam, 'S-07');
	expect(await length(sam), '/search was replaced, not pushed over').toBe(before);
	// Back pops the home entry, and the guard shows /ended in its place, the address bar with it (AR-31).
	await sam.goBack();
	await expect(sam.locator('[data-screen="S-07"]')).toBeVisible();
	await expect(sam.locator(ROOM_PAGE)).toHaveCount(0);
	await expect(sam).toHaveURL((u) => u.pathname === '/ended');
	await sam.goForward();
	await expect(sam.locator('[data-screen="S-07"]')).toBeVisible();
	await expect(sam.locator(ROOM_PAGE)).toHaveCount(0);
	await expect(sam).toHaveURL((u) => u.pathname === '/ended');
	await stale(sam, '/search', '/ended');
	// AR-31a: You is yours, so S-07's See your night reaches it.
	await sam.goto('/you');
	expect(path(sam)).toBe('/you');
});
