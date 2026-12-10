// ENC-ROOM-303 (H-03 First-run setup; D-13, D-14, D-39): /room before the party starts, on a real build, previewed
// (DL-BLD-58). The world starts no party here (`startParty: false`), so the box holds every song until Start.
// shortcut: no fixtures run in this build, so AT-02's quality matrix and AT-04's parity land with the fixture-backed
// screens, and the states come from the real box: the blocked box has no LAN (`NO_LAN`: Phones can join is Not
// ready, the hard blocker), and no maker (Making new songs is Not ready).
import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { holdStage } from '../../world/playback';
import { NO_LAN, TEST_HOST_KEY } from '../../world/core';
import { toastSaying } from '../../world/toast';

const NEXT = '[data-region="next-step"]';
const CHECKS = '[data-region="checks"]';
const row = (page: Page, id: string) => page.locator(`${CHECKS} [data-check="${id}"]`);

/** Where `el` sits against the dock, once its smooth scroll has settled: the dock's height, whether `el` reaches
 *  under it, and how far `el`'s centre is from the visible area's (0 when the page didn't scroll). */
async function aboveDock(page: Page, el: Locator): Promise<{ dock: number; under: boolean; offCentre: number }> {
	const still = () =>
		page.evaluate(async () => {
			const y = scrollY;
			await new Promise((r) => setTimeout(r, 150));
			return scrollY === y;
		});
	await expect.poll(still).toBe(true);
	return el.evaluate((node) => {
		const probe = document.body.appendChild(document.createElement('div'));
		probe.style.height = 'var(--dock-h, 0px)';
		const dock = probe.getBoundingClientRect().height;
		probe.remove();
		const r = node.getBoundingClientRect();
		const seen = innerHeight - dock;
		return {
			dock,
			under: r.bottom > seen + 1,
			offCentre: scrollY > 0 ? Math.abs((r.top + r.bottom) / 2 - seen / 2) : 0
		};
	});
}

async function openRoom(page: Page): Promise<void> {
	await page.goto('/room');
	await expect(page.locator(NEXT)).toBeVisible();
}

test.describe('previewed, blocked', () => {
	// The box has no address at all, so Phones can join stays Not ready (#5273).
	test.use({ startParty: false, coreEnv: NO_LAN });

	test('H-03-AT-05, AT-07: a hard blocker shows why and no Start; the first problem has focus; Ready rows fold', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openRoom(sam);
		const shots = process.env.FIRST_SHOTS;
		if (shots) await sam.screenshot({ path: `${shots}/h03-blocked-390.png`, fullPage: true });
		await expect(sam.locator(NEXT)).toHaveAttribute('data-step', 'blocked');
		// Lean (#3689): no reason line; the next step is "N to fix", and why is the checks' (i).
		await expect(sam.locator(`${NEXT} [data-to-fix]`)).toHaveText(/^\s*\d+ to fix\s*$/);
		await expect(sam.getByRole('button', { name: 'Start the party anyway' })).toHaveCount(0);
		await expect(sam.getByRole('button', { name: /^Start the party/ })).toHaveCount(0);
		await expect(row(sam, 'join')).toHaveAttribute('data-look', 'not-ready');
		// AT-07: focus on the first problem's first button, not the title.
		const first = sam.locator(`${CHECKS} [data-look="not-ready"], ${CHECKS} [data-look="needs-you"]`).first();
		await expect(first.locator('button, a[href]').first()).toBeFocused();
		// #3054: the first problem lands in what the Now bar and tab bar leave visible (centred when the page scrolled).
		const placed = await aboveDock(sam, first);
		expect(placed.dock).toBeGreaterThan(0);
		expect(placed.under).toBe(false);
		expect(placed.offCentre).toBeLessThan(24);
		await expect(sam.locator(`${CHECKS} [data-region="ready-fold"] summary`)).toContainText(/^\d ready$/);
		// The PR's frames at 320 and in the split view, after the checks above.
		for (const width of shots ? [320, 1280] : []) {
			await sam.setViewportSize({ width, height: width === 320 ? 568 : 800 });
			await sam.waitForTimeout(300);
			await sam.screenshot({ path: `${shots}/h03-blocked-${width}.png`, fullPage: true });
		}
	});

	test("#5274: the admin's own phone opens the box's fix in Admin, never asks the admin", async ({ world }) => {
		const ada = await world.openPhone('Ada');
		expect((await ada.request.post('/api/admin/session', { data: { key: TEST_HOST_KEY } })).status()).toBe(200);
		await openRoom(ada);
		await expect(row(ada, 'join').getByRole('link', { name: 'Open in Admin' })).toHaveAttribute(
			'href',
			'/admin/network'
		);
		await expect(row(ada, 'join')).not.toContainText("Ask the box's admin");
		// #5275: the test song row offers only Skip.
		await expect(row(ada, 'test').getByRole('button')).toHaveText(['Skip for tonight']);
		const shots = process.env.FIRST_SHOTS;
		if (shots)
			for (const id of ['join', 'test']) await row(ada, id).screenshot({ path: `${shots}/h03-admin-${id}-390.png` });
	});

	test('H-03-AT-09, AT-10: offline, Start is off with the line; Lock everything closes none of the checklist', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: [], all: true } })).ok()).toBe(true);
		const sam = await world.openPhone('Sam');
		await openRoom(sam);
		// AT-10: under Lock everything, every check action is still enabled.
		for (const b of await sam.locator(`${CHECKS} button`).all()) await expect(b).toBeEnabled();
		await sam.context().setOffline(true);
		await expect(sam.locator(`${CHECKS} [data-check="tv"] button`).first()).toBeDisabled({ timeout: 15_000 });
		await expect(sam.locator(CHECKS)).toContainText("Changes wait until you're back.");
		await sam.context().setOffline(false);
	});
});

/** Every look `id`'s row takes from now on, in order, read back with `seen`. */
async function watchLooks(page: Page, id: string): Promise<() => Promise<string[]>> {
	await page.evaluate((id) => {
		const w = window as unknown as { looks: string[] };
		const look = () => document.querySelector(`[data-region="checks"] [data-check="${id}"]`)?.getAttribute('data-look');
		w.looks = [look() ?? ''];
		new MutationObserver(() => {
			const l = look();
			if (l && l !== w.looks.at(-1)) w.looks.push(l);
		}).observe(document.querySelector('[data-region="checks"]')!, { subtree: true, attributes: true, childList: true });
	}, id);
	return () => page.evaluate(() => (window as unknown as { looks: string[] }).looks);
}

test.describe('previewed, H-04 rows (#5081, #5082)', () => {
	test.use({ startParty: false });

	test('#5081: Play the test sound holds Checking until Needs you, then focus is on Yes, I heard it', async ({
		world
	}) => {
		await world.openTv();
		const sam = await world.openPhone('Sam');
		await openRoom(sam);
		const again = row(sam, 'sound').getByRole('button', { name: en.room.check.sound.first });
		await expect(again).toBeVisible({ timeout: 15_000 });
		const seen = await watchLooks(sam, 'sound');
		await again.click();
		await expect(row(sam, 'sound')).toHaveAttribute('data-look', 'needs-you', { timeout: 10_000 });
		await expect(row(sam, 'sound').getByRole('button', { name: 'Yes, I heard it' })).toBeFocused();
		// Never back to Not ready in between.
		expect(await seen()).toEqual(['not-ready', 'checking', 'needs-you']);
	});

	test('#5081: Skip for tonight stays Skipped through the room patch, and focus never drops to <body>', async ({
		world
	}) => {
		// Sound (no TV here) is a soft check anyone may skip for the room.
		const sam = await world.openPhone('Sam');
		await openRoom(sam);
		const skip = row(sam, 'sound').getByRole('button', { name: 'Skip for tonight' });
		await expect(skip).toBeVisible();
		const seen = await watchLooks(sam, 'sound');
		await skip.click();
		await expect(toastSaying(sam, en.toast.check.skipped)).toBeVisible();
		await sam.waitForTimeout(1_500);
		expect(await seen()).toEqual(['not-ready', 'skipped']);
		expect(await sam.evaluate(() => document.activeElement !== document.body)).toBe(true);
	});
});

test("#5082: mid-song, the sound row's Play it again says the test waits for the song, not Couldn't save", async ({
	world
}) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world);
	const zed = await world.openPhone('Zed');
	await readySong(world, zed, 'caroline');
	await queueReady(zed, 'caroline');
	await world.openTv();
	await holdStage(zed);
	await openRoom(zed);
	const again = row(zed, 'sound').getByRole('button', { name: en.room.check.sound.first });
	await expect(again).toBeVisible({ timeout: 15_000 });
	await again.click();
	await expect(toastSaying(zed, en.room.sound.test.busy)).toBeVisible();
	await expect(toastSaying(zed, "Couldn't save")).toHaveCount(0);
	await worker.stop();
});

/** Both hard checks Ready: the admin gives the box a reachable address (A-14), and the TV's page pairs. Making new
 *  songs stays Not ready (no maker), a soft problem. */
async function guestsCanComeIn(world: Parameters<Parameters<typeof test>[2]>[0]['world'], page: Page): Promise<void> {
	await world.openTv();
	await world.becomeHost(page);
	const set = await page.request.put('/api/admin/network', { data: { joinOrigin: 'http://192.168.1.20:3000' } });
	expect(set.ok(), `PUT /api/admin/network answered ${set.status()}`).toBe(true);
	for (const id of ['join', 'tv']) await page.request.post(`/api/room/checks/${id}/recheck`);
}

test.describe('previewed, guests can come in', () => {
	test.use({ startParty: false });

	test('H-03-AT-06, AT-12, AT-03: Start the party anyway sends one request, toasts, lands on Discover; Back shows no Start', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await guestsCanComeIn(world, sam);
		await sam.goto('/you');
		await openRoom(sam);
		await expect(sam.locator(NEXT)).toHaveAttribute('data-step', 'soft', { timeout: 20_000 });
		await expect(sam.locator(`${NEXT} [data-to-fix]`)).toHaveText(/^\s*\d+ to fix\s*$/);
		const shots = process.env.FIRST_SHOTS;
		if (shots) await sam.screenshot({ path: `${shots}/h03-soft-390.png` });
		const starts: string[] = [];
		sam.on('request', (r) => r.url().endsWith('/api/room/start') && starts.push(r.method()));
		const anyway = sam.getByRole('button', { name: /Start the party anyway/ });
		// AT-12: two fast taps send one request.
		await anyway.dblclick();
		await expect(sam).toHaveURL(/:\d+\/$/);
		await expect(sam.locator('[data-sonner-toast][data-removed="false"]')).toContainText(en.toast.party.started);
		expect(starts).toEqual(['POST']);
		// AT-03: Back is /room in its party-on state, with no Start.
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
		await expect(sam.locator(`${CHECKS}`)).toBeVisible();
		await expect(sam.locator(`${NEXT}[data-step]`)).toHaveCount(0);
		await expect(sam.getByRole('button', { name: /Start the party/ })).toHaveCount(0);
		await sam.goForward();
		await expect(sam).toHaveURL(/:\d+\/$/);
	});

	test('H-03-AT-08: another phone starting the party takes this page to party-on in place', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await guestsCanComeIn(world, sam);
		const jo = await world.openPhone('Jo');
		await openRoom(sam);
		await openRoom(jo);
		await jo
			.getByRole('button', { name: /Start the party/ })
			.first()
			.click();
		// H-04: the party-on next step takes the place of H-03's, with no Start.
		await expect(sam.locator(`${NEXT}[data-step]`)).toHaveCount(0);
		await expect(sam.locator(NEXT)).toBeVisible();
		await expect(sam.getByRole('button', { name: /Start the party/ })).toHaveCount(0);
		await expect(sam).toHaveURL(/\/room$/);
	});

	// AT-07's second half (Back into /room focuses the title) is RoomShell's title focus, which a Back doesn't get on any
	// Room settings page today; it isn't asserted here.
	test('H-03-AT-09: offline, Start the party anyway is disabled and says why', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await guestsCanComeIn(world, sam);
		await openRoom(sam);
		const anyway = sam.getByRole('button', { name: /Start the party anyway/ });
		await expect(anyway).toBeEnabled({ timeout: 20_000 });
		await sam.context().setOffline(true);
		await expect(anyway).toBeDisabled({ timeout: 15_000 });
		await expect(sam.locator(NEXT)).toContainText("Changes wait until you're back.");
		await sam.context().setOffline(false);
	});
});
