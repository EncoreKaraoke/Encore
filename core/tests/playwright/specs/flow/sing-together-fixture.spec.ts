// G-28 on an ENCORE_FIXTURES=1 build (#2692): `/duet/islands?at=theo`'s Who with names the people here, and
// `state=invite` gives Sam Priya's invite to answer at `/duet/islands?invite=t-priya`. An unknown song is S-03.
// The fixture room reaches open sockets only (D-32), and a real-room frame after a load resyncs the phone, so each
// check loads the state again and starts over when that happens (as youre-up.spec.ts does). A check that moves the
// page (a pick, the drawer) starts each try from a fresh load of its path, as after-song.spec.ts's G-24-AT-06 does.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom, type Surface } from '../../world/flow-room';

const WHO = '[data-region="duet-sheet"]';
const INVITE = '[data-region="duet-invite"]';
const QUICK = { timeout: 3_000 };

/** Loads the state and runs `check` until it passes. With `fresh`, each try starts from a fresh load of its path: a
 *  try a resync cut short leaves the page wherever it got to (the drawer up, the pick made), and the next try's first
 *  step would never find its way back. */
async function whileShowing(
	room: FlowRoom,
	state: string | undefined,
	check: () => Promise<void>,
	fresh?: { surface: Surface; path: string }
): Promise<void> {
	await expect(async () => {
		if (fresh)
			await fresh.surface.connected(() =>
				fresh.surface.page.goto(`${fresh.path}${fresh.path.includes('?') ? '&' : '?'}at=theo`)
			);
		await room.load('theo', state);
		await check();
	}).toPass({ timeout: 60_000 });
}

const rows = (page: Page) => page.locator(`${WHO} [role="radio"]`).allInnerTexts();

test("G-28-AT-05: at Theo's, Who with is the open call and Alex, Jo, Priya, Mina, Kai and Ruth; not Sam, nor Theo singing", async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/duet/islands', host: '/search', tv: '/tv' });
	const page = guest.page;
	await whileShowing(room, undefined, async () => {
		const who = page.locator(WHO);
		await expect(who).toContainText('Islands in the Stream', QUICK);
		await expect(who.getByRole('radio')).toHaveCount(7, QUICK);
		// Each row is the avatar's initial, then the name.
		const texts = (await rows(page)).slice(1);
		const names = ['Alex', 'Jo', 'Priya', 'Mina', 'Kai', 'Ruth'];
		names.forEach((n, i) => expect(texts[i]).toContain(n));
		for (const r of texts) expect(r).not.toMatch(/\b(Sam|Theo)\b/);
	});
});

test('G-28 (the #2725 review): the phase moves with Who with open; the pick stays, and Discover does not refetch under it', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/duet/islands', host: '/search', tv: '/tv' });
	const page = guest.page;
	const lists: string[] = [];
	page.on('request', (r) => r.url().includes('__data.json') && lists.push(r.url()));
	const priya = page.locator(`${WHO} [role="radio"]`).filter({ hasText: 'Priya' });
	await whileShowing(
		room,
		undefined,
		async () => {
			await expect(page.locator(WHO)).toContainText('Islands in the Stream', QUICK);
			await priya.click();
			await expect(priya).toHaveAttribute('aria-checked', 'true', QUICK);
			// The night moves on while the guest is choosing: Discover's lead crate follows it (D-09).
			lists.length = 0;
			await room.load('theo', undefined, { phase: 'late' });
			await expect(page.locator(WHO)).toBeVisible(QUICK);
			await page.waitForTimeout(1_000);
			await expect(priya).toHaveAttribute('aria-checked', 'true', QUICK);
			expect(lists, 'no refetch while the sheet is up').toEqual([]);
		},
		{ surface: guest, path: '/duet/islands' }
	);
});

test('Discover holds its refetch while the drawer is up, and runs it once the drawer closes', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/', host: '/search', tv: '/tv' });
	const page = guest.page;
	const lists: string[] = [];
	page.on('request', (r) => r.url().includes('__data.json') && lists.push(r.url()));
	await whileShowing(
		room,
		undefined,
		async () => {
			await page.getByRole('button', { name: /^Pull up/ }).click();
			await expect(page).toHaveURL(/\/(now|line)$/, QUICK);
			lists.length = 0;
			await room.load('theo', undefined, { phase: 'late' });
			await page.waitForTimeout(1_000);
			await expect(page).toHaveURL(/\/(now|line)$/, QUICK);
			expect(lists, 'no refetch while the drawer is up').toEqual([]);
		},
		{ surface: guest, path: '/' }
	);
	await page.goBack();
	await expect(page).toHaveURL(/:\d+\/\?at=theo$/);
	await expect.poll(() => lists.length, { message: 'the held refetch runs once the drawer closes' }).toBeGreaterThan(0);
});

test("G-28 invite: Priya's ask, 4th in about 12 min, answered at /duet/islands?invite=t-priya", async ({ room }) => {
	const { guest } = await room.open('theo', {
		guest: '/duet/islands?invite=t-priya&state=invite',
		host: '/search',
		tv: '/tv'
	});
	const page = guest.page;
	await whileShowing(room, 'invite', async () => {
		const invite = page.locator(INVITE);
		await expect(invite.getByRole('heading', { name: 'Priya wants to sing with you' })).toBeVisible(QUICK);
		await expect(invite).toContainText('Islands in the Stream', QUICK);
		await expect(invite).toContainText("Priya's turn: 4th, in about 12 min.", QUICK);
		await expect(invite.getByRole('button', { name: 'Sing it with Priya' })).toBeVisible(QUICK);
	});
});

// AT-04's frames, prototype beside app: G28_SHOTS=<dir> writes them; any other run skips this.
// shortcut: the parity project's app side skips every (client) pair until its harness joins a phone, so the pairs
// (`#who/islands`, `#invite`) are compared from these frames for now.
const PROTO = join(process.cwd(), 'tests/parity/design/prototypes/app/client/index.html');
const SIZES = [
	['p390-t100', 390, 844, null],
	['p390-t130', 390, 844, '130'],
	['p320-t100', 320, 640, null],
	['p320-t130', 320, 640, '130'],
	['w1280', 1280, 800, null]
] as const;

test('frames: Who with and the invite, prototype and app, at p390/p320 × t100/t130 and w1280', async ({
	room,
	browser
}) => {
	const dir = process.env.G28_SHOTS;
	test.skip(!dir, 'G28_SHOTS not set');
	const proto = await (await browser.newContext()).newPage();
	const cases = [
		['who', '/duet/islands?at=theo', undefined, '?at=theo#who/islands', WHO],
		['invite', '/duet/islands?invite=t-priya&state=invite&at=theo', 'invite', '?at=theo#invite', INVITE]
	] as const;
	const { guest } = await room.open('theo', { guest: '/search', host: '/search', tv: '/tv' });
	for (const [name, path, state, hash, sel] of cases) {
		await guest.page.goto(path);
		for (const [size, w, h, text] of SIZES) {
			await guest.page.setViewportSize({ width: w, height: h });
			await proto.setViewportSize({ width: w, height: h });
			await guest.page.evaluate((v) => {
				if (v) document.documentElement.dataset.text = v;
				else delete document.documentElement.dataset.text;
			}, text);
			// Shot inside the block, once the fixture's song is on the sheet, so a resync to the real room retakes it.
			await whileShowing(room, state, async () => {
				await expect(guest.page.locator(sel)).toContainText('Islands in the Stream', QUICK);
				await guest.page.waitForTimeout(400);
				await expect(guest.page.locator(sel)).toContainText('Islands in the Stream', QUICK);
				await guest.page.screenshot({ path: `${dir}/${name}-${size}-app.png` });
			});
			await proto.goto(`file://${PROTO}${hash}`);
			// The prototype's Bigger text: 130 % on the root (app.js `setBig`).
			await proto.evaluate((v) => (document.documentElement.style.fontSize = v ? '130%' : ''), text);
			await proto.waitForTimeout(500);
			await proto.screenshot({ path: `${dir}/${name}-${size}-proto.png` });
		}
	}
});

test('G-28: a cold load of a song the room has never heard of is S-03', async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/search', host: '/search', tv: '/tv' });
	const res = await guest.page.goto('/duet/no-such-song?at=theo');
	expect(res?.status()).toBe(404);
	await expect(guest.page.getByRole('heading', { name: "That doesn't exist" })).toBeVisible();
	await expect(guest.page.locator(WHO)).toHaveCount(0);
});
