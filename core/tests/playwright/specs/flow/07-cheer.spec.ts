// ENC-QA-012: flow 07, cheer and react (flows/07-cheer.md), step by step on phone viewports. Zed sings and Fay, who
// isn't singing, cheers from the Now bar (G-18) and the drawer's song card (G-27); the TV (T-04) shows Fay's name
// and Zed's own card gets the ripple. A real room, so every op runs on the server; the empty step (nothing playing)
// is the `late` fixture moment.
// Where the flow and the screen specs differ, the screen spec wins (G-27): the toggle is "+4" (› in the flow); offline
// the pill has no Clap at all, and the card's buttons are disabled; the ripple reads "1 person cheered · Fay just now"
// (the flow's "cheers so far").
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, firstSnapshot, type FlowRoom } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { startStage } from '../../world/playback';
import { ops, recordCmds } from './line-edit-room';

const PHONE = { width: 390, height: 844 };
const BAR = '[data-region="nowbar"]';
const RX = '[data-region="reactions"]';
const SINGING = '[data-turn-screen="singing"]';
const QUICK = { timeout: 3_000 };

const rx = (page: Page, name: RegExp) => page.locator(RX).getByRole('button', { name });
const pillClap = (page: Page) => page.locator(BAR).getByRole('button', { name: /^Clap for Zed/ });

/** Zed's song ready and queued (`seconds` long), Fay browsing; both phones at 390 on Discover, the TV
 *  not open yet. Fay's `react` ops are read as they leave Fay's socket. */
async function room(world: World, seconds?: number) {
	const worker = await startFakeWorker(world, seconds ? { seconds } : {});
	const zed = await world.openPhone('Zed');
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
	// NEW-08: every op carries its count; a tap is one.
	return (kind: string, n = 1) => ({ op: 'react', turnId, kind, n });
}

/** The pill's handle opens the drawer: someone not in the line lands on the song card at /now. */
async function openCard(page: Page) {
	await page.locator(`${BAR} .handle`).click();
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
	// Zed's song came on stage before the TV, so it held at its start (#5513): his Start plays it. In the intro there
	// are no cheers (#5169), so the server would refuse Fay's Clap.
	await startStage(zed);

	await test.step('A song is playing → Now bar pill: Zed is singing, with Clap', async () => {
		await expectScreen(fay, 'G-18');
		// NG-037: line 1 is the song, line 2 its singer and then Fay's status (#5899).
		await expect(fay.locator(BAR)).toContainText(title, { timeout: 15_000 });
		await expect(fay.locator(BAR)).toContainText('Zed · ');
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
		await expectScreen(fay, 'G-18');
		await expect(pillClap(fay)).toBeVisible();
		// The drawer's one entry, gone back over: Esc pushes nothing.
		expect(await fay.evaluate(() => history.length)).toBe(entries + 1);
	});

	await test.step('AT-CH-05: 6 quick taps send all 6, batched; no rest, no toast, no error message', async () => {
		// Past the earlier taps' combo, so these six start their own.
		await fay.waitForTimeout(1_600);
		const before = reacts().length;
		for (let i = 0; i < 6; i++) await pillClap(fay).click();
		// #6285: the name holds still through the combo; the badge counts.
		await expect(pillClap(fay)).toHaveAccessibleName('Clap for Zed');
		await expect(fay.locator(`${BAR} [data-combo-badge]`)).toHaveText('×6');
		const sent = () => reacts().slice(before) as unknown as { n: number }[];
		await expect.poll(() => sent().reduce((a, o) => a + o.n, 0)).toBe(6);
		expect(sent().length).toBeLessThan(6);
		await expect(fay.getByRole('alert')).toHaveCount(0);
		await expect(fay.locator('[data-region="toast"]')).toHaveCount(0);
		await expect(pillClap(fay)).toBeEnabled();
		// AT-CH-06: 1.5 s after the last cheer the badge clears.
		await expect(fay.locator(`${BAR} [data-combo-badge]`)).toHaveCount(0, QUICK);
	});

	await test.step("Singer phone: the ripple names who cheered; no reactions on the singer's own Singing sheet", async () => {
		// The singer's bar opens their Singing sheet, not the drawer (#5495); its cheers row has the ripple.
		await zed.locator(`${BAR} .open`).click();
		await expect(zed.locator(SINGING)).toBeVisible();
		await expect(zed.locator(`${SINGING} [data-region="turn-cheers"]`)).toContainText(/1 person cheered.*Fay just now/);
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
	// Held at its start (#5513) until Zed's Start; the 20 s run from there.
	await startStage(zed);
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

// shortcut: not built: no screen draws an applause moment or an Encore button after a song; write it when one does.
test.fixme('flow 07: the song ends → applause moment, Encore button for 5 s (#4539)', async () => {});

/** Loads `late` until the pill holds it, then runs `check`; a real-room frame that resyncs the phone starts it over. */
async function whileLate(room: FlowRoom, page: Page, check: () => Promise<void>) {
	await expect(async () => {
		await room.load('late');
		await expect(page.locator(BAR)).toContainText("Nobody's singing", QUICK);
		await check();
	}).toPass({ timeout: 60_000 });
}

/** Counts the cheers deltas the page's sockets are sent and every reaction pulse it paints, from its next load. */
async function countPulses(page: Page): Promise<() => Promise<{ cheers: number; pulses: number }>> {
	let cheers = 0;
	page.on('websocket', (ws) =>
		ws.on('framereceived', ({ payload }) => void (String(payload).includes('"type":"cheers"') && cheers++))
	);
	await page.addInitScript(() => {
		const w = window as unknown as { __pulses: number };
		w.__pulses = 0;
		// A tile can also mount already pulsing (the room's reaction was in before the row drew), so added nodes count.
		const lit = (n: Node) =>
			n instanceof Element ? Number(n.hasAttribute('data-pulse')) + n.querySelectorAll('[data-pulse]').length : 0;
		new MutationObserver((list) => {
			for (const m of list) {
				if (m.type === 'attributes' && (m.target as Element).hasAttribute?.('data-pulse')) w.__pulses++;
				for (const n of m.addedNodes) w.__pulses += lit(n);
			}
		}).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-pulse'] });
	});
	return async () => ({
		cheers,
		pulses: await page.evaluate(() => (window as unknown as { __pulses: number }).__pulses)
	});
}

test('G-27-AT-11 (R3-05): opened from the pill at The line, a cheer wave pulses nothing; at /now it does', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/', host: '/search', tv: '/tv?ui=next' });
	const page = guest.page;
	await page.setViewportSize(PHONE);
	const seen = await countPulses(page);
	await page.reload();
	// Sam is in the line, so the pill's handle opens the drawer at The line, its song card and reactions above it.
	await page.locator(`${BAR} .handle`).click();
	await expect(page).toHaveURL(/\/line$/);
	await expect(page.locator(RX)).toBeVisible();
	// The wave, loaded after the page's own load (a `?at=` load serves the moment again, without it).
	const wave = () => room.load('theo', undefined, { reactions: '30' });
	await wave();
	// Three seconds of it reach the page (one cheers delta a second).
	const base = (await seen()).cheers;
	await expect.poll(async () => (await seen()).cheers - base, { timeout: 15_000 }).toBeGreaterThanOrEqual(3);
	expect((await seen()).pulses, 'a pulse ran at The line').toBe(0);
	// The same wave at /now pulses its tile in Now's cheers row (ENC-NGNOW-006 replaced the accordion there).
	await page.goto('/now?at=theo');
	await expect(page.locator('[data-region="cheers-row"]')).toBeVisible();
	// The page's own `?at=` load serves the moment again without the wave, and on a slow runner it can land after
	// the wave's load; so the wave goes again until a pulse runs.
	await expect(async () => {
		await wave();
		await expect.poll(async () => (await seen()).pulses, { timeout: 5_000 }).toBeGreaterThan(0);
	}).toPass({ timeout: 30_000 });
});

test('flow 07: no song playing → Cheer is hidden from the Now bar', async ({ room }) => {
	const { guest } = await room.open('late', { guest: '/', host: '/search', tv: '/tv?ui=next' });
	await guest.page.setViewportSize(PHONE);
	await whileLate(room, guest.page, async () => {
		await expectScreen(guest.page, 'G-18');
		await expect(guest.page.locator(BAR).getByRole('button', { name: /^Clap/ })).toHaveCount(0, QUICK);
		await expect(guest.page.getByRole('group', { name: /^Reactions/ })).toHaveCount(0, QUICK);
	});
});

test('NEW-01: the Cheers picker on your own song goes back to Now instead of showing disabled buttons', async ({
	world
}) => {
	// `youre-up`: Sam's own song on stage, in its intro.
	const page = await world.openPhone('Sam');
	await page.goto('/now/cheers?at=theo&state=youre-up');
	await expect(page).toHaveURL(/\/now$/, { timeout: 15_000 });
	await expect(page.locator('[data-region="cheers-picker"]')).toHaveCount(0);
});
