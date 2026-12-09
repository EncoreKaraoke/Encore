// ENC-ROOM-411 (C-11): Person at /room/people/{id} on a real build, previewed (DL-BLD-58), in a real room of real
// phones. shortcut: AT-04's parity and AT-10's `?at=theo` form need the fixture build; this runs AT-10 on the real
// room, whose unknown id is the same server 404.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';

const k = en.room.person;
const PAGE = '[data-screen="C-11"]';
const removeRow = (p: Page) => p.locator(PAGE).getByRole('button', { name: new RegExp(`^${k.remove}`) });
const confirm = (p: Page) => p.getByRole('alertdialog');
const TOAST = '[data-sonner-toast][data-removed="false"]';

type Row = { id: string; displayName: string; songs: number };
/** Everyone in the room, here or away (a page load can leave a phone away for a moment). */
async function people(p: Page): Promise<Row[]> {
	const { here, away } = (await (await p.request.get('/api/people')).json()) as { here: Row[]; away: Row[] };
	return [...here, ...away];
}
async function idOf(p: Page, name: string): Promise<string> {
	return (await people(p)).find((x) => x.displayName === name)!.id;
}

async function openPerson(p: Page, id: string, name: string): Promise<void> {
	await p.goto(`/room/people/${id}`);
	await expect(p.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** Enter on Remove opens the confirm; a tap before hydration opens nothing, so it is retried until it shows. */
async function askRemove(p: Page): Promise<void> {
	await expect(async () => {
		await removeRow(p).click();
		await expect(confirm(p)).toBeVisible({ timeout: 1_000 });
	}).toPass({ timeout: 15_000 });
}

// A long song first, so Priya's two stay queued while the test runs.
test.use({ demoLibrary: [[...DEMO_LIBRARY, { file: 'long-night.wav', seconds: 120, hz: [196] }], { scope: 'test' }] });

async function priyaWithTurns(world: World, sam: Page): Promise<Page> {
	const priya = await world.openPhone('Priya');
	for (const q of ['night', 'caroline', 'bohemian']) await readySong(world, priya, q);
	await queueReady(sam, 'night');
	await queueReady(priya, 'caroline');
	await queueReady(priya, 'bohemian');
	// A new-look page, which takes `room.removed-you` to S-08 (the old Browse doesn't).
	await priya.goto('/search');
	return priya;
}

test.describe('previewed', () => {
	test('C-11-AT-05, AT-09: Enter on Remove opens Confirm on its title, Esc returns; Remove: the toast, the line, S-08 on her phone, and Undo brings her back', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const worker = await startFakeWorker(world);
		const sam = await world.openPhone('Sam');
		const priya = await priyaWithTurns(world, sam);
		const id = await idOf(sam, 'Priya');
		expect((await people(sam)).find((x) => x.id === id)?.songs).toBe(2);
		await openPerson(sam, id, 'Priya');

		await askRemove(sam);
		await sam.keyboard.press('Escape');
		await expect(confirm(sam)).toBeHidden();
		await removeRow(sam).focus();
		await sam.keyboard.press('Enter');
		await expect(confirm(sam).getByRole('heading', { name: k.confirmTitle('Priya') })).toBeFocused();
		await expect(confirm(sam)).toContainText(k.confirmBody('Priya'));
		await sam.keyboard.press('Escape');
		await expect(confirm(sam)).toBeHidden();
		await expect(removeRow(sam)).toBeFocused();

		await askRemove(sam);
		await confirm(sam).getByRole('button', { name: k.confirmYes, exact: true }).click();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await expect(sam.locator(TOAST)).toContainText(k.toastRemoved('Priya'));
		await expect(sam.locator('[data-screen="C-10"] [data-person]').filter({ hasText: 'Priya' })).toHaveCount(0);
		await expect(priya).toHaveURL(/\/removed$/, { timeout: 10_000 });
		expect((await people(sam)).some((x) => x.id === id)).toBe(false);

		await sam.locator(TOAST).getByRole('button', { name: 'Undo' }).click();
		await expect(sam.locator('[data-screen="C-10"] [data-person]').filter({ hasText: 'Priya' })).toHaveCount(1, {
			timeout: 10_000
		});
		await expect.poll(async () => (await people(sam)).find((x) => x.id === id)?.songs ?? 0).toBe(2);
		await worker.stop();
	});

	test('C-11-AT-03 (QA-11): C-10 → Priya → Remove lands on /room/people; Back goes to the page before C-10, Forward never reopens her', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Priya');
		const id = await idOf(sam, 'Priya');
		await sam.goto('/room');
		await sam.locator('a[href="/room/people"]:visible').first().click();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await sam.locator(`[data-person="${id}"] a`).click();
		await expect(sam).toHaveURL(new RegExp(`/room/people/${id}$`));
		await askRemove(sam);
		await confirm(sam).getByRole('button', { name: k.confirmYes, exact: true }).click();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
		await sam.goForward();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await sam.goForward();
		await sam.waitForTimeout(500);
		await expect(sam).toHaveURL(/\/room\/people$/);
	});

	test('C-11-AT-06: as host, Make host sends the invite, toasts and lands on /room/host; back on Priya it waits', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Priya');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		const id = await idOf(sam, 'Priya');
		await openPerson(sam, id, 'Priya');
		// Disabled, the row is an `a` with no href, so not a link role.
		const make = sam.locator(`${PAGE} a`, { hasText: k.makeHost });
		await expect(async () => {
			await make.click();
			await expect(sam).toHaveURL(/\/room\/host$/, { timeout: 2_000 });
		}).toPass({ timeout: 15_000 });
		await expect(sam.locator(TOAST)).toContainText(en.toast.host.inviteSent('Priya'));
		await sam.goBack();
		await expect(sam).toHaveURL(new RegExp(`/room/people/${id}$`));
		await expect(make).toHaveAttribute('aria-disabled', 'true');
		await expect(make).toContainText(en.host.ctl.handWaiting);
		const shots = process.env.C11_SHOTS;
		if (shots) await sam.screenshot({ path: `${shots}/c11-host-waiting-390.png` });
	});

	test('C-11-AT-07: your own page has no Remove; the You group offers Take host', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openPerson(sam, await idOf(sam, 'Sam'), 'Sam');
		await expect(removeRow(sam)).toHaveCount(0);
		await expect(sam.locator(PAGE)).toContainText(k.here);
		// The prototype's chip and its one Host row: Take host with no hint (lean), no card.
		await expect(sam.locator(`${PAGE} [data-region="person-head"]`)).toContainText('Sam (you)');
		const take = sam.locator(PAGE).getByRole('link', { name: new RegExp(en.room.sheet.takeHost) });
		await expect(take).toBeVisible();
		const shots = process.env.C11_SHOTS;
		if (shots) await sam.screenshot({ path: `${shots}/c11-you-390.png` });
		// It opens C-22 over the page, as the hub's row does.
		await take.click();
		await expect(sam.getByRole('dialog')).toBeVisible();
		await expect(sam).toHaveURL(/\/room\/people\//);
	});

	test('C-11 §4: the host’s own page says HOST once, on the name chip; the Host row has no badge', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		await openPerson(sam, await idOf(sam, 'Sam'), 'Sam');
		const head = sam.locator(`${PAGE} [data-region="person-head"]`);
		await expect(head.getByText(en.singer.host, { exact: true })).toBeVisible();
		// (The split view's hidden area list has a Host heading of its own; only what's on screen counts.)
		await expect(sam.locator(PAGE).getByText(en.singer.host, { exact: true }).filter({ visible: true })).toHaveCount(1);
		// The row is there (its helper reads the lock count), with no HOST tag of its own.
		await expect(sam.locator(PAGE).getByRole('link', { name: new RegExp(en.room.sheet.hostControls) })).toBeVisible();
		await expect(sam.locator(PAGE).getByText(en.room.hostTag, { exact: true }).filter({ visible: true })).toHaveCount(
			0
		);
		const shots = process.env.C11_SHOTS;
		if (shots)
			for (const width of [320, 390]) {
				await sam.setViewportSize({ width, height: 640 });
				await sam.waitForTimeout(300);
				await sam.screenshot({ path: `${shots}/c11-host-you-${width}.png` });
			}
	});

	test('C-11-AT-08: locked by Alex, the plate and Remove disabled; offline, Remove disabled and S-01', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		const sam = await world.openPhone('Sam');
		await world.openPhone('Priya');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['people'], all: false } })).ok()).toBe(
			true
		);
		const id = await idOf(sam, 'Priya');
		await openPerson(sam, id, 'Priya');
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toContainText('Alex is the host');
		await expect(removeRow(sam)).toBeDisabled();

		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: false } })).ok()).toBe(true);
		await expect(removeRow(sam)).toBeEnabled();
		await sam.waitForLoadState('networkidle');
		await sam.context().setOffline(true);
		await expect(removeRow(sam)).toBeDisabled({ timeout: 6_000 });
		await expect(sam.locator('[data-region="conn-banner"]')).toBeVisible({ timeout: 6_000 });
		await sam.context().setOffline(false);
	});

	test('C-11-AT-10: an id nobody has is S-03, a 404', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		const res = await sam.goto('/room/people/nobody');
		expect(res?.status()).toBe(404);
		await expect(sam.locator('[data-screen="S-03"]')).toBeVisible();
	});

	test('C-11-AT-01: at 320 × 640 and 130 % Remove from the room ends above the Now bar', async ({ world }) => {
		// The room's TV on, so the Now bar is its usual two lines, not "The TV is reconnecting".
		await world.openTv();
		const sam = await world.openPhone('Sam');
		await world.openPhone('Priya');
		await sam.setViewportSize({ width: 320, height: 640 });
		// Bigger text the way the phone sets it, so the page loads at 130 % from its first paint.
		await sam.evaluate(() => {
			const d = JSON.parse(localStorage.getItem('enc-device') ?? '{}') as Record<string, unknown>;
			localStorage.setItem('enc-device', JSON.stringify({ ...d, v: 1, textSize: 130 }));
		});
		await openPerson(sam, await idOf(sam, 'Priya'), 'Priya');
		await expect(sam.locator('html')).toHaveAttribute('data-text', '130');
		// §10: in view without scrolling. The Now bar is fixed over the page's foot, which toBeInViewport doesn't see, so
		// the whole row's box must end above the bar's top.
		const row = (await removeRow(sam).boundingBox())!;
		const bar = (await sam.locator('[data-region="nowbar"]').boundingBox())!;
		expect(row.y + row.height, 'Remove from the room ends above the Now bar').toBeLessThanOrEqual(bar.y);
		const shots = process.env.C11_SHOTS;
		if (shots) await sam.screenshot({ path: `${shots}/c11-at01-p320-t130.png` });
	});

	test('C-11-AT-02: quality() on the page and Confirm at every size, 100 and 130 %', async ({ world }) => {
		test.setTimeout(150_000);
		const sam = await world.openPhone('Sam');
		await world.openPhone('Priya');
		const id = await idOf(sam, 'Priya');
		await watchQuality(sam);
		const shots = process.env.C11_SHOTS;
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const)
			for (const text of [false, true]) {
				await sam.setViewportSize({ width, height });
				await openPerson(sam, id, 'Priya');
				await sam.evaluate((big) => {
					if (big) document.documentElement.dataset.text = '130';
					else delete document.documentElement.dataset.text;
				}, text);
				const at = `${width} at ${text ? 130 : 100} %`;
				// The wide shell's own brand, as G-36's.
				const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
				expect(await quality(sam, opts), `${at}, page`).toEqual([]);
				if (shots) await sam.screenshot({ path: `${shots}/c11-${width}-t${text ? 130 : 100}.png` });
				await askRemove(sam);
				await sam.waitForTimeout(400);
				expect(await quality(sam, opts), `${at}, Confirm`).toEqual([]);
				if (shots) await sam.screenshot({ path: `${shots}/c11-confirm-${width}-t${text ? 130 : 100}.png` });
				await sam.keyboard.press('Escape');
				await expect(confirm(sam)).toBeHidden();
			}
	});
});
