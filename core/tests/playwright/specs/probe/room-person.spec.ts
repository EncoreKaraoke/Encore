// ENC-ROOM-411 (C-11) and ENC-NGSET-007 a person (settings-person, -asked, -remove; AT-SET-20): /room/people/{id} on a
// real build, in a real room of real phones. In the line, the host's "Sam can" switches (#6222), Make host asked in its
// row with Undo, Remove asked in its row (no sheet, no alert: NG-069). AT-04's parity
// and AT-10's `?at=theo` form need the fixture build; this runs AT-10 on the real room, whose unknown id is the same
// server 404.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';
import { roomPageNamed } from '../../world/room-page';
import { toastSaying } from '../../world/toast';

const k = en.room.person;
const ask = en.confirm.inRow;
const PAGE = '[data-screen="C-11"]';
const removeRow = (p: Page) => p.locator(PAGE).getByRole('button', { name: k.remove, exact: true });
/** Remove asked in its row: the question and its two answers, a group named by the question. */
const confirm = (p: Page) => p.locator(`${PAGE} [data-confirm-row="open"]`);
const removeAct = (p: Page) => confirm(p).getByRole('button', { name: ask.remove('Priya').act, exact: true });
const SHOTS = process.env.C11_SHOTS;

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
	await expect(roomPageNamed(p, name)).toBeVisible();
}

/** A tap before hydration opens nothing, so it is retried until the question shows. */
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
	test('C-11-AT-05, AT-09: In the line; Remove asks in its row, Cancel and Esc put it back; Remove: the toast, the line, S-08 on her phone, and Undo brings her back', async ({
		world
	}) => {
		test.setTimeout(150_000);
		const worker = await startFakeWorker(world);
		const sam = await world.openPhone('Sam');
		const priya = await priyaWithTurns(world, sam);
		const id = await idOf(sam, 'Priya');
		expect((await people(sam)).find((x) => x.id === id)?.songs).toBe(2);
		await openPerson(sam, id, 'Priya');
		// Her two songs, in the line's order, with each one's place.
		const line = sam.locator(`${PAGE} [data-region="person-line"]`);
		await expect(line.getByText(en.search.row.inLine, { exact: true })).toBeVisible();
		await expect(line.locator('[data-turn]')).toHaveCount(2);
		if (SHOTS) await sam.screenshot({ path: `${SHOTS}/c11-line-390.png` });

		await askRemove(sam);
		await expect(confirm(sam)).toHaveAccessibleName(ask.remove('Priya').ask);
		await expect(confirm(sam).getByRole('button', { name: en.state.cancel })).toBeFocused();
		await sam.keyboard.press('Escape');
		await expect(confirm(sam)).toBeHidden();
		await expect(removeRow(sam)).toBeFocused();
		await askRemove(sam);
		await confirm(sam).getByRole('button', { name: en.state.cancel }).click();
		await expect(removeRow(sam)).toBeFocused();
		await expect(sam.getByRole('alertdialog')).toHaveCount(0);

		await askRemove(sam);
		await removeAct(sam).click();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await expect(toastSaying(sam, k.toastRemoved('Priya'))).toBeVisible();
		await expect(sam.locator('[data-screen="C-10"] [data-person]').filter({ hasText: 'Priya' })).toHaveCount(0);
		await expect(priya).toHaveURL(/\/removed$/, { timeout: 10_000 });
		expect((await people(sam)).some((x) => x.id === id)).toBe(false);

		await toastSaying(sam, k.toastRemoved('Priya')).getByRole('button', { name: en.toast.undo }).click();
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
		await removeAct(sam).click();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
		await sam.goForward();
		await expect(sam).toHaveURL(/\/room\/people$/);
		await sam.goForward();
		await sam.waitForTimeout(500);
		await expect(sam).toHaveURL(/\/room\/people$/);
	});

	test('AT-SET-20: as host, Make host waits in its row as "Asked Priya to host" with Undo, which takes the invite back', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await world.openPhone('Priya');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		const id = await idOf(sam, 'Priya');
		await openPerson(sam, id, 'Priya');
		await expect(sam.locator(`${PAGE} [data-region="person-actions"]`)).toContainText(k.remove);
		if (SHOTS) await sam.screenshot({ path: `${SHOTS}/c11-person-390.png` });
		const make = sam.locator(PAGE).getByRole('button', { name: k.makeHost, exact: true });
		const pending = sam.locator(`${PAGE} [data-pending-row]`);
		await expect(async () => {
			await make.click();
			await expect(pending).toBeVisible({ timeout: 2_000 });
		}).toPass({ timeout: 15_000 });
		await expect(pending).toContainText(ask.askedHost('Priya'));
		// It waits here: no sheet, no Host controls page.
		await expect(sam).toHaveURL(new RegExp(`/room/people/${id}$`));
		await expect(sam.getByRole('dialog')).toHaveCount(0);
		// The invite is the server's: a reload still shows it waiting.
		await sam.reload();
		await expect(pending).toContainText(ask.askedHost('Priya'), { timeout: 10_000 });
		if (SHOTS) await sam.screenshot({ path: `${SHOTS}/c11-asked-390.png` });

		await pending.getByRole('button', { name: en.toast.undo }).click();
		await expect(make).toBeVisible();
		await sam.reload();
		await expect(make).toBeVisible({ timeout: 10_000 });
		await expect(pending).toHaveCount(0);
	});

	test('#6222: as host, "Priya can" Skip opens her skip through the lock, survives a reload, and turns off again', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const priya = await world.openPhone('Priya');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		const locks = { locks: ['skip', 'sound'], all: false };
		expect((await sam.request.put('/api/room/host/locks', { data: locks })).ok()).toBe(true);
		const id = await idOf(sam, 'Priya');
		// Her own `me`, as the server decides it: an empty PATCH answers it unchanged (one write each, under the cap).
		type Me = { data: { capabilities: Record<string, string> } };
		const caps = async () =>
			((await (await priya.request.patch('/api/me', { data: {} })).json()) as Me).data.capabilities;
		const saved = () => sam.waitForResponse((r) => r.url().endsWith(`/api/room/people/${id}/grants`) && r.ok());
		expect(await caps()).toMatchObject({ skip: 'locked', sound: 'locked' });

		await openPerson(sam, id, 'Priya');
		const group = sam.locator(`${PAGE} [data-region="person-grants"]`);
		await expect(group).toContainText(k.can('Priya'));
		const skip = group.getByRole('switch', { name: en.host.control.skip.label });
		const sound = group.getByRole('switch', { name: en.host.control.sound.label });
		await expect(skip).not.toBeChecked();
		await expect(sound).not.toBeChecked();
		// A tap before hydration does nothing, so wait for the page to be live first.
		await sam.waitForLoadState('networkidle');
		const on = saved();
		await skip.click();
		await on;
		await expect(skip).toBeChecked();
		expect(await caps()).toMatchObject({ skip: 'yes', sound: 'locked' });
		if (SHOTS) await sam.screenshot({ path: `${SHOTS}/c11-can-390.png` });
		// The server's: a reload still has it on.
		await sam.reload();
		await expect(skip).toBeChecked({ timeout: 10_000 });
		await expect(sound).not.toBeChecked();

		// Priya is no host: her own PUT is refused, and Sam's page has no "can" group on her phone.
		const self = await priya.request.put(`/api/room/people/${id}/grants`, { data: { controls: ['skip', 'sound'] } });
		expect(self.status()).toBe(403);
		await openPerson(priya, await idOf(priya, 'Sam'), 'Sam');
		await expect(priya.locator(`${PAGE} [data-region="person-grants"]`)).toHaveCount(0);

		await sam.waitForLoadState('networkidle');
		const off = saved();
		await skip.click();
		await off;
		await expect(skip).not.toBeChecked();
		expect(await caps()).toMatchObject({ skip: 'locked', sound: 'locked' });
	});

	test('C-11-AT-07: your own page has no Remove; its Host row offers Take host', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openPerson(sam, await idOf(sam, 'Sam'), 'Sam');
		await expect(removeRow(sam)).toHaveCount(0);
		await expect(sam.locator(`${PAGE} [data-pending-row]`)).toHaveCount(0);
		const take = sam.locator(PAGE).getByRole('link', { name: new RegExp(en.host.take.yes) });
		await expect(take).toBeVisible();
		// It opens C-22 over the page, as the hub's row does.
		await take.click();
		await expect(sam.getByRole('dialog')).toBeVisible();
		await expect(sam).toHaveURL(/\/room\/people\//);
	});

	test('C-11 §4: the host’s own page has its Host controls row and no Make host', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		await openPerson(sam, await idOf(sam, 'Sam'), 'Sam');
		await expect(sam.locator(PAGE).getByRole('link', { name: new RegExp(en.host.ctl.title) })).toBeVisible();
		await expect(sam.locator(PAGE).getByRole('button', { name: k.makeHost })).toHaveCount(0);
	});

	test('C-11-AT-08: locked by Alex, the plate and Remove off; offline, Remove off and S-01', async ({ world }) => {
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
		// Not the host: no Make host.
		await expect(sam.locator(PAGE).getByRole('button', { name: k.makeHost })).toHaveCount(0);

		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: false } })).ok()).toBe(true);
		await expect(removeRow(sam)).toBeEnabled();
		await sam.waitForLoadState('networkidle');
		await sam.context().setOffline(true);
		await expect(removeRow(sam)).toBeDisabled({ timeout: 6_000 });
		await expect(sam.locator('[data-region="conn-banner"]')).toBeVisible({ timeout: 6_000 });
		// #6335: Remove says why and a tap toasts it, asking nothing (S-01 §6).
		await expect(removeRow(sam)).toHaveAttribute('aria-disabled', 'true');
		await expect(removeRow(sam)).toHaveAccessibleDescription(new RegExp(`^${en.state.conn.tapToast}$`));
		await removeRow(sam).click({ force: true });
		await expect(toastSaying(sam, en.state.conn.tapToast)).toBeVisible();
		await expect(sam.locator(`${PAGE} [data-confirm-row="open"]`)).toHaveCount(0);
		await sam.context().setOffline(false);
	});

	test('C-11-AT-10: an id nobody has is S-03, a 404', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		const res = await sam.goto('/room/people/nobody');
		expect(res?.status()).toBe(404);
		await expect(sam.locator('[data-screen="S-03"]')).toBeVisible();
	});

	test('C-11-AT-01: at 320 × 640 Remove from the room ends above the Now bar', async ({ world }) => {
		// The room's TV on, so the Now bar is its usual two lines, not "The TV is reconnecting".
		await world.openTv();
		const sam = await world.openPhone('Sam');
		await world.openPhone('Priya');
		await sam.setViewportSize({ width: 320, height: 640 });
		await openPerson(sam, await idOf(sam, 'Priya'), 'Priya');
		// §10: in view without scrolling. The Now bar is fixed over the page's foot, which toBeInViewport doesn't see, so
		// the whole row's box must end above the bar's top.
		const row = (await removeRow(sam).boundingBox())!;
		const bar = (await sam.locator('[data-region="nowbar"]').boundingBox())!;
		expect(row.y + row.height, 'Remove from the room ends above the Now bar').toBeLessThanOrEqual(bar.y);
	});

	test('C-11-AT-02: quality() on the page and Remove asked, at every size', async ({ world }) => {
		test.setTimeout(150_000);
		const sam = await world.openPhone('Sam');
		await world.openPhone('Priya');
		const id = await idOf(sam, 'Priya');
		await watchQuality(sam);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const) {
			await sam.setViewportSize({ width, height });
			await openPerson(sam, id, 'Priya');
			const at = `${width}`;
			// The wide shell's own brand, as G-36's.
			const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
			expect(await quality(sam, opts), `${at}, page`).toEqual([]);
			await askRemove(sam);
			await sam.waitForTimeout(400);
			expect(await quality(sam, opts), `${at}, asked`).toEqual([]);
			if (SHOTS) await sam.screenshot({ path: `${SHOTS}/c11-remove-${width}.png` });
			await confirm(sam).getByRole('button', { name: en.state.cancel }).click();
			await expect(confirm(sam)).toBeHidden();
		}
	});
});
