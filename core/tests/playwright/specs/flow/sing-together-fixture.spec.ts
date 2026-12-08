// G-28 on an ENCORE_FIXTURES=1 build (#2692): `/duet/islands?at=theo`'s Who with names the people here, and
// `state=invite` gives Sam Priya's invite to answer at `/duet/islands?invite=t-priya`. An unknown song is S-03.
// A check that moves the page (a pick, the drawer) starts from a fresh load of its path.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom, type Surface } from '../../world/flow-room';
import { goOffline } from '../../world/actors';
import { en } from '$lib/copy/en';

const WHO = '[data-region="duet-sheet"]';
const INVITE = '[data-region="duet-invite"]';

/** Loads the state and runs `check`. With `fresh`, it starts from a fresh load of its path, so an earlier check that
 *  left the drawer up or the pick made doesn't carry over. */
async function whileShowing(
	room: FlowRoom,
	state: string | undefined,
	check: () => Promise<void>,
	fresh?: { surface: Surface; path: string }
): Promise<void> {
	if (fresh)
		await fresh.surface.connected(() =>
			fresh.surface.page.goto(`${fresh.path}${fresh.path.includes('?') ? '&' : '?'}at=theo`)
		);
	await room.load('theo', state);
	await check();
}

const rows = (page: Page) => page.locator(`${WHO} [role="radio"]`).allInnerTexts();

test("G-28-AT-05: at Theo's, Who with is the open call and Alex, Jo, Priya, Mina, Kai and Ruth; not Sam, nor Theo singing", async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/duet/islands', host: '/search', tv: '/tv' });
	const page = guest.page;
	await whileShowing(room, undefined, async () => {
		const who = page.locator(WHO);
		await expect(who).toContainText('Islands in the Stream');
		await expect(who.getByRole('radio')).toHaveCount(7);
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
			await expect(page.locator(WHO)).toContainText('Islands in the Stream');
			await priya.click();
			await expect(priya).toHaveAttribute('aria-checked', 'true');
			// The night moves on while the guest is choosing: Discover's lead crate follows it (D-09).
			lists.length = 0;
			await room.load('theo', undefined, { phase: 'late' });
			await expect(page.locator(WHO)).toBeVisible();
			await page.waitForTimeout(1_000);
			await expect(priya).toHaveAttribute('aria-checked', 'true');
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
			await expect(page).toHaveURL(/\/(now|line)$/);
			lists.length = 0;
			await room.load('theo', undefined, { phase: 'late' });
			await page.waitForTimeout(1_000);
			await expect(page).toHaveURL(/\/(now|line)$/);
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
		await expect(invite.getByRole('heading', { name: 'Priya wants to sing with you' })).toBeVisible();
		await expect(invite).toContainText('Islands in the Stream');
		await expect(invite).toContainText('Priya is 4th in line, about 12 min');
		await expect(invite.getByRole('button', { name: 'Sing with Priya' })).toBeVisible();
	});
});

test('G-28 invite offline (#3706, lean P3 and R5-90): the head says Reconnecting…, and a tap on either answer says why', async ({
	room
}) => {
	const { guest } = await room.open('theo', {
		guest: '/duet/islands?invite=t-priya&state=invite',
		host: '/search',
		tv: '/tv'
	});
	const page = guest.page;
	await whileShowing(room, 'invite', async () => {
		const invite = page.locator(INVITE);
		const head = invite.locator('[data-region="sheet-head"]');
		const yes = invite.getByRole('button', { name: 'Sing with Priya' });
		await expect(yes).toBeVisible();
		await expect(head).not.toContainText(en.state.conn.chip);
		await goOffline(page);
		await expect(head).toContainText(en.state.conn.chip, { timeout: 6_000 });
		for (const answer of [yes, invite.getByRole('button', { name: en.duet.invite.no })]) {
			await expect(answer).toHaveAttribute('aria-disabled', 'true');
			await expect(answer).toHaveAccessibleDescription(en.state.conn.tapToast);
		}
		await expect(invite).not.toContainText(en.state.conn.wait);
		// `force`: Playwright won't tap an aria-disabled control, which is the tap P3 answers.
		await yes.click({ force: true });
		await expect(page.locator('[data-sonner-toaster]').getByText(en.state.conn.tapToast)).toBeVisible();
		// Nothing was answered: the sheet stays, with Priya's ask.
		await expect(invite.getByRole('heading', { name: 'Priya wants to sing with you' })).toBeVisible();
		await page.context().setOffline(false);
		await expect(head).not.toContainText(en.state.conn.chip, { timeout: 15_000 });
		await expect(yes).not.toHaveAttribute('aria-disabled', 'true');
	});
});

// Real time on purpose: the close must wait for core's own 2 minutes, which no page clock can move on.
test("G-28 (#3706, the #3740 review): with the phone 30 s ahead, the chip still starts at 2:00, ticks down as m:ss, and the sheet closes as Not this time only once core's 2 minutes are up", async ({
	room
}) => {
	const { guest } = await room.open('theo', {
		guest: '/duet/islands?invite=t-priya&state=invite',
		host: '/search',
		tv: '/tv'
	});
	const page = guest.page;
	// A fresh page whose clock runs 30 s ahead of core's (and this test's), ticking as normal.
	await page.clock.install({ time: Date.now() + 30_000 });
	await page.reload();
	const madeAt = Date.now();
	await room.load('theo', 'invite');
	const invite = page.locator(INVITE);
	const chip = invite.getByRole('timer');
	const at = (s: string) => Number(s.split(':')[0]) * 60 + Number(s.split(':')[1]);
	const left = async () => at((await chip.innerText()).trim());
	/** Waits until `s` seconds of core's 2 minutes have gone, by the test's own clock, which is core's. */
	const until = async (s: number) => page.waitForTimeout(Math.max(0, madeAt + s * 1_000 - Date.now()));
	// Once the socket's first `hb` answer moves it onto core's clock: 2:00, not the phone's 1:30.
	await expect(chip).toHaveText(/^(2:00|1:59)$/);
	// Each sample is what is left by core's clock, give or take the second the chip's tick trails by and the fixture's
	// trip to core.
	const samples: string[] = [];
	for (const s of [5, 60, 95, 115]) {
		await until(s);
		const got = await left();
		samples.push(`${s}s=${Math.floor(got / 60)}:${String(got % 60).padStart(2, '0')}`);
		expect(got, `${s} s in`).toBeGreaterThanOrEqual(120 - s - 1);
		expect(got, `${s} s in`).toBeLessThanOrEqual(120 - s + 2);
	}
	test.info().annotations.push({ type: 'samples', description: samples.join(' ') });
	// 115 s in, the phone's own clock is 25 s past the invite's end; the sheet is still up, on core's.
	await expect(invite).toHaveCount(1);
	await expect(invite).toHaveCount(0, { timeout: 15_000 });
	expect(Date.now() - madeAt, 'closed before core ended the invite').toBeGreaterThanOrEqual(119_000);
	await expect(page.getByText('Told Priya: not this time.', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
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
			// Shot once the fixture's song is on the sheet.
			await whileShowing(room, state, async () => {
				await expect(guest.page.locator(sel)).toContainText('Islands in the Stream');
				await guest.page.waitForTimeout(400);
				await expect(guest.page.locator(sel)).toContainText('Islands in the Stream');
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
