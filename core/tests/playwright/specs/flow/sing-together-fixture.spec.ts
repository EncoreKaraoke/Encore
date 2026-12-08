// G-28 on an ENCORE_FIXTURES=1 build (#2692): `/duet/islands?at=theo`'s Who with names the people here, and
// `state=invite` gives Sam Priya's invite to answer at `/duet/islands?invite=t-priya`. An unknown song is S-03.
// A check that moves the page (a pick, the drawer) starts from a fresh load of its path.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom, type Surface } from '../../world/flow-room';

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

test('G-28 (#3706): the time left ticks down as m:ss, and 0:00 with no answer is Not this time', async ({ room }) => {
	const { guest } = await room.open('theo', {
		guest: '/duet/islands?invite=t-priya&state=invite',
		host: '/search',
		tv: '/tv'
	});
	const page = guest.page;
	// A fresh page, so the chip ticks on the test's clock from its start.
	await page.clock.install();
	await page.reload();
	await room.load('theo', 'invite');
	const invite = page.locator(INVITE);
	const chip = invite.getByRole('timer');
	// The fixture's ask runs out 2 minutes after it's made; the chip rounds up, so it reads 0:00 only at the end.
	await expect(chip).toHaveText(/^(2:00|1:59)$/);
	const left = async () => (await chip.innerText()).trim();
	// G28_SHOTS=<dir> also writes a frame at each step, for the PR's GIF; any other run writes none.
	let frame = 0;
	const shot = async (label: string) => {
		const dir = process.env.G28_SHOTS;
		if (dir) await page.screenshot({ path: `${dir}/countdown-${String(frame++).padStart(2, '0')}-${label}.png` });
	};
	const start = await left();
	const samples = [start];
	await shot('0s');
	for (const [i, ms] of [1_000, 59_000, 58_000].entries()) {
		await page.clock.runFor(ms);
		samples.push(await left());
		await shot(`${[1, 60, 118][i]}s`);
	}
	const at = (s: string) => Number(s.split(':')[0]) * 60 + Number(s.split(':')[1]);
	// Each sample is the start less the time run (1 s, 1 min, then 1:58 in), give or take the one second the chip's
	// tick can trail the clock by.
	const ran = [0, 1, 60, 118];
	test.info().annotations.push({ type: 'samples', description: samples.map((s, i) => `${ran[i]}s=${s}`).join(' ') });
	samples.forEach((s, i) => expect(at(start) - at(s), `${s} at ${ran[i]} s`).toBeGreaterThanOrEqual(ran[i] - 1));
	samples.forEach((s, i) => expect(at(start) - at(s), `${s} at ${ran[i]} s`).toBeLessThanOrEqual(ran[i]));
	await expect(chip).toHaveAttribute('aria-label', `Expires in ${samples[3]}`);
	// The last seconds one at a time, up to the close.
	for (let s = 119; s <= 122 && (await invite.count()) > 0; s++) {
		await page.clock.runFor(1_000);
		await shot(`${s}s`);
	}
	await expect(invite).toHaveCount(0);
	await shot('closed');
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
