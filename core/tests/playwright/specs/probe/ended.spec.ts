// S-07 Party's over on a real build (S-07 §10 (c), AT-09, QA-11): End now takes every phone to /ended from wherever it
// is, replacing that entry, so Back can't reopen the party; the ender's Undo brings every phone home. Through the
// (client) and (moment) groups, previewed (DL-BLD-58).
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const S07 = '[data-screen="S-07"]';

test('S-07-AT-03 (QA-11): ended while on /search, the phone is on /ended in its place; Back stays on /ended', async ({
	world
}) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/playlists');
	await expect(sam.locator('[data-region="search"]')).toHaveCount(0);
	// An in-app move to /search (a link the router takes), so Back stays in this document as a guest's would.
	await sam.evaluate(() => {
		const a = Object.assign(document.createElement('a'), { href: '/search' });
		document.body.append(a);
		a.click();
	});
	await expect(sam.locator('[data-region="search"]')).toBeVisible();
	const before = await sam.evaluate(() => history.length);
	expect((await alex.request.post('/api/room/night/end', { data: {} })).status()).toBe(200);
	await expect(sam).toHaveURL(/\/ended$/);
	await expect(sam.locator(`${S07} h1`)).toHaveText(en.state.ended.title);
	await expect(sam.locator(S07)).toContainText(en.state.ended.byNoSongs('Alex'));
	expect(await sam.evaluate(() => history.length), '/search was replaced, not pushed over').toBe(before);
	// Back would reach /playlists, a room route: the phone stays on /ended.
	await sam.goBack();
	await expect(sam.locator(S07)).toBeVisible();
	await expect(sam).toHaveURL(/\/ended$/);
	await sam.goForward();
	await expect(sam).toHaveURL(/\/ended$/);
	// A cold load of the room route is the guard's: it goes to /ended too.
	await sam.goto('/playlists');
	await expect(sam).toHaveURL(/\/ended$/);
	await expect(sam.locator(S07)).toBeVisible();
});

test('S-07-AT-09: the ender sees Night saved; Undo sends one DELETE, and both phones go home with the toast', async ({
	world
}) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/search');
	await alex.goto('/search');
	await expect(alex.locator('[data-region="search"]')).toBeVisible();
	expect((await alex.request.post('/api/room/night/end', { data: {} })).status()).toBe(200);
	await expect(alex).toHaveURL(/\/ended$/);
	await expect(sam).toHaveURL(/\/ended$/);
	await expect(alex.locator(`${S07} h1`)).toHaveText(en.state.ended.saved);
	let deletes = 0;
	alex.on('request', (r) => {
		if (r.method() === 'DELETE' && r.url().endsWith('/api/room/night/end')) deletes += 1;
	});
	await alex.getByRole('button', { name: en.state.ended.undo }).click();
	await expect(alex).toHaveURL(/\/$/);
	await expect(alex.getByText(en.toast.partyBack)).toBeVisible();
	await expect(sam).toHaveURL(/\/$/);
	expect(deletes).toBe(1);
});

test('a reload of /ended inside the window renders it from the server before the socket is up', async ({ world }) => {
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/search');
	expect((await alex.request.post('/api/room/night/end', { data: {} })).status()).toBe(200);
	await expect(sam).toHaveURL(/\/ended$/);
	await sam.reload();
	await expect(sam.locator(`${S07} h1`)).toHaveText(en.state.ended.title);
	await expect(sam.locator(S07)).toContainText(en.state.ended.byNoSongs('Alex'));
});

// ENC-GATE-6 (#2162), H-09 §11 "Ender reloads /ended": after the window the page reads GET /api/room/ended, whose
// `byMe` picks Night saved, now without Undo, for the ender, and Party's over for everyone else. A real wait: the
// server's clock is the wall clock (END_UNDO_MS, 1 min).
test('after the undo window, a reload of /ended: the ender has Night saved with no Undo, the others Party’s over', async ({
	world
}) => {
	// Known: a night ended before any turn started has no `nights` row (it is written at the first turn), so End the
	// night closes nothing, GET /api/room/ended is 404 after the window and the guard sends every phone home. #3474
	// writes the row at the close and drops this mark.
	test.fail(true, 'a night ended before its first turn has no night record, so /ended goes home after the window');
	test.setTimeout(150_000);
	const sam = await world.openPhone('Sam');
	const alex = await world.openPhone('Alex');
	await sam.goto('/search');
	await alex.goto('/search');
	expect((await alex.request.post('/api/room/night/end', { data: {} })).status()).toBe(200);
	const ended = Date.now();
	await expect(alex).toHaveURL(/\/ended$/);
	await expect(alex.getByRole('button', { name: en.state.ended.undo })).toBeVisible();
	await expect.poll(() => Date.now() - ended, { timeout: 90_000, intervals: [5_000] }).toBeGreaterThan(62_000);
	await alex.reload();
	await expect(alex).toHaveURL(/\/ended$/);
	await expect(alex.locator(`${S07} h1`)).toHaveText(en.state.ended.saved);
	await expect(alex.getByRole('button', { name: en.state.ended.undo })).toHaveCount(0);
	await sam.reload();
	await expect(sam.locator(`${S07} h1`)).toHaveText(en.state.ended.title);
	await expect(sam.locator(S07)).toContainText(en.state.ended.byNoSongs('Alex'));
});
