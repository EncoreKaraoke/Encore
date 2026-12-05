// ENC-HOST-422 / ENC-HOST-425 (C-22 Take host, C-25 Become host?; D-02, D-40) over the real routes, previewed
// (DL-BLD-58), in a real room. The gallery specs (component/c22, c25) hold each sheet's views, sizes and keys; these
// hold what needs pages and a second phone: C-22's history from the hub and a guest's view of it, and C-25's two
// answers on both phones, its reload, an invite held while you're on your turn, and its expiry on the phone's clock.
// shortcut: C-22-AT-04 and C-25-AT-04 (parity) wait for the parity harness to join a phone.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { withTurn } from '../../world/turns';

const TOAST = '[data-sonner-toast][data-removed="false"]';
const CARD = '[data-region="host-card"]';
const HUB = '[data-region="room-hub-areas"]';
const take = (p: Page) => p.getByRole('dialog', { name: en.host.take.title });
const become = (p: Page) => p.getByRole('dialog', { name: 'Become the host?' });

/** `who` hands host to `to` from Host controls (C-23's sheet); unless `held`, `to`'s C-25 opens. */
async function handOver(who: Page, to: Page, name: string, held = false): Promise<void> {
	await who.goto('/room/host');
	await who.getByRole('link', { name: /^Hand over host/ }).click();
	await who
		.locator('[data-region="hand-over"]')
		.getByRole('button', { name: new RegExp(name) })
		.click();
	await expect(who.locator('[data-region="host-pending"]')).toContainText(`Waiting for ${name} to accept.`);
	if (!held) await expect(become(to)).toBeVisible();
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('C-22-AT-03: /room → Take host → /room/host; Back is /room, not the sheet; Forward is /room/host; Not now leaves history as it was', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/you');
		await sam.goto('/room');
		await expect(sam.locator(CARD)).toContainText(en.room.hostCard.noneTitle);

		// Not now takes the sheet's shallow entry back (a Back), so the page is on the entry it was on before. (The
		// browser keeps a forward entry, so `history.length` itself can't drop; the entry index is what returns.)
		const at = () =>
			sam.evaluate(
				() => (window as unknown as { navigation: { currentEntry: { index: number } } }).navigation.currentEntry.index
			);
		const before = await at();
		await sam.locator(CARD).getByRole('button', { name: en.room.hostCard.take }).click();
		await expect(take(sam)).toBeVisible();
		expect(await at()).toBe(before + 1);
		await take(sam).getByRole('button', { name: en.state.notNow }).click();
		await expect(take(sam)).toBeHidden();
		await expect(sam).toHaveURL(/\/room$/);
		expect(await at()).toBe(before);

		await sam.locator(CARD).getByRole('button', { name: en.room.hostCard.take }).click();
		await take(sam).getByRole('button', { name: en.host.take.yes }).click();
		await expect(sam).toHaveURL(/\/room\/host$/);
		await expect(sam.getByRole('heading', { level: 1, name: 'Host controls' })).toBeVisible();
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
		await expect(take(sam)).toHaveCount(0);
		await sam.goForward();
		await expect(sam).toHaveURL(/\/room\/host$/);
	});

	test('C-22-AT-05: Take host toasts with Undo; a guest sees no lock anywhere; Undo lands on /room with No host', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		await sam.goto('/room');
		await sam.locator(CARD).getByRole('button', { name: en.room.hostCard.take }).click();
		await take(sam).getByRole('button', { name: en.host.take.yes }).click();
		const toast = sam.locator(TOAST).filter({ hasText: en.toast.host.took });
		await expect(toast).toBeVisible();
		await expect(sam).toHaveURL(/\/room\/host$/);

		// The guest: Sam is the host and nothing is locked, on the hub and on its rows.
		await jo.goto('/room');
		await expect(jo.locator(CARD)).toContainText('Sam is the host');
		await expect(jo.locator(CARD)).toContainText(en.room.hostCard.nothing);
		await expect(jo.locator(HUB)).not.toContainText(en.room.shell.areaLocked);
		await expect(jo.locator('[data-region="lock-plate"]')).toHaveCount(0);

		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(sam).toHaveURL(/\/room$/);
		await expect(sam.locator(CARD)).toContainText(en.room.hostCard.noneTitle);
		await expect(jo.locator(CARD)).toContainText(en.room.hostCard.noneTitle);
	});

	test('C-25-AT-05, AT-08: Alex hands over to Sam; a reload keeps the invite; Sam accepts: the toast, the locks stay, Sam is never locked, Alex is', async ({
		world
	}) => {
		test.setTimeout(90_000);
		const alex = await world.openPhone('Alex');
		const sam = await world.openPhone('Sam');
		await sam.goto('/discover');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect(
			(await alex.request.put('/api/room/host/locks', { data: { locks: ['skip', 'settings'], all: false } })).ok()
		).toBe(true);
		await handOver(alex, sam, 'Sam');

		// AT-08: the invite rides MeView.hostInvite, so a reload opens the sheet again, still counting down.
		await sam.reload();
		await expect(become(sam)).toBeVisible();
		await expect(become(sam)).toContainText(/\d:\d\d|\d+ s/);

		await become(sam).getByRole('button', { name: 'Accept' }).click();
		await expect(sam.locator(TOAST)).toContainText(en.toast.host.youAreNow('Alex'));
		await sam.goto('/room');
		await expect(sam.locator(CARD)).toContainText("You're the host");
		await expect(sam.locator(HUB)).not.toContainText(en.room.shell.areaLocked);
		await sam.goto('/room/host');
		const skip = sam.locator('[data-region="host-locks"]').getByRole('switch', { name: /^Skip/ });
		await expect(skip).toHaveAttribute('aria-checked', 'true');

		await alex.goto('/room');
		await expect(alex.locator(CARD)).toContainText('Sam is the host');
		await expect(alex.locator(CARD)).toContainText(/Locked: skip, /);
		await expect(alex.locator(HUB).getByRole('link', { name: /^Turns/ })).toContainText(en.room.shell.areaLocked);
	});

	test('C-25-AT-06: No thanks tells Sam "Told Alex: no thanks…", and Alex "Sam said no thanks…"', async ({ world }) => {
		const alex = await world.openPhone('Alex');
		const sam = await world.openPhone('Sam');
		await sam.goto('/discover');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		await handOver(alex, sam, 'Sam');
		await become(sam).getByRole('button', { name: 'No thanks' }).click();
		await expect(become(sam)).toHaveCount(0);
		await expect(sam.locator(TOAST)).toContainText(en.toast.host.toldNo('Alex'));
		await expect(alex.locator(TOAST)).toContainText("Sam said no thanks. You're still the host.");
		await sam.goto('/room');
		await expect(sam.locator(CARD)).toContainText('Alex is the host');
	});

	test('C-25-AT-09: an invite while Sam is on /turn shows no sheet there; on Discover after, it opens', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { page: sam, worker } = await withTurn(world, 'Sam');
		try {
			const alex = await world.openPhone('Alex');
			expect((await alex.request.post('/api/room/host')).status()).toBe(200);
			await sam.goto('/turn');
			await expect(sam).toHaveURL(/\/turn$/);
			await expect(sam.locator('[data-region="turn"], [data-stand-in="turn"]').first()).toBeVisible();
			await handOver(alex, sam, 'Sam', true);
			// R4A-21: the turn's page has no C-25; the invite waits in MeView.hostInvite.
			await sam.waitForTimeout(1_500);
			await expect(become(sam)).toHaveCount(0);
			await sam.goto('/discover');
			await expect(become(sam)).toBeVisible();
		} finally {
			await worker.stop();
		}
	});

	// AT-07: the countdown and the expiry are the phone's clock (C-25 §9), so Playwright's clock moves them on: the
	// server's own 2 min need not pass.
	// One invite per test: once Sam's clock is moved on it runs ahead of the server's, so a second invite would read as
	// already gone.
	async function invited(world: World): Promise<Page> {
		const alex = await world.openPhone('Alex');
		const sam = await world.openPhone('Sam');
		await sam.clock.install();
		await sam.goto('/discover');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		await handOver(alex, sam, 'Sam');
		return sam;
	}

	test('C-25-AT-07: 2 min on with the sheet open → the Expired view, and OK closes it', async ({ world }) => {
		const sam = await invited(world);
		await sam.clock.fastForward(2 * 60_000 + 1_000);
		const k = en.host.invite;
		// The sheet stays, now titled (and so named) by its Expired view.
		const expired = sam.getByRole('dialog', { name: k.expiredTitle });
		await expect(expired.getByRole('heading', { name: k.expiredTitle })).toBeVisible();
		const body = k.expiredBody('Alex');
		await expect(expired).toContainText(body.lead + body.text);
		await expired.getByRole('button', { name: en.state.ok }).click();
		await expect(expired).toHaveCount(0);
	});

	test('C-25-AT-07: closed with × (it stays live), when it runs out one toast says so and no sheet opens', async ({
		world
	}) => {
		const sam = await invited(world);
		await become(sam).getByRole('button', { name: 'Close' }).click();
		await expect(become(sam)).toHaveCount(0);
		await sam.clock.fastForward(2 * 60_000 + 2_000);
		await expect(sam.locator(TOAST)).toContainText(en.toast.host.inviteExpired('Alex'));
		await expect(become(sam)).toHaveCount(0);
	});
});
