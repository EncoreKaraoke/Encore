// ENC-QA-012: flow 07, cheer and react (flows/07-cheer.md), step by step on phone viewports. Zed sings and Fay, who
// isn't singing, cheers from the Now bar (H-01) and the drawer's song card (G-18, G-27); the TV (T-04) shows Fay's name
// and Zed's own card gets the ripple. A real room, so every op runs on the server; the empty step (nothing playing)
// is the `late` fixture moment.
// Where the flow and the screen specs differ, the screen spec wins (G-27): the toggle is "+4" (› in the flow); offline
// the pill has no Clap at all, and the card's buttons are disabled; the ripple reads "1 person cheered · Fay just now"
// (the flow's "cheers so far").
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, firstSnapshot, type FlowRoom } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { putRoom } from '../../world/reactions';
import { startFakeWorker } from '../../world/workers';
import { ops, recordCmds } from './line-edit-room';

const PHONE = { width: 390, height: 844 };
const BAR = '[data-region="nowbar"]';
const CARD = '[data-region="song-card"]';
const RX = '[data-region="reactions"]';
const QUICK = { timeout: 3_000 };

const rx = (page: Page, name: RegExp) => page.locator(RX).getByRole('button', { name });
const pillClap = (page: Page) => page.locator(BAR).getByRole('button', { name: /^Clap for Zed/ });

/** Zed's song ready and queued (`seconds` long, no intro), Fay browsing; both phones at 390 on Discover, the TV
 *  not open yet. Fay's `react` ops are read as they leave Fay's socket. */
async function room(world: World, seconds?: number) {
	const worker = await startFakeWorker(world, seconds ? { seconds } : {});
	const zed = await world.openPhone('Zed');
	if (seconds) await putRoom(zed, { handoffMs: 0 });
	const title = await readySong(world, zed, 'caroline');
	await queueReady(zed, 'caroline');
	const fay = await world.openPhone('Fay');
	const cmds = recordCmds(fay);
	const reacts = () => ops(cmds, 'react').map((c) => c.op);
	for (const p of [zed, fay]) {
		await p.setViewportSize(PHONE);
		await p.goto('/');
		await p.waitForLoadState('networkidle');
	}
	return { worker, zed, fay, reacts, title };
}

/** The turn on stage, from a fresh snapshot of Fay's room, once it is Zed's; and the `react` op aimed at it. */
async function zedOnStage(fay: Page) {
	const snap = firstSnapshot(fay);
	await fay.reload();
	const { now, people } = await snap;
	expect(people.find((p) => p.singerId === now?.singer.singerId)?.name).toBe('Zed');
	const turnId = now!.turnId;
	return (kind: string) => ({ op: 'react', turnId, kind });
}

/** The pill opens the drawer: someone not in the line lands on the song card at /now. */
async function openCard(page: Page) {
	await page.locator(`${BAR} .open`).click();
	await expect(page).toHaveURL(/\/now$/);
	// G-18's drawer shell, open over the page.
	await expect(page.locator('[data-drawer]')).toBeVisible();
	await expectScreen(page, 'G-27');
}

test('flow 07: a song plays; the pill’s Clap sends, the TV shows my name, the card’s Clap and +4 send, too many taps rest, the singer gets the ripple, offline greys it out', async ({
	world
}) => {
	test.setTimeout(240_000);
	// A song long enough to outlast every step.
	const { worker, zed, fay, reacts, title } = await room(world, 120);
	const tv = await world.openTv();

	await test.step('A song is playing → Now bar pill: Zed is singing, with Clap', async () => {
		await expectScreen(fay, 'H-01');
		await expect(fay.locator(BAR)).toContainText(`Zed · ${title}`, { timeout: 15_000 });
		await expect(pillClap(fay)).toBeVisible();
	});

	const r = await zedOnStage(fay);
	await expect(pillClap(fay)).toBeVisible({ timeout: 10_000 });
	const entries = await fay.evaluate(() => history.length);
	await test.step('tap Clap → Send a clap: one tap, one react', async () => {
		await pillClap(fay).click();
		await expect.poll(reacts).toEqual([r('clap')]);
	});

	await test.step('Connected → TV: the cheer floats up with my name', async () => {
		await expectScreen(tv, 'T-04');
		await expect(tv.locator('[data-screen="T-04"] [data-cheer="clap"]').filter({ hasText: 'Fay' })).toBeAttached({
			timeout: 10_000
		});
	});

	await test.step('tap the pill → Drawer, song card: Clap and +4', async () => {
		await openCard(fay);
		await expect(rx(fay, /^Clap for Zed/)).toBeVisible({ timeout: 10_000 });
		await expect(rx(fay, /^\+4\s· More reactions: Love, On fire, Star, Again!$/)).toBeVisible();
		await expect(fay.locator(RX)).toHaveAccessibleName('Reactions for Zed. One tap sends it');
	});

	await test.step('tap Clap on the card → Send a clap', async () => {
		await rx(fay, /^Clap for Zed/).click();
		await expect.poll(reacts).toEqual([r('clap'), r('clap')]);
		await expect(fay.locator(`${RX} [role="status"]`)).toHaveText('Sent: Clap');
	});

	await test.step('tap +4 → Love, On fire, Star, Again! in the same row; the toggle turns to Fewer', async () => {
		await rx(fay, /More reactions/).click();
		await expect(fay.locator(`${RX} [aria-expanded]`)).toHaveAttribute('aria-expanded', 'true');
		await expect(fay.locator(`${RX} [aria-expanded]`)).toHaveAccessibleName('Fewer reactions');
		for (const name of ['Love', 'On fire', 'Star', 'Again!'])
			await expect(rx(fay, new RegExp(`^${name} for Zed`))).toBeVisible();
	});

	await test.step('pick one → Send it', async () => {
		await rx(fay, /^On fire for Zed/).click();
		await expect.poll(reacts).toEqual([r('clap'), r('clap'), r('fire')]);
		await expect(fay.locator(`${RX} [role="status"]`)).toHaveText('Sent: On fire');
	});

	await test.step('tap Fewer → back to the song card: Clap and +4', async () => {
		await rx(fay, /^Fewer reactions/).click();
		await expect(rx(fay, /^Love for/)).toHaveCount(0);
		await expect(rx(fay, /More reactions/)).toBeVisible();
	});

	await test.step('Esc → back to the Now bar', async () => {
		await fay.keyboard.press('Escape');
		await expect(fay).not.toHaveURL(/\/now$/);
		await expectScreen(fay, 'H-01');
		await expect(pillClap(fay)).toBeVisible();
		// The drawer's one entry, gone back over: Esc pushes nothing.
		expect(await fay.evaluate(() => history.length)).toBe(entries + 1);
	});

	await test.step('Sent too many in a row → the button rests and refills; no error message', async () => {
		// Past the earlier taps' 3 s, so five fresh taps fill the window.
		await fay.waitForTimeout(3_500);
		const before = reacts().length;
		for (let i = 0; i < 5; i++) await pillClap(fay).click();
		const nice = fay.locator(BAR).getByRole('button', { name: /^Nice!/ });
		await expect(nice).toHaveAttribute('aria-disabled', 'true');
		// A sixth while it rests sends nothing; force lands it now (Playwright waits on aria-disabled).
		await nice.click({ force: true });
		await fay.waitForTimeout(300);
		expect(reacts().slice(before)).toEqual(Array(5).fill(r('clap')));
		await expect(fay.getByRole('alert')).toHaveCount(0);
		await expect(pillClap(fay)).toBeEnabled(QUICK);
	});

	await test.step("Singer phone: the ripple names who cheered; no reactions on the singer's own drawer", async () => {
		await openCard(zed);
		await expect(zed.locator(CARD)).toContainText(/1 person cheered\s· Fay just now/);
		await expect(zed.locator(RX)).toHaveCount(0);
	});

	await test.step('Not connected → Cheer greyed out, Reconnecting', async () => {
		await openCard(fay);
		await fay.context().setOffline(true);
		await expect(rx(fay, /^Clap for Zed/)).toBeDisabled({ timeout: 6_000 });
		await fay.keyboard.press('Escape');
		// #4080: the connection banner says Reconnecting…; the bar no longer repeats it.
		await expect(fay.locator('[data-region="conn-banner"]')).toContainText('Reconnecting…', { timeout: 6_000 });
		await expect(pillClap(fay)).toHaveCount(0);
		await fay.context().setOffline(false);
	});
	await worker.stop();
});

test('flow 07: the song ends → the singer’s phone says who cheered (G-24 after the song)', async ({ world }) => {
	test.setTimeout(180_000);
	// 20 s: long enough to read the turn and clap, short enough to end by itself.
	const { worker, zed, fay, reacts, title } = await room(world, 20);
	await world.openTv();
	await expect(pillClap(fay)).toBeVisible({ timeout: 20_000 });
	const r = await zedOnStage(fay);
	await pillClap(fay).click({ timeout: 10_000 });
	await expect.poll(reacts).toEqual([r('clap')]);
	// The song ends by itself; Zed's turn page has the after-song screen.
	await zed.goto('/turn');
	await expect(zed.locator('[data-turn-screen="after"]')).toBeVisible({ timeout: 45_000 });
	await expectScreen(zed, 'G-24');
	await expect(zed.locator('[data-turn-screen="after"]')).toContainText(`1 person cheered ${title}`);
	await worker.stop();
});

// shortcut: the flow's applause moment with an Encore button for 5 s has no screen spec yet (G-24's after-song is the
// singer's thanks, T-04 ends on its own); it lands with the screen that owns it.
test.fixme('flow 07: the song ends → applause moment, Encore button for 5 s (#4539)', async () => {});

/** Loads `late` until the pill holds it, then runs `check`; a real-room frame that resyncs the phone starts it over. */
async function whileLate(room: FlowRoom, page: Page, check: () => Promise<void>) {
	await expect(async () => {
		await room.load('late');
		await expect(page.locator(BAR)).toContainText("Nobody's singing", QUICK);
		await check();
	}).toPass({ timeout: 60_000 });
}

test('flow 07: no song playing → Cheer is hidden from the Now bar', async ({ room }) => {
	const { guest } = await room.open('late', { guest: '/', host: '/search', tv: '/tv?ui=next' });
	await guest.page.setViewportSize(PHONE);
	await whileLate(room, guest.page, async () => {
		await expectScreen(guest.page, 'H-01');
		await expect(guest.page.locator(BAR).getByRole('button', { name: /^Clap/ })).toHaveCount(0, QUICK);
		await expect(guest.page.getByRole('group', { name: /^Reactions/ })).toHaveCount(0, QUICK);
	});
});
