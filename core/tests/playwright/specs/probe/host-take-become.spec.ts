// ENC-HOST-422 / ENC-HOST-425 (C-22 Take host, C-25 Become host?; D-02, D-40) over the real routes, previewed
// (DL-BLD-58), in a real room. The gallery specs (component/c22, c25) hold each sheet's views, sizes and keys; these
// hold what needs pages and a second phone: C-22's history from the hub and a guest's view of it, and C-25's two
// answers on both phones, its reload, an invite held while you're on your turn, and its expiry on core's clock with
// the phone's clock set off it.
// shortcut: C-22-AT-04 and C-25-AT-04 (parity) wait for the parity harness to join a phone.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { withTurn } from '../../world/turns';

const TOAST = '[data-sonner-toast][data-removed="false"]';
// ENC-NGSET-003's Room settings: the host row (someone else hosts) or the Take host row (no one does) on top, Lock
// everything for the host, and the room group.
const PAGE = '[data-region="room-settings"]';
const HUB = '[data-region="room-group"]';
const takeRow = (p: Page) => p.locator(PAGE).getByRole('button', { name: en.host.take.yes }).first();
const hostRow = (p: Page) => p.locator(`${PAGE} [data-pending-row]`).first();
const lockAll = (p: Page) => p.locator(PAGE).getByRole('switch', { name: en.host.ctl.allLabel });
/** No host: the Take host row, and no host row over it. */
async function noHost(p: Page): Promise<void> {
	await expect(takeRow(p)).toBeVisible();
	await expect(p.locator(`${PAGE} [data-pending-row]`)).toHaveCount(0);
}
const take = (p: Page) => p.getByRole('dialog', { name: en.host.take.title });
const become = (p: Page) => p.getByRole('dialog', { name: 'Become the host?' });

const PERSON = '[data-screen="C-11"]';
/** `who` hands host to `to` with Make host on `to`'s person page (ENC-NGSET-008); unless `held`, `to`'s C-25 opens. */
async function handOver(who: Page, to: Page, name: string, held = false): Promise<void> {
	type Row = { id: string; displayName: string };
	const { here, away } = (await (await who.request.get('/api/people')).json()) as { here: Row[]; away: Row[] };
	const id = [...here, ...away].find((x) => x.displayName === name)!.id;
	await who.goto(`/room/people/${id}`);
	const make = who.locator(PERSON).getByRole('button', { name: en.room.person.makeHost, exact: true });
	const pending = who.locator(`${PERSON} [data-pending-row]`);
	// A tap before hydration does nothing, so it is retried until the row waits.
	await expect(async () => {
		await make.click();
		await expect(pending).toBeVisible({ timeout: 2_000 });
	}).toPass({ timeout: 15_000 });
	await expect(pending).toContainText(en.confirm.inRow.askedHost(name));
	if (!held) await expect(become(to)).toBeVisible();
}

test.describe('previewed', () => {
	test('C-22-AT-03: /room → Take host → /room/host; Back is /room, not the sheet; Forward is /room/host; Not now leaves history as it was', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		// Someone else is here, so Take host asks first (#5279).
		await world.openPhone('Jo');
		await sam.goto('/you');
		await sam.goto('/room');
		await noHost(sam);

		// Not now takes the sheet's shallow entry back (a Back), so the page is on the entry it was on before. (The
		// browser keeps a forward entry, so `history.length` itself can't drop; the entry index is what returns.)
		const at = () =>
			sam.evaluate(
				() => (window as unknown as { navigation: { currentEntry: { index: number } } }).navigation.currentEntry.index
			);
		const before = await at();
		await takeRow(sam).click();
		await expect(take(sam)).toBeVisible();
		expect(await at()).toBe(before + 1);
		await take(sam).getByRole('button', { name: en.state.notNow }).click();
		await expect(take(sam)).toBeHidden();
		await expect(sam).toHaveURL(/\/room$/);
		expect(await at()).toBe(before);

		await takeRow(sam).click();
		await take(sam).getByRole('button', { name: en.host.take.yes }).click();
		await expect(sam).toHaveURL(/\/room\/host$/);
		await expect(sam.getByRole('heading', { level: 1, name: en.room.hub.who })).toBeVisible();
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
		await expect(take(sam)).toHaveCount(0);
		await sam.goForward();
		await expect(sam).toHaveURL(/\/room\/host$/);
	});

	test('#5279: alone in the room, Take host takes it at once, toasts with Undo, and stays on /room', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await takeRow(sam).click();
		await expect(sam.locator(TOAST).filter({ hasText: en.host.take.youTitle })).toBeVisible();
		await expect(take(sam)).toHaveCount(0);
		await expect(sam).toHaveURL(/\/room$/);
		await expect(lockAll(sam)).toBeVisible();
	});

	test('C-22-AT-05: Take host toasts with Undo; a guest sees no lock anywhere; Undo lands on /room with No host', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const jo = await world.openPhone('Jo');
		await sam.goto('/room');
		await takeRow(sam).click();
		await take(sam).getByRole('button', { name: en.host.take.yes }).click();
		const toast = sam.locator(TOAST).filter({ hasText: en.host.take.youTitle });
		await expect(toast).toBeVisible();
		await expect(sam).toHaveURL(/\/room\/host$/);

		// The guest: Sam is the host and nothing is locked, on the hub and on its rows.
		await jo.goto('/room');
		await expect(hostRow(jo)).toContainText('Sam is the host');
		await expect(hostRow(jo)).toContainText(en.host.ctl.nothingLocked);
		await expect(jo.locator(HUB)).not.toContainText(en.host.locked.tag);
		await expect(jo.locator('[data-region="lock-plate"]')).toHaveCount(0);

		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(sam).toHaveURL(/\/room$/);
		await noHost(sam);
		await noHost(jo);
	});

	test('C-25-AT-05, AT-08: Alex hands over to Sam; a reload keeps the invite; Sam accepts: the toast, the locks stay, Sam is never locked, Alex is', async ({
		world
	}) => {
		test.setTimeout(90_000);
		const alex = await world.openPhone('Alex');
		const sam = await world.openPhone('Sam');
		await sam.goto('/');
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
		// Alex, still on Sam's person page, hears the accept (no page says it itself now).
		await expect(alex.locator(TOAST)).toContainText(en.notice.hostNow({ by: 'Sam' }));
		await sam.goto('/room');
		await expect(lockAll(sam)).toBeVisible();
		await expect(sam.locator(HUB)).not.toContainText(en.host.locked.tag);
		await sam.goto('/room/host');
		const skip = sam.locator('[data-region="host-locks"]').getByRole('group', { name: 'Skip', exact: true });
		await expect(skip.getByRole('radio', { name: en.singer.host })).toHaveAttribute('aria-checked', 'true');

		await alex.goto('/room');
		await expect(hostRow(alex)).toContainText('Sam is the host');
		await expect(hostRow(alex)).toContainText('2 locked');
		await expect(alex.locator(HUB).getByRole('link', { name: /^Turns/ })).toContainText(en.host.locked.tag);
	});

	test('C-25-AT-06: No thanks tells Sam "Told Alex: no thanks…", and Alex "Sam said no thanks…"', async ({ world }) => {
		const alex = await world.openPhone('Alex');
		const sam = await world.openPhone('Sam');
		await sam.goto('/');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		await handOver(alex, sam, 'Sam');
		await become(sam).getByRole('button', { name: 'No thanks' }).click();
		await expect(become(sam)).toHaveCount(0);
		await expect(sam.locator(TOAST)).toContainText(en.toast.host.toldNo('Alex'));
		await expect(alex.locator(TOAST)).toContainText(en.toast.host.declined('Sam'));
		await sam.goto('/room');
		await expect(hostRow(sam)).toContainText('Alex is the host');
	});

	test('C-25-AT-09: an invite while Sam is on /turn shows no sheet there; on Discover after, it opens', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { page: sam, worker } = await withTurn(world, 'Sam', { waiting: true });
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
			await sam.goto('/');
			await expect(become(sam)).toBeVisible();
		} finally {
			await worker.stop();
		}
	});
});

// AT-07 on core's clock (#3744): the countdown and the expiry are core's, so these wait for core's own expiry in real
// time, with Sam's phone set 30 s ahead of core or 30 s behind. A fixtures build shortens the invite to 20 s
// (`ENCORE_HOST_INVITE_MS`); this test's own clock is core's (one host).
test.describe("C-25-AT-07, core's clock", () => {
	const LIFE_MS = 20_000;
	const SKEW_MS = 30_000;
	test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_HOST_INVITE_MS: String(LIFE_MS) } });
	const k = en.host.invite;
	const expiredView = (p: Page) => p.getByRole('dialog', { name: k.expiredTitle });

	/** Alex, the host, hands over to Sam (whose phone runs `skewMs` off core's) over the API; Sam's sheet opens. */
	async function invited(world: World, skewMs: number): Promise<{ sam: Page; endsAt: number }> {
		const alex = await world.openPhone('Alex');
		const sam = await world.openPhone('Sam');
		await sam.clock.install({ time: Date.now() + skewMs });
		await sam.goto('/');
		const me = (await (await sam.request.get('/api/me')).json()) as { singer: { id: string } };
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		const res = await alex.request.post('/api/room/host/handover', { data: { to: me.singer.id } });
		expect(res.status()).toBe(200);
		const { invite } = ((await res.json()) as { data: { invite: { expiresAt: string } } }).data;
		await expect(become(sam)).toBeVisible();
		return { sam, endsAt: Date.parse(invite.expiresAt) };
	}

	/** The chip's m:ss against what is left by core's clock, once a second until 2.5 s before the end; the samples
	 *  (`core's s left=shown`) go in the test's annotations. */
	async function chipTracksCore(sam: Page, endsAt: number): Promise<void> {
		const chip = become(sam).getByRole('timer');
		const left = async () => {
			const [m, s] = (await chip.innerText()).trim().split(':').map(Number);
			return m! * 60 + s!;
		};
		const due = () => Math.ceil((endsAt - Date.now()) / 1000);
		// Once the socket's first `hb` answer puts the phone on core's clock.
		await expect.poll(async () => Math.abs((await left()) - due()), { timeout: 5_000 }).toBeLessThanOrEqual(1);
		const samples: string[] = [];
		while (endsAt - Date.now() > 2_500) {
			const want = due();
			const got = await left();
			samples.push(`${want}=${got}`);
			expect(got, `${want} s left by core's clock`).toBeGreaterThanOrEqual(want - 1);
			expect(got, `${want} s left by core's clock`).toBeLessThanOrEqual(want + 1);
			await sam.waitForTimeout(1_000);
		}
		test.info().annotations.push({ type: 'chip samples (core s left = shown)', description: samples.join(' ') });
		console.log(`chip ${test.info().title.slice(0, 40)}: ${samples.join(' ')}`);
	}

	for (const [skew, label] of [
		[SKEW_MS, 'ahead'],
		[-SKEW_MS, 'behind']
	] as const)
		test(`C-25-AT-07: phone 30 s ${label}, the sheet open: the chip counts core's 20 s, the Expired view comes at core's end, and OK closes it`, async ({
			world
		}) => {
			test.setTimeout(60_000);
			const { sam, endsAt } = await invited(world, skew);
			await chipTracksCore(sam, endsAt);
			// Still the invite up to core's end: ahead, the phone's own clock passed it 30 s ago.
			await expect(become(sam)).toBeVisible();
			// Behind, core clearing it at its end is its expiry, not a cancel: the sheet stays for its Expired view.
			await expect(expiredView(sam).getByRole('heading', { name: k.expiredTitle })).toBeVisible({ timeout: 6_000 });
			expect(Date.now(), 'the Expired view before core ended the invite').toBeGreaterThanOrEqual(endsAt - 1_000);
			await expect(expiredView(sam).getByRole('button', { name: k.accept })).toHaveCount(0);
			await expiredView(sam).getByRole('button', { name: en.state.ok }).click();
			await expect(expiredView(sam)).toHaveCount(0);
		});

	for (const [skew, label] of [
		[SKEW_MS, 'ahead'],
		[-SKEW_MS, 'behind']
	] as const)
		test(`C-25-AT-07: phone 30 s ${label}, closed with × (it stays live): at core's end one toast says it expired, and no sheet opens`, async ({
			world
		}) => {
			test.setTimeout(60_000);
			const { sam, endsAt } = await invited(world, skew);
			await become(sam).getByRole('button', { name: 'Close', exact: true }).click();
			await expect(become(sam)).toHaveCount(0);
			const toast = sam.locator(TOAST).filter({ hasText: en.toast.host.inviteExpired('Alex') });
			// Ahead, nothing before core's end.
			await sam.waitForTimeout(Math.max(0, endsAt - 3_000 - Date.now()));
			await expect(toast).toHaveCount(0);
			// Behind, core clearing it at its end is still a timeout: the toast.
			await expect(toast).toBeVisible({ timeout: 8_000 });
			expect(Date.now(), 'the toast before core ended the invite').toBeGreaterThanOrEqual(endsAt - 2_000);
			await expect(toast).toHaveCount(1);
			await expect(become(sam)).toHaveCount(0);
			await expect(expiredView(sam)).toHaveCount(0);
		});
});
