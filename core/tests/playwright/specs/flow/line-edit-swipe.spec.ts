// QA-12 (ENC-QA-021), part 2 of 3: LINE-EDIT-22…36, swipe to Remove on touch, reduced motion, the first-open peek,
// and the wide layout with a mouse. Cases and their acceptance tests are in docs/E2E.md#line-editing; each test names
// its cases. The room is line-edit-room.ts's: Zed on stage, Yan On deck, then Sam ("You" on Sam's phone), Xi and Wu.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';
import {
	LINE,
	lineRoom,
	openLine,
	ops,
	recordCmds,
	rowOf,
	rows,
	shift,
	singers,
	swipeRow,
	titleOf,
	touchPhone
} from './line-edit-room';

const START = ['Yan', 'You', 'Xi', 'Wu'];
const TOAST = { timeout: 10_000 };
const PEEK_KEY = 'enc-line-peek';
const tvLine = (name: string) => en.toast.onTv(en.notice.line({ by: 'Sam', what: 'remove', name }));

/** Marks the peek as seen before the page loads, so a swipe case starts from a row at rest. */
const noPeek = (page: Page) => page.addInitScript((k) => localStorage.setItem(k, '1'), PEEK_KEY);

/** Records every transform a line row is given, from before the page loads, so a 0.8 s peek cannot slip by. */
const watchShifts = (page: Page) =>
	page.addInitScript(() => {
		const w = window as unknown as { __shifts: string[] };
		w.__shifts = [];
		new MutationObserver((list) => {
			for (const m of list) {
				const el = m.target as HTMLElement;
				if (el.dataset?.lineRow !== undefined && el.style.transform) w.__shifts.push(el.style.transform);
			}
		}).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
	});
const shifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts);

test('LINE-EDIT-22…28 (G-20-AT-08, H-06-AT-06): a touch swipe snaps back short, opens at 88 px, removes past 60 %, ignores a diagonal and a scroll', async ({
	world,
	browser
}) => {
	const { worker, sam } = await lineRoom(world);
	const phone = await touchPhone(world, browser, sam);
	const cmds = recordCmds(phone);
	await noPeek(phone);
	try {
		await openLine(phone);
		// LINE-EDIT-22: 30 px is short of the 44 px that opens it.
		await swipeRow(phone, 'Wu', -30);
		await expect.poll(() => shift(phone, 'Wu')).toBe('');
		// LINE-EDIT-23: 60 px stays open at the Remove button's 88 px.
		await swipeRow(phone, 'Wu', -60);
		await expect.poll(() => shift(phone, 'Wu')).toBe('translateX(-88px)');
		// LINE-EDIT-24: its Remove takes Wu's song out, with the TV line and Undo.
		const wu = await titleOf(phone, 'Wu');
		await rowOf(phone, 'Wu').locator('.swx').dispatchEvent('click');
		await expect(phone.getByText(en.line.removed('Wu', wu))).toBeVisible(TOAST);
		await expect(phone.getByText(tvLine('Wu'))).toBeVisible();
		await expect(rows(phone)).toHaveCount(3);
		await phone.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => singers(phone), TOAST).toEqual(START);
		// LINE-EDIT-26: a 150 × 90 diagonal is neither swipe nor scroll; the row doesn't move.
		await swipeRow(phone, 'Xi', -150, 90);
		await expect.poll(() => shift(phone, 'Xi')).toBe('');
		// LINE-EDIT-27: a vertical drag is a scroll; the row doesn't move either.
		await swipeRow(phone, 'Xi', 0, 120);
		await expect.poll(() => shift(phone, 'Xi')).toBe('');
		// Neither sent an op, a late one from a misread drag included: the counts hold for a second (a poll that must
		// keep seeing them, not one read straight after the drags), and the order is unchanged.
		await expect(async () => {
			const seen: number[][] = [];
			for (let i = 0; i < 4; i++) {
				seen.push([ops(cmds, 'line.remove').length, ops(cmds, 'line.move').length]);
				await phone.waitForTimeout(250);
			}
			expect(seen).toEqual(Array(4).fill([1, 0]));
		}).toPass({ timeout: 5_000 });
		expect(await singers(phone)).toEqual(START);
		// LINE-EDIT-25: a swipe past 60 % of the row removes your own at once; your own song has no TV line.
		const mine = await titleOf(phone, 'You');
		await swipeRow(phone, 'You', -300);
		await expect(phone.getByText(en.line.removedYours(mine))).toBeVisible(TOAST);
		// Sam's second song may then join the line at the end, so the check is that this one has gone.
		await expect(rows(phone).filter({ hasText: mine })).toHaveCount(0, TOAST);
		// LINE-EDIT-28: the same full swipe on Xi's row toasts what the TV says.
		const xi = await titleOf(phone, 'Xi');
		await swipeRow(phone, 'Xi', -300);
		await expect(phone.getByText(en.line.removed('Xi', xi))).toBeVisible(TOAST);
		await expect(phone.getByText(tvLine('Xi'))).toBeVisible();
		await expect(rowOf(phone, 'Xi')).toHaveCount(0, TOAST);
		expect(ops(cmds, 'line.remove')).toHaveLength(3);
	} finally {
		await phone.context().close();
		await worker.stop();
	}
});

test('LINE-EDIT-29, 30 (G-20-AT-13, H-06-AT-11): with reduced motion a full swipe removes at once, and no peek runs', async ({
	world,
	browser
}) => {
	const { worker, sam } = await lineRoom(world);
	const phone = await touchPhone(world, browser, sam, true);
	await watchShifts(phone);
	try {
		await openLine(phone);
		// LINE-EDIT-30: past the peek's 400 ms wait and its 840 ms run, your row never moved and the peek is still unseen.
		await phone.waitForTimeout(1_800);
		expect(await shifts(phone)).toEqual([]);
		expect(await phone.evaluate((k) => localStorage.getItem(k), PEEK_KEY)).toBeNull();
		// LINE-EDIT-29
		const xi = await titleOf(phone, 'Xi');
		await swipeRow(phone, 'Xi', -300);
		await expect(phone.getByText(en.line.removed('Xi', xi))).toBeVisible(TOAST);
		await expect.poll(() => singers(phone), TOAST).toEqual(['Yan', 'You', 'Wu']);
	} finally {
		await phone.context().close();
		await worker.stop();
	}
});

test('LINE-EDIT-31, 32 (G-20-AT-14): on a touch screen the first open peeks your row 44 px and back, once per device', async ({
	world,
	browser
}) => {
	const { worker, sam } = await lineRoom(world);
	const phone = await touchPhone(world, browser, sam);
	await watchShifts(phone);
	try {
		// LINE-EDIT-31: only your own row moves, 44 px, and comes back to rest.
		await openLine(phone);
		await expect.poll(() => shifts(phone), TOAST).toEqual(['translateX(-44px)']);
		await expect.poll(() => shift(phone, 'You'), TOAST).toBe('');
		expect(await phone.evaluate((k) => localStorage.getItem(k), PEEK_KEY)).toBe('1');
		// LINE-EDIT-32: opened again on the same device, it does not peek.
		await openLine(phone);
		await phone.waitForTimeout(1_800);
		expect(await shifts(phone)).toEqual([]);
	} finally {
		await phone.context().close();
		await worker.stop();
	}
});

test('LINE-EDIT-33…36 (G-20-AT-12): wide with a mouse there is no swipe, ⋯ shows, the 44 × 44 grip shows on hover and focus; Escape on a held grip keeps the panel', async ({
	world
}) => {
	const { worker, sam, cmds } = await lineRoom(world);
	await sam.setViewportSize({ width: 1280, height: 800 });
	try {
		await openLine(sam, true);
		const row = rowOf(sam, 'Xi');
		const grip = row.locator('button.grip');
		const opacity = () => grip.evaluate((el) => getComputedStyle(el).opacity);
		// LINE-EDIT-35: at rest, with the mouse away, the grip is not shown.
		await sam.mouse.move(2, 2);
		await expect.poll(opacity).toBe('0');
		// LINE-EDIT-36: hidden, it keeps its 44 × 44 box.
		const box = (await grip.boundingBox())!;
		expect([Math.round(box.width), Math.round(box.height)]).toEqual([44, 44]);
		// LINE-EDIT-34
		await expect(row.locator('button.more')).toBeVisible();
		// LINE-EDIT-33: a mouse drag left does not swipe.
		const r = (await row.boundingBox())!;
		await sam.mouse.move(r.x + r.width * 0.55, r.y + r.height / 2);
		await sam.mouse.down();
		await sam.mouse.move(r.x + r.width * 0.55 - 120, r.y + r.height / 2, { steps: 6 });
		await sam.mouse.up();
		expect(await shift(sam, 'Xi')).toBe('');
		// LINE-EDIT-35: hover shows it; so does focus, with the mouse away.
		await row.hover();
		await expect.poll(opacity).toBe('1');
		await sam.mouse.move(2, 2);
		await expect.poll(opacity).toBe('0');
		await grip.focus();
		await expect.poll(opacity).toBe('1');
		// G-20-AT-07 at wide: Escape on a held grip puts the row back and the side panel stays open.
		const title = await titleOf(sam, 'Xi');
		for (const key of ['Space', 'ArrowUp', 'Escape']) await sam.keyboard.press(key);
		await expect(row.locator('[aria-live="polite"]')).toHaveText(en.line.sr.putBack(title, 3));
		await expect(sam.locator(LINE)).toBeVisible();
		expect(await singers(sam)).toEqual(START);
		expect(ops(cmds, 'line.move')).toHaveLength(0);
		expect(ops(cmds, 'line.remove')).toHaveLength(0);
	} finally {
		await worker.stop();
	}
});
